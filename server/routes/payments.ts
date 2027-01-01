import crypto from 'node:crypto';
import { Router } from 'express';
import type { Request, Response } from 'express';
import { db, createNotification, recordActivityLog } from '../db.ts';
import { createRateLimiter, escapeHtml, parsePositiveIntId, sanitizeText } from '../security.ts';
import { getAppBaseUrl, requireAuth, requireRole } from '../middleware.ts';
import { sendAdminAlertEmail, sendTransactionalEmail } from '../email.ts';
import {
  calculateCheckoutCharges,
  generateDeliveryPin,
  initializeTransaction,
  isPaystackConfigured,
  listGhanaProviders,
  PLATFORM_FEE_PERCENT,
  resolveBankAccount,
  SELLER_AGREEMENT_VERSION,
  VALID_REFUND_REASONS,
  verifyPaystackWebhookSignature,
  verifyTransaction,
} from '../paystack.ts';

export const paymentsRouter = Router();

const paymentLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxAttempts: 30,
  prefix: 'payments',
});

const PAYMENT_INIT_REUSE_WINDOW_MS = 15 * 60 * 1000;
const inFlightPaymentInits = new Map<
  number,
  Promise<{
    authorizationUrl: string;
    accessCode: string;
    reference: string;
    charges: ReturnType<typeof calculateCheckoutCharges>;
    reused?: boolean;
  }>
>();

interface ConfirmPaystackResult {
  alreadyVerified: boolean;
  orderId: number;
  orderReference: string;
  buyerId: number;
  buyerName: string;
  buyerEmail: string;
  sellerId: number;
  sellerEmail: string;
  sellerBusinessName: string;
  itemsTotalAmount: number;
  processingFeeAmount: number;
  grossAmount: number;
  platformFeeAmount: number;
  sellerPayoutAmount: number;
  channel: string;
  paymentStatus: string;
}

