import crypto from 'node:crypto';
import { Router } from 'express';
import type { Request, Response } from 'express';
import { db, createNotification, recordActivityLog } from '../db.ts';
import { escapeHtml, parsePositiveIntId, sanitizeText } from '../security.ts';
import { getAppBaseUrl, requireAuth, requireRole } from '../middleware.ts';
import { sendAdminAlertEmail, sendTransactionalEmail } from '../email.ts';
import {
  calculatePlatformSplit,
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

interface ConfirmPaystackResult {
  alreadyConfirmed: boolean;
  orderId: number;
  orderReference: string;
  buyerId: number;
  buyerName: string;
  buyerEmail: string;
  sellerId: number;
  sellerEmail: string;
  sellerBusinessName: string;
  grossAmount: number;
  platformFeeAmount: number;
  sellerPayoutAmount: number;
  channel: string;
  deliveryPin: string;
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
      `SELECT p.*, o.order_status, o.tracking_stage, o.tracking_location, o.delivery_pin,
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

  const expectedPesewas = Math.round(Number(payment.amount_due) * 100);
  if (!Number.isFinite(params.amountPesewas) || params.amountPesewas < expectedPesewas) {
    throw new Error(
      `Paid amount (${(params.amountPesewas / 100).toFixed(2)} GHS) is less than order amount due (${Number(
        payment.amount_due
      ).toFixed(2)} GHS).`
    );
  }

  const grossGhs = Number((params.amountPesewas / 100).toFixed(2));
  const split = calculatePlatformSplit(grossGhs);

  if (
    payment.payment_gateway === 'paystack' &&
    ['Payment Confirmed', 'Refund Pending', 'Refunded'].includes(payment.status)
  ) {
    return {
      alreadyConfirmed: true,
      orderId: payment.order_id,
      orderReference: payment.order_reference,
      buyerId: payment.buyer_id,
      buyerName: payment.buyer_name,
      buyerEmail: payment.buyer_email,
      sellerId: payment.seller_id,
      sellerEmail: payment.seller_email,
      sellerBusinessName: payment.business_name,
      grossAmount: Number(payment.amount_confirmed ?? split.grossAmount),
      platformFeeAmount: Number(payment.platform_fee_amount ?? split.platformFeeAmount),
      sellerPayoutAmount: Number(payment.seller_payout_amount ?? split.sellerPayoutAmount),
      channel: payment.paystack_channel || params.channel,
      deliveryPin: payment.delivery_pin || '',
    };
  }

  const actorId = params.actorUserId || payment.buyer_id;
  const deliveryPin = payment.delivery_pin || generateDeliveryPin();

  db.transaction(() => {
    db.prepare(
      `UPDATE payments
       SET payment_gateway = 'paystack',
           payment_method = ?,
           transaction_reference = ?,
           amount_reported = ?,
           amount_confirmed = ?,
           paystack_transaction_id = ?,
           paystack_channel = ?,
           paystack_paid_at = ?,
           platform_fee_percent = ?,
           platform_fee_amount = ?,
           seller_payout_amount = ?,
           status = 'Payment Confirmed',
           verified_at = datetime('now'),
           seller_notes = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      `Online Checkout (${params.channel || 'Card / MoMo'})`,
      reference,
      grossGhs,
      grossGhs,
      params.transactionId,
      params.channel || 'card',
      params.paidAt || new Date().toISOString(),
      split.platformFeePercent,
      split.platformFeeAmount,
      split.sellerPayoutAmount,
      `Verified via Online Checkout (${params.source}). Split: 90% Seller (GHS ${split.sellerPayoutAmount.toFixed(
        2
      )}) / 10% Platform Fee (GHS ${split.platformFeeAmount.toFixed(2)}).`,
      payment.id
    );

    const shouldConfirmOrder = payment.order_status === 'Pending Seller Confirmation';
    const nextOrderStatus = shouldConfirmOrder ? 'Confirmed' : payment.order_status;
    const nextTrackingStage = shouldConfirmOrder ? 'Confirmed & Preparing' : payment.tracking_stage;

    db.prepare(
      `UPDATE orders
       SET order_status = ?, tracking_stage = ?, delivery_pin = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(nextOrderStatus, nextTrackingStage, deliveryPin, payment.order_id);

    db.prepare(
      `INSERT INTO payment_history (payment_id, action, status, actor_user_id, notes)
       VALUES (?, ?, 'Payment Confirmed', ?, ?)`
    ).run(
      payment.id,
      params.source === 'webhook' ? 'Online Payment Confirmed' : 'Online Payment Verified',
      actorId,
      `GHS ${grossGhs.toFixed(2)} confirmed via Online Checkout (${params.channel}). Seller payout: GHS ${split.sellerPayoutAmount.toFixed(
        2
      )}; AIDOOMART ${PLATFORM_FEE_PERCENT}% fee: GHS ${split.platformFeeAmount.toFixed(2)}.`
    );

    if (shouldConfirmOrder) {
      db.prepare(
        `INSERT INTO order_tracking_events (order_id, stage, location, note, actor_user_id)
         VALUES (?, 'Confirmed & Preparing', ?, ?, ?)`
      ).run(
        payment.order_id,
        payment.tracking_location || 'Seller Storefront',
        `Online payment confirmed (${reference}). Order confirmed for preparation.`,
        actorId
      );
    }

    createNotification({
      userId: payment.seller_id,
      title: `Online Payment Confirmed: ${payment.order_reference}`,
      message: `GHS ${grossGhs.toFixed(2)} paid online. Net 90% settlement: GHS ${split.sellerPayoutAmount.toFixed(
        2
      )} (10% platform fee: GHS ${split.platformFeeAmount.toFixed(2)}). Please prepare dispatch.`,
      link: `/seller-dashboard?tab=orders`,
      type: 'payment_confirmed',
    });

    createNotification({
      userId: payment.buyer_id,
      title: `Payment Confirmed: ${payment.order_reference}`,
      message: `Your online payment of GHS ${grossGhs.toFixed(
        2
      )} succeeded. Your delivery confirmation PIN is ready in Order Details.`,
      link: `/buyer-dashboard/orders/${payment.order_id}`,
      type: 'payment_confirmed',
    });

    recordActivityLog({
      actorUserId: actorId,
      actorEmail: payment.buyer_email,
      actorRole: 'buyer',
      eventType: 'online_payment_confirmed',
      summary: `Online payment confirmed for ${payment.order_reference}: GHS ${grossGhs.toFixed(2)}`,
      details: `Channel: ${params.channel} | Seller Net: GHS ${split.sellerPayoutAmount.toFixed(
        2
      )} | Fee (${PLATFORM_FEE_PERCENT}%): GHS ${split.platformFeeAmount.toFixed(2)}`,
    });
  })();

  return {
    alreadyConfirmed: false,
    orderId: payment.order_id,
    orderReference: payment.order_reference,
    buyerId: payment.buyer_id,
    buyerName: payment.buyer_name,
    buyerEmail: payment.buyer_email,
    sellerId: payment.seller_id,
    sellerEmail: payment.seller_email,
    sellerBusinessName: payment.business_name,
    grossAmount: grossGhs,
    platformFeeAmount: split.platformFeeAmount,
    sellerPayoutAmount: split.sellerPayoutAmount,
    channel: params.channel,
    deliveryPin,
  };
}

async function sendPaystackConfirmationEmails(result: ConfirmPaystackResult, baseUrl: string) {
  if (result.alreadyConfirmed) return;

  await sendTransactionalEmail({
    toEmail: result.buyerEmail,
    toName: result.buyerName,
    subject: `Payment Receipt & Delivery PIN — Order ${result.orderReference}`,
    eventType: 'buyer_paystack_receipt',
    dedupKey: `paystack_buyer_receipt_${result.orderReference}`,
    headline: `Payment Confirmed: ${result.orderReference}`,
    bodyHtml: `
      <p>Hello ${escapeHtml(result.buyerName)},</p>
      <p>Your online payment for order <strong>${escapeHtml(result.orderReference)}</strong> from <strong>${escapeHtml(
        result.sellerBusinessName
      )}</strong> has been confirmed.</p>
      <div style="margin:16px 0;padding:14px 16px;background:#F8FAFC;border:1px solid #CBD5E1;border-radius:8px;font-size:13px;">
        <p style="margin:0 0 6px 0;"><strong>Amount Paid:</strong> GHS ${result.grossAmount.toFixed(2)}</p>
        <p style="margin:0 0 6px 0;"><strong>Channel:</strong> ${escapeHtml(result.channel)}</p>
        <p style="margin:0;"><strong>Delivery Confirmation PIN:</strong> <span style="font-family:monospace;font-size:16px;font-weight:800;">${escapeHtml(
          result.deliveryPin
        )}</span></p>
      </div>
      <p style="font-size:13px;color:#475569;">Keep your Delivery Confirmation PIN safe and share it with the courier or seller only when you physically receive your order.</p>
    `,
    ctaLabel: 'View Order & Tracking',
    ctaUrl: `${baseUrl}/buyer-dashboard/orders/${result.orderId}`,
  }).catch(() => {});

  await sendTransactionalEmail({
    toEmail: result.sellerEmail,
    toName: result.sellerBusinessName,
    subject: `Order Paid Online: ${result.orderReference} — Ready to Fulfill`,
    eventType: 'seller_online_paid',
    dedupKey: `paystack_seller_paid_${result.orderReference}`,
    headline: `Order Paid Online: ${result.orderReference}`,
    bodyHtml: `
      <p>Hello ${escapeHtml(result.sellerBusinessName)},</p>
      <p>Buyer <strong>${escapeHtml(result.buyerName)}</strong> has completed online payment for order <strong>${escapeHtml(
        result.orderReference
      )}</strong>.</p>
      <div style="margin:16px 0;padding:14px 16px;background:#F8FAFC;border:1px solid #CBD5E1;border-radius:8px;font-size:13px;">
        <p style="margin:0 0 6px 0;"><strong>Gross Order Total:</strong> GHS ${result.grossAmount.toFixed(2)}</p>
        <p style="margin:0 0 6px 0;"><strong>AIDOOMART Platform Fee (${PLATFORM_FEE_PERCENT}%):</strong> -GHS ${result.platformFeeAmount.toFixed(
          2
        )}</p>
        <p style="margin:0;"><strong>Your 90% Settlement Amount:</strong> GHS ${result.sellerPayoutAmount.toFixed(2)}</p>
      </div>
      <p style="font-size:13px;color:#475569;">Please dispatch the order and enter the courier name, waybill number, and buyer's Delivery Confirmation PIN upon delivery.</p>
    `,
    ctaLabel: 'Manage Order Dispatch',
    ctaUrl: `${baseUrl}/seller-dashboard?tab=orders`,
  }).catch(() => {});
}

paymentsRouter.get('/paystack/config', (_req: Request, res: Response) => {
  return res.json({
    configured: isPaystackConfigured(),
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
      error:
        'Online payout verification is not configured on this server yet.',
    });
  }
  try {
    const providers = await listGhanaProviders();
    return res.json({ providers });
  } catch (err: any) {
    return res.status(502).json({
      error: err?.message || 'Unable to fetch Ghana Mobile Money & bank providers right now.',
    });
  }
});

paymentsRouter.post(
  '/paystack/resolve-account',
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
    try {
      const resolved = await resolveBankAccount(accountNumber, bankCode);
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
  requireAuth,
  requireRole('buyer'),
  async (req: Request, res: Response) => {
    if (!isPaystackConfigured()) {
      return res.status(503).json({
        error: 'Online checkout is currently unavailable. Please use seller direct payment details or contact support.',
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
                p.id AS payment_id, p.amount_due, p.status AS payment_status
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
    if (['Payment Confirmed', 'Refund Pending', 'Refunded'].includes(order.payment_status)) {
      return res.status(400).json({ error: `This order payment is already marked "${order.payment_status}".` });
    }
    if (!order.agreement_accepted || !order.paystack_subaccount_code) {
      return res.status(400).json({
        error: `${order.business_name} has not completed automated online payout verification yet. Please use their listed direct payment details or contact the seller.`,
      });
    }

    const amountDue = Number(order.amount_due);
    if (!Number.isFinite(amountDue) || amountDue < 1) {
      return res.status(400).json({ error: 'Order payable amount must be at least GHS 1.00 for online checkout.' });
    }

    const reference = `AM-ONL-${order.order_reference}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const baseUrl = getAppBaseUrl(req);
    const callbackUrl = `${baseUrl}/buyer-dashboard/orders/${order.id}?payRef=${encodeURIComponent(reference)}`;
    const split = calculatePlatformSplit(amountDue);

    try {
      const init = await initializeTransaction({
        email: buyer.email,
        amountGhs: amountDue,
        reference,
        callbackUrl,
        subaccountCode: order.paystack_subaccount_code,
        metadata: {
          orderId: order.id,
          orderReference: order.order_reference,
          buyerId: buyer.id,
          sellerId: order.seller_id,
          platformFeePercent: PLATFORM_FEE_PERCENT,
          platformFeeAmount: split.platformFeeAmount,
          sellerPayoutAmount: split.sellerPayoutAmount,
        },
      });

      db.transaction(() => {
        db.prepare(
          `UPDATE payments
           SET payment_gateway = 'paystack',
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
          init.reference,
          init.accessCode,
          init.authorizationUrl,
          order.paystack_subaccount_code,
          split.platformFeePercent,
          split.platformFeeAmount,
          split.sellerPayoutAmount,
          order.payment_id
        );

        db.prepare(
          `INSERT INTO payment_history (payment_id, action, status, actor_user_id, notes)
           VALUES (?, 'Online Checkout Initialized', ?, ?, ?)`
        ).run(
          order.payment_id,
          order.payment_status,
          buyer.id,
          `Initialized online split checkout (${init.reference}).`
        );
      })();

      return res.json({
        authorizationUrl: init.authorizationUrl,
        accessCode: init.accessCode,
        reference: init.reference,
        split,
      });
    } catch (err: any) {
      return res.status(502).json({
        error: err?.message || 'Unable to initialize online checkout right now.',
      });
    }
  }
);

paymentsRouter.get(
  '/paystack/verify/:reference',
  requireAuth,
  requireRole('buyer'),
  async (req: Request, res: Response) => {
    if (!isPaystackConfigured()) {
      return res.status(503).json({ error: 'Online checkout is not configured on this server.' });
    }

    const reference = sanitizeText(req.params.reference, 120);
    if (!reference) {
      return res.status(400).json({ error: 'Payment reference is required.' });
    }

    const buyer = req.authUser!;
    const existing = db
      .prepare(`SELECT id, order_id, buyer_id FROM payments WHERE paystack_reference = ?`)
      .get(reference) as { id: number; order_id: number; buyer_id: number } | undefined;

    if (!existing) {
      return res.status(404).json({ error: 'No payment record matches that reference.' });
    }
    if (existing.buyer_id !== buyer.id) {
      return res.status(403).json({ error: 'You are not authorized to verify this payment.' });
    }

    try {
      const txData = await verifyTransaction(reference);
      if (txData.status !== 'success') {
        return res.status(400).json({
          error: `Online payment status is "${txData.status}" (not completed yet).`,
          gatewayStatus: txData.status,
        });
      }

      const confirmed = confirmPaystackPaymentInDb({
        reference,
        transactionId: String(txData.id || reference),
        amountPesewas: txData.amountPesewas,
        currency: txData.currency,
        channel: txData.channel,
        paidAt: txData.paidAt,
        actorUserId: buyer.id,
        source: 'verify',
      });

      await sendPaystackConfirmationEmails(confirmed, getAppBaseUrl(req));

      return res.json({
        verified: true,
        alreadyConfirmed: confirmed.alreadyConfirmed,
        orderId: confirmed.orderId,
        orderReference: confirmed.orderReference,
        grossAmount: confirmed.grossAmount,
        platformFeeAmount: confirmed.platformFeeAmount,
        sellerPayoutAmount: confirmed.sellerPayoutAmount,
        channel: confirmed.channel,
        message: confirmed.alreadyConfirmed
          ? 'Payment was already verified and confirmed.'
          : 'Online payment verified and confirmed!',
      });
    } catch (err: any) {
      return res.status(400).json({
        error: err?.message || 'Unable to verify online payment transaction.',
      });
    }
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
        await sendPaystackConfirmationEmails(result, getAppBaseUrl(req));
      }
    } else if (eventName === 'refund.processed' || eventName === 'refund.failed') {
      const txRef = String(data.transaction_reference || data.transaction?.reference || '').trim();
      const refundId = data.id ? String(data.id) : null;
      if (txRef || refundId) {
        const refundReq = db
          .prepare(
            `SELECT rr.*, p.id AS pay_id, u_b.email AS buyer_email, u_b.full_name AS buyer_name
             FROM refund_requests rr
             JOIN payments p ON p.id = rr.payment_id
             JOIN users u_b ON u_b.id = rr.buyer_id
             WHERE (rr.paystack_refund_id = ? AND ? IS NOT NULL)
                OR p.paystack_reference = ?
             LIMIT 1`
          )
          .get(refundId, refundId, txRef) as Record<string, any> | undefined;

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
              db.prepare(`UPDATE payments SET status = 'Refunded', updated_at = datetime('now') WHERE id = ?`).run(
                refundReq.pay_id
              );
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