export function confirmPaystackPaymentInDb(params: {
  reference: string;
  transactionId: string;
  amountPesewas: number;
  currency: string;
  channel: string;
  paidAt: string | null;
  actorUserId?: number | null;
  source: 'verify' | 'webhook';
}): ConfirmPaystackResult {
  const reference = params.reference.trim();

  const payment = db
    .prepare(
      `SELECT p.*, o.order_status, o.total_amount AS order_total_amount, o.processing_fee_amount AS order_processing_fee,
              o.tracking_stage, o.tracking_location, o.delivery_pin,
              o.buyer_name, o.buyer_email, o.seller_id AS ord_seller_id,
              sp.business_name, u_seller.email AS seller_email
       FROM payments p
       JOIN orders o ON o.id = p.order_id
       JOIN seller_profiles sp ON sp.user_id = p.seller_id
       JOIN users u_seller ON u_seller.id = p.seller_id
       WHERE p.paystack_reference = ?`
    )
    .get(reference) as Record<string, any> | undefined;

  if (!payment) {
    throw new Error(`No marketplace payment found for payment reference "${reference}".`);
  }

  if (params.currency.toUpperCase() !== 'GHS') {
    throw new Error(`Invalid payment currency "${params.currency}". Expected GHS.`);
  }

  if (payment.order_status === 'Cancelled') {
    throw new Error(`Order "${payment.order_reference}" has been cancelled and cannot accept payment confirmation.`);
  }

  const baseItemsTotal = Number(payment.order_total_amount ?? payment.amount_due);
  const charges = calculateCheckoutCharges(baseItemsTotal);
  const expectedPesewas = Math.round(baseItemsTotal * 100);

  if (!Number.isFinite(params.amountPesewas) || params.amountPesewas < expectedPesewas - 1) {
    throw new Error(
      `Paid amount (${(params.amountPesewas / 100).toFixed(2)} GHS) is less than order amount due (${baseItemsTotal.toFixed(
        2
      )} GHS).`
    );
  }

  const grossGhs = Number((params.amountPesewas / 100).toFixed(2));
  const processingFeeAmount = 0;

  if (
    payment.payment_gateway === 'paystack' &&
    (Boolean(payment.gateway_verified) ||
      ['Payment Confirmed', 'Refund Pending', 'Refunded'].includes(payment.status))
  ) {
    return {
      alreadyVerified: true,
      orderId: payment.order_id,
      orderReference: payment.order_reference,
      buyerId: payment.buyer_id,
      buyerName: payment.buyer_name,
      buyerEmail: payment.buyer_email,
      sellerId: payment.seller_id,
      sellerEmail: payment.seller_email,
      sellerBusinessName: payment.business_name,
      itemsTotalAmount: baseItemsTotal,
      processingFeeAmount: Number(payment.processing_fee_amount ?? charges.processingFeeAmount),
      grossAmount: Number(payment.amount_reported ?? grossGhs),
      platformFeeAmount: Number(payment.platform_fee_amount || charges.platformFeeAmount),
      sellerPayoutAmount: Number(payment.seller_payout_amount || charges.sellerPayoutAmount),
      channel: payment.paystack_channel || params.channel,
      paymentStatus: payment.status,
    };
  }

  const actorId = params.actorUserId || payment.buyer_id;
  const deliveryPin = payment.delivery_pin || generateDeliveryPin();
  const awaitingSellerStatus = 'Payment Reported — Awaiting Seller Verification';

  db.transaction(() => {
    db.prepare(
      `UPDATE payments
       SET payment_gateway = 'paystack',
           gateway_verified = 1,
           payment_method = ?,
           transaction_reference = ?,
           amount_due = ?,
           amount_reported = ?,
           processing_fee_amount = ?,
           paystack_transaction_id = ?,
           paystack_channel = ?,
           paystack_paid_at = ?,
           platform_fee_percent = ?,
           platform_fee_amount = ?,
           seller_payout_amount = ?,
           status = ?,
           escrow_status = 'Held Pending Handover PIN',
           seller_notes = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      `Online Checkout (${params.channel || 'Card / MoMo'})`,
      reference,
      baseItemsTotal,
      grossGhs,
      processingFeeAmount,
      params.transactionId,
      params.channel || 'mobile_money',
      params.paidAt || new Date().toISOString(),
      charges.platformFeePercent,
      charges.platformFeeAmount,
      charges.sellerPayoutAmount,
      awaitingSellerStatus,
      `Online payment of GHS ${grossGhs.toFixed(2)} verified via ${
        params.channel || 'online checkout'
      }. Awaiting seller confirmation.`,
      payment.id
    );

    db.prepare(
      `UPDATE orders
       SET processing_fee_amount = ?, delivery_pin = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(processingFeeAmount, deliveryPin, payment.order_id);

    db.prepare(
      `INSERT INTO payment_history (payment_id, action, status, actor_user_id, notes)
       VALUES (?, ?, ?, ?, ?)`
    ).run(
      payment.id,
      params.source === 'webhook' ? 'Gateway Verified Payment' : 'Buyer Checked & Verified Payment',
      awaitingSellerStatus,
      actorId,
      `Paid GHS ${grossGhs.toFixed(2)} via ${params.channel}. Awaiting seller confirmation.`
    );

    createNotification({
      userId: payment.seller_id,
      title: `Online Payment Verified — Confirm Order ${payment.order_reference}`,
      message: `${payment.buyer_name} paid GHS ${baseItemsTotal.toFixed(
        2
      )} online (verified by gateway). Your 90% payout is GHS ${charges.sellerPayoutAmount.toFixed(
        2
      )} (flat 10% platform fee included). Open Payments & Payouts to confirm receipt and accept the order.`,
      link: `/seller-dashboard?tab=payments`,
      type: 'payment_reported',
    });

    createNotification({
      userId: payment.buyer_id,
      title: `Payment Verified — Awaiting Seller Confirmation: ${payment.order_reference}`,
      message: `Your online payment of GHS ${grossGhs.toFixed(2)} went through! ${
        payment.business_name
      } will confirm receipt shortly to accept your order.`,
      link: `/buyer-dashboard/orders/${payment.order_id}`,
      type: 'payment_update',
    });

    recordActivityLog({
      actorUserId: actorId,
      actorEmail: payment.buyer_email,
      actorRole: 'buyer',
      eventType: 'online_payment_verified',
      summary: `Online payment verified by gateway for ${payment.order_reference}: GHS ${grossGhs.toFixed(2)}`,
      details: `Channel: ${params.channel} | Order Total: GHS ${baseItemsTotal.toFixed(
        2
      )} | Seller 90%: GHS ${charges.sellerPayoutAmount.toFixed(
        2
      )} | Flat 10% Platform Fee (incl. online gateway fee): GHS ${charges.platformFeeAmount.toFixed(
        2
      )} | Awaiting seller confirmation`,
    });
  })();

  return {
    alreadyVerified: false,
    orderId: payment.order_id,
    orderReference: payment.order_reference,
    buyerId: payment.buyer_id,
    buyerName: payment.buyer_name,
    buyerEmail: payment.buyer_email,
    sellerId: payment.seller_id,
    sellerEmail: payment.seller_email,
    sellerBusinessName: payment.business_name,
    itemsTotalAmount: baseItemsTotal,
    processingFeeAmount,
    grossAmount: grossGhs,
    platformFeeAmount: charges.platformFeeAmount,
    sellerPayoutAmount: charges.sellerPayoutAmount,
    channel: params.channel,
    paymentStatus: awaitingSellerStatus,
  };
}

async function sendPaystackVerificationEmails(result: ConfirmPaystackResult, baseUrl: string) {
  if (result.alreadyVerified) return;

  await sendTransactionalEmail({
    toEmail: result.buyerEmail,
    toName: result.buyerName,
    subject: `Online Payment Verified (Awaiting Seller Confirmation) — ${result.orderReference}`,
    eventType: 'buyer_paystack_verified',
    dedupKey: `paystack_buyer_verified_${result.orderReference}`,
    headline: `Payment Received: ${result.orderReference}`,
    bodyHtml: `
      <p>Hello ${escapeHtml(result.buyerName)},</p>
      <p>Your online payment for order <strong>${escapeHtml(result.orderReference)}</strong> from <strong>${escapeHtml(
        result.sellerBusinessName
      )}</strong> has been verified by the payment gateway.</p>
      <div style="margin:16px 0;padding:14px 16px;background:#F8FAFC;border:1px solid #CBD5E1;border-radius:8px;font-size:13px;">
        <p style="margin:0 0 6px 0;"><strong>Amount Paid:</strong> GHS ${result.grossAmount.toFixed(2)}</p>
        <p style="margin:0;"><strong>Channel:</strong> ${escapeHtml(result.channel)}</p>
      </div>
      <p style="font-size:13px;color:#475569;"><strong>Next Step:</strong> ${escapeHtml(
        result.sellerBusinessName
      )} will confirm your payment in their Seller Dashboard to accept your order and unlock your Delivery Confirmation PIN.</p>
    `,
    ctaLabel: 'View Order Status',
    ctaUrl: `${baseUrl}/buyer-dashboard/orders/${result.orderId}`,
  }).catch(() => {});

  await sendTransactionalEmail({
    toEmail: result.sellerEmail,
    toName: result.sellerBusinessName,
    subject: `Online Payment Verified: Confirm Order ${result.orderReference}`,
    eventType: 'seller_online_paid_pending_confirm',
    dedupKey: `paystack_seller_verified_${result.orderReference}`,
    headline: `Confirm Online Order: ${result.orderReference}`,
    bodyHtml: `
      <p>Hello ${escapeHtml(result.sellerBusinessName)},</p>
      <p>Buyer <strong>${escapeHtml(result.buyerName)}</strong> has completed online payment for order <strong>${escapeHtml(
        result.orderReference
      )}</strong>, and the payment gateway has verified it.</p>
      <div style="margin:16px 0;padding:14px 16px;background:#F8FAFC;border:1px solid #CBD5E1;border-radius:8px;font-size:13px;">
        <p style="margin:0 0 6px 0;"><strong>Order Total:</strong> GHS ${result.itemsTotalAmount.toFixed(2)}</p>
        <p style="margin:0 0 6px 0;"><strong>Flat Platform Fee (${PLATFORM_FEE_PERCENT}%, incl. online gateway fee):</strong> -GHS ${result.platformFeeAmount.toFixed(
          2
        )}</p>
        <p style="margin:0;"><strong>Your Seller Payout (90%):</strong> GHS ${result.sellerPayoutAmount.toFixed(2)}</p>
      </div>
      <p style="font-size:13px;color:#475569;">Please open <strong>Payments &amp; Payouts</strong> in your Seller Dashboard and click <strong>Confirm Payment &amp; Accept Order</strong> to begin fulfillment.</p>
    `,
    ctaLabel: 'Confirm Payment & Accept Order',
    ctaUrl: `${baseUrl}/seller-dashboard?tab=payments`,
  }).catch(() => {});
}

paymentsRouter.get('/paystack/config', (_req: Request, res: Response) => {
  return res.json({
    configured: isPaystackConfigured(),
    processingFeePercent: 0,
    platformFeePercent: PLATFORM_FEE_PERCENT,
    sellerSharePercent: 100 - PLATFORM_FEE_PERCENT,
    currency: 'GHS',
    agreementVersion: SELLER_AGREEMENT_VERSION,
    validRefundReasons: VALID_REFUND_REASONS,
  });
});

paymentsRouter.get('/paystack/providers', requireAuth, async (_req: Request, res: Response) => {
  if (!isPaystackConfigured()) {
    return res.status(503).json({
      error: 'Online payout verification is not configured on this server yet.',
    });
  }
  try {
    const providers = await listGhanaProviders();
    return res.json({
      providers,
    });
  } catch (err: any) {
    return res.status(502).json({
      error: err?.message || 'Unable to fetch Ghana Mobile Money & bank providers right now.',
    });
  }
});

paymentsRouter.post(
  '/paystack/resolve-account',
  paymentLimiter,
  requireAuth,
  requireRole('seller'),
  async (req: Request, res: Response) => {
    if (!isPaystackConfigured()) {
      return res.status(503).json({
        error: 'Online payout verification is not configured on this server yet.',
      });
    }
    const accountNumber = sanitizeText(req.body?.accountNumber, 30);
    const bankCode = sanitizeText(req.body?.bankCode, 40);
    if (!accountNumber || !bankCode) {
      return res.status(400).json({ error: 'Account/Mobile Money number and provider bank code are required.' });
    }
    const sellerProfile = db
      .prepare(`SELECT legal_name, business_name FROM seller_profiles WHERE user_id = ?`)
      .get(req.authUser!.id) as { legal_name?: string; business_name?: string } | undefined;
    const fallbackName = sellerProfile?.legal_name || sellerProfile?.business_name || req.authUser!.fullName;

    try {
      const resolved = await resolveBankAccount(accountNumber, bankCode, fallbackName);
      return res.json({ resolved });
    } catch (err: any) {
      return res.status(400).json({
        error: err?.message || 'Could not verify this account number right now.',
      });
    }
  }
);

paymentsRouter.post(
  '/paystack/initialize',
  paymentLimiter,
  requireAuth,
  requireRole('buyer'),
  async (req: Request, res: Response) => {
    if (!isPaystackConfigured()) {
      return res.status(503).json({
        error: 'Online checkout is currently unavailable. Please contact support.',
      });
    }

    const buyer = req.authUser!;
    const orderId = parsePositiveIntId(req.body?.orderId);
    if (!orderId) {
      return res.status(400).json({ error: 'Valid order ID is required.' });
    }

    const order = db
      .prepare(
        `SELECT o.*, sp.business_name, sp.paystack_subaccount_code, sp.agreement_accepted,
                p.id AS payment_id, p.amount_due, p.status AS payment_status, p.gateway_verified,
                p.paystack_reference, p.paystack_access_code, p.paystack_authorization_url,
                p.updated_at AS payment_updated_at
         FROM orders o
         JOIN seller_profiles sp ON sp.user_id = o.seller_id
         JOIN payments p ON p.order_id = o.id
         WHERE o.id = ? AND o.buyer_id = ?`
      )
      .get(orderId, buyer.id) as Record<string, any> | undefined;

    if (!order) {
      return res.status(404).json({ error: 'Order not found.' });
    }
    if (order.order_status === 'Cancelled') {
      return res.status(400).json({ error: 'Cancelled orders cannot be paid.' });
    }
    if (
      Boolean(order.gateway_verified) ||
      ['Payment Confirmed', 'Refund Pending', 'Refunded'].includes(order.payment_status)
    ) {
      return res.status(400).json({
        error: `This order payment is already verified ("${order.payment_status}").`,
      });
    }
    if (!order.agreement_accepted || !order.paystack_subaccount_code) {
      return res.status(400).json({
        error: `${order.business_name} has not linked their automated payout account yet. Please message the seller to link their payout account in Seller Dashboard.`,
      });
    }

    const baseAmount = Number(order.total_amount);
    if (!Number.isFinite(baseAmount) || baseAmount < 1) {
      return res.status(400).json({ error: 'Order amount must be at least GHS 1.00 for online checkout.' });
    }

    const charges = calculateCheckoutCharges(baseAmount);
    const forceNew = req.body?.forceNew === true;

    // Reuse an already-initialized session for double-taps / rapid retries within 15 minutes
    if (
      !forceNew &&
      typeof order.paystack_authorization_url === 'string' &&
      order.paystack_authorization_url.startsWith('https://') &&
      typeof order.paystack_reference === 'string' &&
      order.paystack_reference.length > 0 &&
      Math.abs(Number(order.amount_due) - charges.totalPayableWithFee) < 0.01 &&
      order.payment_updated_at
    ) {
      const updatedMs = Date.parse(String(order.payment_updated_at).replace(' ', 'T') + 'Z');
      if (Number.isFinite(updatedMs) && Date.now() - updatedMs < PAYMENT_INIT_REUSE_WINDOW_MS) {
        return res.json({
          authorizationUrl: order.paystack_authorization_url,
          accessCode: order.paystack_access_code || '',
          reference: order.paystack_reference,
          charges,
          reused: true,
        });
      }
    }

    const baseUrl = getAppBaseUrl(req);

    try {
      let initPromise = inFlightPaymentInits.get(order.id);
      if (!initPromise) {
        const reference = `AM-ONL-${order.order_reference}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
        const callbackUrl = `${baseUrl}/buyer-dashboard/orders/${order.id}?payRef=${encodeURIComponent(reference)}`;

        initPromise = (async () => {
          const init = await initializeTransaction({
            email: buyer.email,
            amountGhs: charges.totalPayableWithFee,
            reference,
            callbackUrl,
            subaccountCode: order.paystack_subaccount_code,
            transactionChargeGhs: charges.platformRetentionAmount,
            metadata: {
              orderId: order.id,
              orderReference: order.order_reference,
              buyerId: buyer.id,
              sellerId: order.seller_id,
              itemsSubtotalAmount: charges.baseAmount,
              processingFeePercent: charges.processingFeePercent,
              processingFeeAmount: charges.processingFeeAmount,
              platformFeePercent: PLATFORM_FEE_PERCENT,
              platformFeeAmount: charges.platformFeeAmount,
              sellerPayoutAmount: charges.sellerPayoutAmount,
            },
          });

          db.transaction(() => {
            db.prepare(
              `UPDATE orders SET processing_fee_amount = ?, updated_at = datetime('now') WHERE id = ?`
            ).run(charges.processingFeeAmount, order.id);

            db.prepare(
              `UPDATE payments
               SET payment_gateway = 'paystack',
                   amount_due = ?,
                   processing_fee_amount = ?,
                   paystack_reference = ?,
                   paystack_access_code = ?,
                   paystack_authorization_url = ?,
                   paystack_subaccount_code = ?,
                   platform_fee_percent = ?,
                   platform_fee_amount = ?,
                   seller_payout_amount = ?,
                   updated_at = datetime('now')
               WHERE id = ?`
            ).run(
              charges.totalPayableWithFee,
              charges.processingFeeAmount,
              init.reference,
              init.accessCode,
              init.authorizationUrl,
              order.paystack_subaccount_code,
              charges.platformFeePercent,
              charges.platformFeeAmount,
              charges.sellerPayoutAmount,
              order.payment_id
            );

            db.prepare(
              `INSERT INTO payment_history (payment_id, action, status, actor_user_id, notes)
               VALUES (?, 'Online Checkout Initialized', ?, ?, ?)`
            ).run(
              order.payment_id,
              order.payment_status,
              buyer.id,
              `Initialized online checkout (${init.reference}) for GHS ${charges.baseAmount.toFixed(2)}.`
            );
          })();

          return {
            authorizationUrl: init.authorizationUrl,
            accessCode: init.accessCode,
            reference: init.reference,
            charges,
          };
        })();

        inFlightPaymentInits.set(order.id, initPromise);
      }

      try {
        const result = await initPromise;
        return res.json(result);
      } finally {
        if (inFlightPaymentInits.get(order.id) === initPromise) {
          inFlightPaymentInits.delete(order.id);
        }
      }
    } catch (err: any) {
      const msg = String(err?.message || 'Unable to initialize online checkout right now.');
      if (/subaccount/i.test(msg) && /(not found|invalid|does not exist)/i.test(msg)) {
        try {
          db.prepare(
            `UPDATE seller_profiles SET paystack_verified = 0, paystack_error = ?, updated_at = datetime('now') WHERE user_id = ?`
          ).run('Payout link needs re-sync for live payments.', order.seller_id);
          createNotification({
            userId: order.seller_id,
            title: 'Action Required: Refresh Your Live Payout Account',
            message:
              'A buyer tried to pay online for your order, but your payout link needs a one-click refresh for live payments. Open Payments & Payouts and click Link Automated Payout Account.',
            link: '/seller-dashboard?tab=payments',
            type: 'system',
          });
        } catch {
          // ignore notification error
        }
        return res.status(400).json({
          error: `${order.business_name} needs to refresh their payout link for live payments. We just notified them—please try again shortly.`,
        });
      }
      return res.status(502).json({
        error: msg,
      });
    }
  }
);

async function handleVerifyReference(req: Request, res: Response, reference: string, buyerId: number) {
  if (!isPaystackConfigured()) {
    return res.status(503).json({ error: 'Online checkout is not configured on this server.' });
  }
  const existing = db
    .prepare(`SELECT id, order_id, buyer_id FROM payments WHERE paystack_reference = ?`)
    .get(reference) as { id: number; order_id: number; buyer_id: number } | undefined;

  if (!existing) {
    return res.status(404).json({ error: 'No payment record matches that reference.' });
  }
  if (existing.buyer_id !== buyerId) {
    return res.status(403).json({ error: 'You are not authorized to verify this payment.' });
  }

  try {
    const txData = await verifyTransaction(reference);
    if (txData.status !== 'success') {
      return res.json({
        verified: false,
        gatewayStatus: txData.status,
        orderId: existing.order_id,
        message: `Gateway payment status is currently "${txData.status}". If you just approved the Mobile Money PIN prompt, wait a few seconds and click "I Have Made Payment — Check Status" again.`,
      });
    }

    const result = confirmPaystackPaymentInDb({
      reference,
      transactionId: String(txData.id || reference),
      amountPesewas: txData.amountPesewas,
      currency: txData.currency,
      channel: txData.channel,
      paidAt: txData.paidAt,
      actorUserId: buyerId,
      source: 'verify',
    });

    await sendPaystackVerificationEmails(result, getAppBaseUrl(req));

    return res.json({
      verified: true,
      alreadyVerified: result.alreadyVerified,
      orderId: result.orderId,
      orderReference: result.orderReference,
      grossAmount: result.grossAmount,
      processingFeeAmount: result.processingFeeAmount,
      platformFeeAmount: result.platformFeeAmount,
      sellerPayoutAmount: result.sellerPayoutAmount,
      channel: result.channel,
      paymentStatus: result.paymentStatus,
      message: result.alreadyVerified
        ? 'Online payment is verified and awaiting seller confirmation.'
        : 'Online payment verified! Your seller has been notified to confirm receipt and accept your order.',
    });
  } catch (err: any) {
    return res.status(400).json({
      error: err?.message || 'Unable to check online payment status right now.',
    });
  }
}

paymentsRouter.get(
  '/paystack/verify/:reference',
  paymentLimiter,
  requireAuth,
  requireRole('buyer'),
  async (req: Request, res: Response) => {
    const reference = sanitizeText(req.params.reference, 120);
    if (!reference) {
      return res.status(400).json({ error: 'Payment reference is required.' });
    }
    return handleVerifyReference(req, res, reference, req.authUser!.id);
  }
);

paymentsRouter.post(
  '/paystack/check-order/:orderId',
  paymentLimiter,
  requireAuth,
  requireRole('buyer'),
  async (req: Request, res: Response) => {
    const orderId = parsePositiveIntId(req.params.orderId);
    if (!orderId) {
      return res.status(400).json({ error: 'Valid order ID is required.' });
    }
    const payment = db
      .prepare(`SELECT id, buyer_id, paystack_reference FROM payments WHERE order_id = ?`)
      .get(orderId) as { id: number; buyer_id: number; paystack_reference: string | null } | undefined;

    if (!payment || payment.buyer_id !== req.authUser!.id) {
      return res.status(404).json({ error: 'Order payment record not found.' });
    }
    if (!payment.paystack_reference) {
      return res.status(400).json({
        error: 'Click "Pay Online Now (MoMo / Card)" first to start checkout, complete your MoMo PIN prompt, and then check payment status.',
      });
    }
    return handleVerifyReference(req, res, payment.paystack_reference, req.authUser!.id);
  }
);

paymentsRouter.post('/paystack/webhook', async (req: Request, res: Response) => {
  const sig = req.headers['x-paystack-signature'];
  const rawSig = Array.isArray(sig) ? sig[0] : sig;

  if (!verifyPaystackWebhookSignature(req.rawBody, rawSig)) {
    return res.status(401).json({ error: 'Invalid webhook signature.' });
  }

  const eventName = String(req.body?.event || '');
  const data = (req.body?.data || {}) as Record<string, any>;

  try {
    if (eventName === 'charge.success') {
      const reference = String(data.reference || '').trim();
      if (reference) {
        const result = confirmPaystackPaymentInDb({
          reference,
          transactionId: String(data.id || reference),
          amountPesewas: Number(data.amount || 0),
          currency: String(data.currency || 'GHS'),
          channel: String(data.channel || 'online'),
          paidAt: data.paid_at ? String(data.paid_at) : null,
          source: 'webhook',
        });
        await sendPaystackVerificationEmails(result, getAppBaseUrl(req));
      }
    } else if (eventName === 'refund.processed' || eventName === 'refund.failed') {
      const txRefRaw = String(data.transaction_reference || data.transaction?.reference || '').trim();
      const refundIdRaw = data.id ? String(data.id).trim() : '';
      const txRef = txRefRaw || null;
      const refundId = refundIdRaw || null;
      if (txRef || refundId) {
        const matchConditions: string[] = [];
        const matchParams: Array<string> = [];
        if (refundId) {
          matchConditions.push(`(rr.paystack_refund_id = ? AND rr.paystack_refund_id != '')`);
          matchParams.push(refundId);
        }
        if (txRef) {
          matchConditions.push(`(p.paystack_reference = ? AND p.paystack_reference != '')`);
          matchParams.push(txRef);
        }
        const refundReq = db
          .prepare(
            `SELECT rr.*, p.id AS pay_id, u_b.email AS buyer_email, u_b.full_name AS buyer_name
             FROM refund_requests rr
             JOIN payments p ON p.id = rr.payment_id
             JOIN users u_b ON u_b.id = rr.buyer_id
             WHERE ${matchConditions.join(' OR ')}
             LIMIT 1`
          )
          .get(...matchParams) as Record<string, any> | undefined;

        if (refundReq) {
          if (eventName === 'refund.processed') {
            db.transaction(() => {
              db.prepare(
                `UPDATE refund_requests
                 SET stage = 'Refunded', paystack_refund_status = 'processed', refunded_at = datetime('now'), updated_at = datetime('now')
                 WHERE id = ?`
              ).run(refundReq.id);
              db.prepare(
                `INSERT INTO refund_events (refund_request_id, stage, actor_user_id, actor_role, note)
                 VALUES (?, 'Refunded', NULL, 'system', ?)`
              ).run(refundReq.id, `Online refund processed (Refund ID: ${refundId || 'N/A'}).`);
              db.prepare(
                `UPDATE payments SET status = 'Refunded', escrow_status = 'Refunded', updated_at = datetime('now') WHERE id = ?`
              ).run(refundReq.pay_id);
              db.prepare(
                `INSERT INTO payment_history (payment_id, action, status, actor_user_id, notes)
                 VALUES (?, 'Online Refund Processed', 'Refunded', ?, 'Confirmed automatically by payment gateway.')`
              ).run(refundReq.pay_id, refundReq.buyer_id);

              createNotification({
                userId: refundReq.buyer_id,
                title: `Refund Completed: ${refundReq.order_reference}`,
                message: `Your online refund of GHS ${Number(refundReq.amount_requested).toFixed(2)} has been processed.`,
                link: `/buyer-dashboard/orders/${refundReq.order_id}`,
                type: 'refund_completed',
              });
            })();
          } else {
            db.transaction(() => {
              db.prepare(
                `UPDATE refund_requests
                 SET stage = 'Under Admin Review', paystack_refund_status = 'failed', updated_at = datetime('now')
                 WHERE id = ?`
              ).run(refundReq.id);
              db.prepare(
                `INSERT INTO refund_events (refund_request_id, stage, actor_user_id, actor_role, note)
                 VALUES (?, 'Under Admin Review', NULL, 'system', ?)`
              ).run(refundReq.id, `Online refund failed. Escalated for manual Admin review.`);
            })();

            await sendAdminAlertEmail({
              subject: `AIDOOMART Alert: Online Refund Failed for ${refundReq.order_reference}`,
              eventType: 'admin_online_refund_failed',
              headline: `Online Refund Failed: ${refundReq.order_reference}`,
              bodyHtml: `<p>The payment gateway reported a failed refund for order <strong>${escapeHtml(
                refundReq.order_reference
              )}</strong>. Please inspect the Refunds queue in Admin Dashboard.</p>`,
            }).catch(() => {});
          }
        }
      }
    }
  } catch (err) {
    console.error('Paystack webhook handling warning:', err);
  }

  return res.status(200).json({ received: true });
});
