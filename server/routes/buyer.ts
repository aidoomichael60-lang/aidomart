import { Router } from 'express';
import type { Request, Response } from 'express';
import crypto from 'node:crypto';
import { db, createNotification } from '../db.ts';
import {
  createRateLimiter,
  escapeHtml,
  generateOrderReference,
  parsePositiveIntId,
  sanitizeText,
} from '../security.ts';
import { sendAdminAlertEmail, sendTransactionalEmail } from '../email.ts';
import { getAppBaseUrl, requireAuth, requireRole } from '../middleware.ts';
import { enqueueJob } from '../jobs.ts';
import { invalidateMarketplaceCache } from '../cache.ts';
import {
  attachActivePromosToProducts,
  evaluateCartPromotions,
  normalizePromoCodesInput,
  parseQuantityTiersJson,
  type EvaluatedCartItem,
} from '../promoEngine.ts';
import {
  calculateCheckoutCharges,
  generateDeliveryPin,
  isPaystackConfigured,
  PLATFORM_FEE_PERCENT,
  VALID_REFUND_REASONS,
} from '../paystack.ts';
import { resolveOrderCoordinatesSync } from '../geo.ts';

export const buyerRouter = Router();

const checkoutLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxAttempts: 25,
  prefix: 'checkout',
});

const SAFE_IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9_-]{8,100}$/;
const inFlightCheckouts = new Map<string, Promise<{ status: number; body: Record<string, any> }>>();

function normalizeIdempotencyKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return SAFE_IDEMPOTENCY_KEY_RE.test(trimmed) ? trimmed : null;
}

function formatOrderDetail(orderRow: Record<string, any>) {
  const items = db
    .prepare(
      `SELECT id, order_id AS orderId, product_id AS productId, product_title AS productTitle,
              product_image AS productImage, selected_variation AS selectedVariation,
              quantity, unit_price AS unitPrice, line_total AS lineTotal,
              promo_code_used AS promoCodeUsed, discount_percent AS discountPercent,
              discount_amount AS discountAmount,
              CASE WHEN final_line_total > 0 THEN final_line_total ELSE line_total END AS finalLineTotal
       FROM order_items WHERE order_id = ?`
    )
    .all(orderRow.id);

  const paymentRow = db
    .prepare(
      `SELECT p.*, u.full_name AS verified_by_name
       FROM payments p
       LEFT JOIN users u ON u.id = p.verified_by_id
       WHERE p.order_id = ?`
    )
    .get(orderRow.id) as Record<string, any> | undefined;

  const history = paymentRow
    ? db
        .prepare(
          `SELECT ph.id, ph.action, ph.status, u.full_name AS actorName, u.role AS actorRole,
                  ph.notes, ph.created_at AS createdAt
           FROM payment_history ph
           JOIN users u ON u.id = ph.actor_user_id
           WHERE ph.payment_id = ?
           ORDER BY ph.created_at DESC, ph.id DESC`
        )
        .all(paymentRow.id)
    : [];

  const trackingEvents = db
    .prepare(
      `SELECT ote.id, ote.stage, ote.location, ote.note, ote.courier_name AS courierName,
              ote.waybill_number AS waybillNumber, u.role AS actorRole, ote.created_at AS createdAt
       FROM order_tracking_events ote
       JOIN users u ON u.id = ote.actor_user_id
       WHERE ote.order_id = ?
       ORDER BY ote.created_at DESC, ote.id DESC`
    )
    .all(orderRow.id);

  const refundRow = db
    .prepare(`SELECT * FROM refund_requests WHERE order_id = ?`)
    .get(orderRow.id) as Record<string, any> | undefined;

  const refundEvents = refundRow
    ? db
        .prepare(
          `SELECT re.id, re.stage, re.actor_role AS actorRole, COALESCE(u.full_name, 'System') AS actorName,
                  re.note, re.created_at AS createdAt
           FROM refund_events re
           LEFT JOIN users u ON u.id = re.actor_user_id
           WHERE re.refund_request_id = ?
           ORDER BY re.created_at DESC, re.id DESC`
        )
        .all(refundRow.id)
    : [];

  const sellerPaystackReady = Boolean(
    orderRow.paystack_subaccount_code && orderRow.seller_agreement_accepted
  );

  return {
    id: orderRow.id,
    orderReference: orderRow.order_reference,
    checkoutBatchRef: orderRow.checkout_batch_ref,
    buyerId: orderRow.buyer_id,
    buyerName: orderRow.buyer_name,
    buyerEmail: orderRow.buyer_email,
    buyerPhone: orderRow.buyer_phone,
    sellerId: orderRow.seller_id,
    sellerBusinessName: orderRow.seller_business_name,
    sellerVerifiedBadge: Boolean(orderRow.seller_verified_badge),
    sellerPhone: orderRow.seller_phone || '',
    sellerPaystackEnabled: sellerPaystackReady && isPaystackConfigured(),
    sellerPaymentSettings: {
      momoEnabled: Boolean(orderRow.momo_enabled),
      momoProvider: orderRow.momo_provider || '',
      momoAccountName: orderRow.momo_account_name || '',
      momoNumber: orderRow.momo_number || '',
      momoInstructions: orderRow.momo_instructions || '',
      bankEnabled: Boolean(orderRow.bank_enabled),
      bankName: orderRow.bank_name || '',
      bankAccountName: orderRow.bank_account_name || '',
      bankAccountNumber: orderRow.bank_account_number || '',
      bankBranch: orderRow.bank_branch || '',
      bankInstructions: orderRow.bank_instructions || '',
    },
    fulfillmentMethod: orderRow.fulfillment_method,
    deliveryAddress: orderRow.delivery_address,
    deliveryNotes: orderRow.delivery_notes,
    promoCodeUsed: orderRow.promo_code_used,
    discountPercent: Number(orderRow.discount_percent || 0),
    subtotalAmount: Number(orderRow.subtotal_amount),
    discountAmount: Number(orderRow.discount_amount),
    totalAmount: Number(orderRow.total_amount),
    processingFeeAmount: 0,
    totalPayableWithFee: Number(orderRow.total_amount),
    orderStatus: orderRow.order_status,
    trackingStage: orderRow.tracking_stage || 'Order Placed',
    trackingLocation: orderRow.tracking_location || '',
    trackingNote: orderRow.tracking_note || '',
    estimatedDelivery: orderRow.estimated_delivery || '',
    courierContact: orderRow.courier_contact || '',
    courierName: orderRow.courier_name || '',
    waybillNumber: orderRow.waybill_number || '',
    deliveryPin: orderRow.delivery_pin || '',
    deliveryConfirmedBy: orderRow.delivery_confirmed_by || '',
    deliveryConfirmedAt: orderRow.delivery_confirmed_at || null,
    riderTrackingActive: Boolean(orderRow.rider_tracking_active),
    riderLat: orderRow.rider_lat !== null && orderRow.rider_lat !== undefined ? Number(orderRow.rider_lat) : null,
    riderLng: orderRow.rider_lng !== null && orderRow.rider_lng !== undefined ? Number(orderRow.rider_lng) : null,
    riderHeading:
      orderRow.rider_heading !== null && orderRow.rider_heading !== undefined
        ? Number(orderRow.rider_heading)
        : null,
    riderSpeedKmh:
      orderRow.rider_speed_kmh !== null && orderRow.rider_speed_kmh !== undefined
        ? Number(orderRow.rider_speed_kmh)
        : null,
    riderUpdatedAt: orderRow.rider_updated_at || null,
    pickupLat: orderRow.pickup_lat !== null && orderRow.pickup_lat !== undefined ? Number(orderRow.pickup_lat) : null,
    pickupLng: orderRow.pickup_lng !== null && orderRow.pickup_lng !== undefined ? Number(orderRow.pickup_lng) : null,
    dropoffLat: orderRow.dropoff_lat !== null && orderRow.dropoff_lat !== undefined ? Number(orderRow.dropoff_lat) : null,
    dropoffLng: orderRow.dropoff_lng !== null && orderRow.dropoff_lng !== undefined ? Number(orderRow.dropoff_lng) : null,
    trackingEvents,
    createdAt: orderRow.created_at,
    updatedAt: orderRow.updated_at,
    items,
    payment: paymentRow
      ? {
          id: paymentRow.id,
          orderId: paymentRow.order_id,
          orderReference: paymentRow.order_reference,
          amountDue: Number(paymentRow.amount_due),
          amountReported: paymentRow.amount_reported !== null ? Number(paymentRow.amount_reported) : null,
          amountConfirmed: paymentRow.amount_confirmed !== null ? Number(paymentRow.amount_confirmed) : null,
          paymentMethod: paymentRow.payment_method,
          paymentGateway: paymentRow.payment_gateway || 'paystack',
          gatewayVerified: Boolean(paymentRow.gateway_verified),
          processingFeeAmount: Number(paymentRow.processing_fee_amount ?? 0),
          paystackReference: paymentRow.paystack_reference || null,
          paystackAuthorizationUrl: paymentRow.paystack_authorization_url || null,
          paystackChannel: paymentRow.paystack_channel || null,
          paystackPaidAt: paymentRow.paystack_paid_at || null,
          platformFeePercent: Number(paymentRow.platform_fee_percent ?? PLATFORM_FEE_PERCENT),
          platformFeeAmount: Number(paymentRow.platform_fee_amount ?? 0),
          sellerPayoutAmount: Number(paymentRow.seller_payout_amount ?? 0),
          transactionReference: paymentRow.transaction_reference,
          reportedPaidAt: paymentRow.reported_paid_at,
          buyerNotes: paymentRow.buyer_notes,
          status: paymentRow.status,
          verifiedByName: paymentRow.verified_by_name,
          verifiedAt: paymentRow.verified_at,
          sellerNotes: paymentRow.seller_notes,
          escrowStatus: paymentRow.escrow_status || 'Not Funded',
          escrowReleasedAt: paymentRow.escrow_released_at || null,
          escrowReleaseTrigger: paymentRow.escrow_release_trigger || '',
          history,
        }
      : null,
    refundRequest: refundRow
      ? {
          id: refundRow.id,
          orderId: refundRow.order_id,
          orderReference: refundRow.order_reference,
          amountRequested: Number(refundRow.amount_requested),
          reasonCategory: refundRow.reason_category,
          reasonDetails: refundRow.reason_details,
          returnAccountDetails: refundRow.return_account_details || '',
          stage: refundRow.stage,
          paymentGateway: paymentRow?.payment_gateway || 'manual',
          paystackReference: paymentRow?.paystack_reference || null,
          sellerResponseNote: refundRow.seller_response_note || '',
          sellerRespondedAt: refundRow.seller_responded_at || null,
          adminDecisionNote: refundRow.admin_decision_note || '',
          adminDecidedAt: refundRow.admin_decided_at || null,
          paystackRefundId: refundRow.paystack_refund_id || null,
          paystackRefundStatus: refundRow.paystack_refund_status || null,
          refundedAt: refundRow.refunded_at || null,
          createdAt: refundRow.created_at,
          updatedAt: refundRow.updated_at,
          events: refundEvents,
        }
      : null,
  };
}

buyerRouter.post('/orders/checkout', checkoutLimiter, requireAuth, requireRole('buyer'), async (req: Request, res: Response) => {
  try {
    const buyer = req.authUser!;
    if (buyer.accountStatus !== 'Active') {
      return res.status(403).json({ error: 'Your buyer account is currently restricted from placing new orders.' });
    }
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    const fulfillmentMethod = req.body?.fulfillmentMethod === 'Pickup' ? 'Pickup' : 'Delivery';
    const deliveryAddress = sanitizeText(req.body?.deliveryAddress, 300);
    const deliveryNotes = sanitizeText(req.body?.deliveryNotes, 400);
    const buyerPhone = sanitizeText(req.body?.buyerPhone, 40) || buyer.phone || '';
    const promoCodes = normalizePromoCodesInput(req.body?.promoCodes, req.body?.promoCode);

    if (rawItems.length === 0) {
      return res.status(400).json({ error: 'Your shopping cart is empty.' });
    }
    if (rawItems.length > 50) {
      return res.status(400).json({ error: 'A single checkout cannot exceed 50 line items.' });
    }
    for (const item of rawItems) {
      const qty = Number(item?.quantity);
      if (!Number.isInteger(qty) || qty <= 0 || qty > 999) {
        return res.status(400).json({ error: 'Each cart item quantity must be a whole number between 1 and 999.' });
      }
    }
    if (!buyerPhone) {
      return res.status(400).json({ error: 'A contact telephone number is required for checkout.' });
    }
    if (fulfillmentMethod === 'Delivery' && !deliveryAddress) {
      return res.status(400).json({ error: 'Please enter a delivery address.' });
    }

    const rawIdempotencyKey =
      req.headers['x-idempotency-key'] ?? req.body?.idempotencyKey ?? null;
    const idempotencyKey = normalizeIdempotencyKey(rawIdempotencyKey);
    const lockKey = idempotencyKey ? `${buyer.id}:${idempotencyKey}` : null;

    if (lockKey) {
      const existingPromise = inFlightCheckouts.get(lockKey);
      if (existingPromise) {
        const shared = await existingPromise;
        return res.status(shared.status).json(shared.body);
      }

      const cachedRow = db
        .prepare(
          `SELECT response_json FROM checkout_idempotency
           WHERE idempotency_key = ? AND buyer_id = ?`
        )
        .get(idempotencyKey, buyer.id) as { response_json: string } | undefined;
      if (cachedRow) {
        try {
          const parsed = JSON.parse(cachedRow.response_json);
          return res.status(200).json({ ...parsed, deduplicated: true });
        } catch {
          // fall through to normal checkout if stored JSON was somehow malformed
        }
      }
    }

    const checkoutBatchRef = `BATCH-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    const createdOrdersInfo: Array<{
      orderId: number;
      orderReference: string;
      sellerId: number;
      sellerEmail: string;
      sellerBusinessName: string;
      totalAmount: number;
      processingFeeAmount: number;
      totalPayableWithFee: number;
      paystackReady: boolean;
      items: EvaluatedCartItem[];
    }> = [];

    const tx = db.transaction(() => {
      const evaluation = evaluateCartPromotions({
        items: rawItems,
        promoCodes,
        buyerId: buyer.id,
        requireStock: true,
      });

      const groupedBySeller = new Map<number, EvaluatedCartItem[]>();
      const decrementStock = db.prepare(
        `UPDATE products SET stock = stock - ?, updated_at = datetime('now') WHERE id = ? AND stock >= ?`
      );

      for (const itemObj of evaluation.items) {
        const upd = decrementStock.run(itemObj.quantity, itemObj.productId, itemObj.quantity);
        if (upd.changes === 0) {
          throw new Error(`Insufficient stock for "${itemObj.title}".`);
        }
        const list = groupedBySeller.get(itemObj.sellerId) || [];
        list.push(itemObj);
        groupedBySeller.set(itemObj.sellerId, list);
      }

      // Create one independent seller-specific order per seller (no automatic payment splitting!)
      for (const [sellerId, sellerItems] of groupedBySeller.entries()) {
        const subtotalAmount = Number(
          sellerItems.reduce((sum, item) => sum + item.originalLineTotal, 0).toFixed(2)
        );
        const discountAmount = Number(
          sellerItems.reduce((sum, item) => sum + item.discountAmount, 0).toFixed(2)
        );
        const totalAmount = Number(Math.max(0, subtotalAmount - discountAmount).toFixed(2));

        const usedCodesForSeller = Array.from(
          new Set(sellerItems.map((i) => i.appliedPromoCode).filter((c): c is string => Boolean(c)))
        );
        const orderPromoCodeUsed = usedCodesForSeller.length > 0 ? usedCodesForSeller.join(', ') : null;

        const usedPercentsForSeller = Array.from(
          new Set(sellerItems.filter((i) => i.discountPercent > 0).map((i) => i.discountPercent))
        );
        const orderDiscountPercent =
          discountAmount > 0 && subtotalAmount > 0
            ? usedPercentsForSeller.length === 1
              ? usedPercentsForSeller[0]
              : Number(((discountAmount / subtotalAmount) * 100).toFixed(2))
            : 0;

        let orderReference = generateOrderReference();
        while (db.prepare(`SELECT id FROM orders WHERE order_reference = ?`).get(orderReference)) {
          orderReference = generateOrderReference();
        }

        const deliveryPin = generateDeliveryPin();
        const charges = calculateCheckoutCharges(totalAmount);
        const sellerPayRow = db
          .prepare(
            `SELECT paystack_subaccount_code, agreement_accepted, location_city, physical_address
             FROM seller_profiles WHERE user_id = ?`
          )
          .get(sellerId) as
          | {
              paystack_subaccount_code?: string;
              agreement_accepted?: number;
              location_city?: string;
              physical_address?: string;
            }
          | undefined;
        const sellerPaystackReady = Boolean(
          isPaystackConfigured() &&
            sellerPayRow?.paystack_subaccount_code &&
            sellerPayRow?.agreement_accepted
        );
        const initialCoords = resolveOrderCoordinatesSync(
          sellerPayRow?.location_city || sellerPayRow?.physical_address || '',
          fulfillmentMethod === 'Pickup'
            ? sellerPayRow?.location_city || sellerPayRow?.physical_address || ''
            : deliveryAddress
        );

        const orderRes = db
          .prepare(
            `INSERT INTO orders (
              order_reference, checkout_batch_ref, buyer_id, buyer_name, buyer_email, buyer_phone,
              seller_id, fulfillment_method, delivery_address, delivery_notes,
              promo_code_used, discount_percent, subtotal_amount, discount_amount, total_amount,
              processing_fee_amount, order_status, delivery_pin,
              pickup_lat, pickup_lng, dropoff_lat, dropoff_lng
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending Seller Confirmation', ?, ?, ?, ?, ?)`
          )
          .run(
            orderReference,
            checkoutBatchRef,
            buyer.id,
            buyer.fullName,
            buyer.email,
            buyerPhone,
            sellerId,
            fulfillmentMethod,
            deliveryAddress,
            deliveryNotes,
            orderPromoCodeUsed,
            orderDiscountPercent,
            subtotalAmount,
            discountAmount,
            totalAmount,
            charges.processingFeeAmount,
            deliveryPin,
            initialCoords.pickupLat,
            initialCoords.pickupLng,
            initialCoords.dropoffLat,
            initialCoords.dropoffLng
          );

        const orderId = Number(orderRes.lastInsertRowid);

        const insertItem = db.prepare(
          `INSERT INTO order_items (
            order_id, product_id, product_title, product_image, selected_variation, quantity,
            unit_price, line_total, promo_code_used, discount_percent, discount_amount, final_line_total
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const it of sellerItems) {
          insertItem.run(
            orderId,
            it.productId,
            it.title,
            it.image,
            it.selectedVariation,
            it.quantity,
            it.unitPrice,
            it.originalLineTotal,
            it.appliedPromoCode,
            it.discountPercent,
            it.discountAmount,
            it.finalLineTotal
          );
        }

        // Record redemptions for each promo code applied to this seller order
        const promoTotals = new Map<number, number>();
        for (const it of sellerItems) {
          if (it.promoCodeId && it.discountAmount > 0) {
            promoTotals.set(
              it.promoCodeId,
              Number(((promoTotals.get(it.promoCodeId) || 0) + it.discountAmount).toFixed(2))
            );
          }
        }
        const insertRedemption = db.prepare(
          `INSERT INTO promo_redemptions (promo_code_id, order_id, buyer_id, seller_id, discount_amount)
           VALUES (?, ?, ?, ?, ?)`
        );
        for (const [promoId, promoDiscAmt] of promoTotals.entries()) {
          insertRedemption.run(promoId, orderId, buyer.id, sellerId, promoDiscAmt);
        }

        const paymentRes = db
          .prepare(
            `INSERT INTO payments (
              order_id, order_reference, buyer_id, seller_id, payment_gateway, amount_due, processing_fee_amount,
              status, platform_fee_percent, platform_fee_amount, seller_payout_amount, paystack_subaccount_code
            ) VALUES (?, ?, ?, ?, 'paystack', ?, ?, 'Not Reported', ?, ?, ?, ?)`
          )
          .run(
            orderId,
            orderReference,
            buyer.id,
            sellerId,
            charges.totalPayableWithFee,
            charges.processingFeeAmount,
            charges.platformFeePercent,
            charges.platformFeeAmount,
            charges.sellerPayoutAmount,
            sellerPayRow?.paystack_subaccount_code || null
          );

        db.prepare(
          `INSERT INTO payment_history (payment_id, action, status, actor_user_id, notes)
           VALUES (?, 'Order Created', 'Not Reported', ?, ?)`
        ).run(
          Number(paymentRes.lastInsertRowid),
          buyer.id,
          sellerPaystackReady
            ? `Ready for online Mobile Money / Card payment (GHS ${totalAmount.toFixed(2)}).`
            : 'Order created — awaiting seller payout linking for online checkout.'
        );

        db.prepare(
          `INSERT INTO order_tracking_events (order_id, stage, location, note, actor_user_id)
           VALUES (?, 'Order Placed', ?, ?, ?)`
        ).run(
          orderId,
          fulfillmentMethod === 'Pickup' ? 'Seller Storefront' : 'Awaiting Seller Confirmation',
          `Order ${orderReference} placed. Track dispatch & delivery status anytime.`,
          buyer.id
        );

        createNotification({
          userId: sellerId,
          title: `New Order ${orderReference}`,
          message: `${buyer.fullName} placed a new order totaling GHS ${totalAmount.toFixed(2)} (online payment pending).`,
          link: `/seller-dashboard?tab=orders&ref=${orderReference}`,
          type: 'new_order',
        });

        createdOrdersInfo.push({
          orderId,
          orderReference,
          sellerId,
          sellerEmail: sellerItems[0].sellerEmail,
          sellerBusinessName: sellerItems[0].sellerBusinessName,
          totalAmount,
          processingFeeAmount: charges.processingFeeAmount,
          totalPayableWithFee: charges.totalPayableWithFee,
          paystackReady: sellerPaystackReady,
          items: sellerItems,
        });
      }
    });

    const runCheckout = async (): Promise<{ status: number; body: Record<string, any> }> => {
      tx();

      // Enqueue genuine Brevo emails into the persistent background job queue so checkout responds immediately
      const baseUrl = getAppBaseUrl(req);
      const emailResults: Array<{ target: string; delivered: boolean; status: string }> = [];

      for (const ord of createdOrdersInfo) {
        const itemsRowsHtml = ord.items
          .map(
            (i) =>
              `<li><strong>${escapeHtml(i.title)}</strong>${i.selectedVariation ? ` (${escapeHtml(i.selectedVariation)})` : ''} × ${i.quantity} — GHS ${i.finalLineTotal.toFixed(2)}${i.discountAmount > 0 ? ` <em>(${i.discountPercent}% off via ${escapeHtml(i.appliedPromoCode || '')})</em>` : ''}</li>`
          )
          .join('');

        enqueueJob({
          type: 'send_email',
          dedupKey: `seller_order_${ord.orderReference}`,
          payload: {
            toEmail: ord.sellerEmail,
            toName: ord.sellerBusinessName,
            subject: `New AIDOOMART Order ${ord.orderReference}`,
            eventType: 'seller_new_order',
            dedupKey: `seller_order_${ord.orderReference}`,
            headline: `New Order Received: ${ord.orderReference}`,
            bodyHtml: `
            <p>A buyer has placed a new order with <strong>${escapeHtml(ord.sellerBusinessName)}</strong>.</p>
            <p><strong>Order Reference:</strong> ${escapeHtml(ord.orderReference)}<br/>
               <strong>Buyer:</strong> ${escapeHtml(buyer.fullName)} (${escapeHtml(buyerPhone)})<br/>
               <strong>Fulfilment:</strong> ${escapeHtml(fulfillmentMethod)} ${deliveryAddress ? `— ${escapeHtml(deliveryAddress)}` : ''}<br/>
               <strong>Items Subtotal:</strong> GHS ${ord.totalAmount.toFixed(2)}</p>
            <ul>${itemsRowsHtml}</ul>
            <p>Once the buyer completes online payment and clicks <em>Check Status</em>, open <strong>Payments &amp; Payouts</strong> in your Seller Dashboard to confirm receipt and accept the order.</p>
          `,
            ctaLabel: 'Review Order in Seller Dashboard',
            ctaUrl: `${baseUrl}/seller-dashboard?tab=payments`,
          },
        });
        emailResults.push({ target: `seller:${ord.orderReference}`, delivered: true, status: 'queued' });

        enqueueJob({
          type: 'send_email',
          dedupKey: `buyer_order_${ord.orderReference}`,
          payload: {
            toEmail: buyer.email,
            toName: buyer.fullName,
            subject: `AIDOOMART Order Created — ${ord.orderReference}`,
            eventType: 'buyer_order_confirmation',
            dedupKey: `buyer_order_${ord.orderReference}`,
            headline: `Order Created: ${ord.orderReference}`,
            bodyHtml: `
            <p>Hello ${escapeHtml(buyer.fullName)},</p>
            <p>Thank you for ordering from <strong>${escapeHtml(ord.sellerBusinessName)}</strong> on AIDOOMART.</p>
            <p><strong>Unique Order Reference:</strong> ${escapeHtml(ord.orderReference)}<br/>
               <strong>Order Total:</strong> GHS ${ord.totalAmount.toFixed(2)}</p>
            <ul>${itemsRowsHtml}</ul>
            <p>Open your order page to complete payment via Mobile Money or Card. After entering your MoMo PIN, click <em>"I Have Made Payment — Check Status"</em> so your seller can confirm receipt.</p>
          `,
            ctaLabel: 'Complete Online Payment',
            ctaUrl: `${baseUrl}/buyer-dashboard/orders/${ord.orderId}`,
          },
        });
        emailResults.push({ target: `buyer:${ord.orderReference}`, delivered: true, status: 'queued' });
      }
      invalidateMarketplaceCache();

      const responseBody = {
        message:
          createdOrdersInfo.length > 1
            ? `Created ${createdOrdersInfo.length} seller-specific orders. Complete online Mobile Money / Card payment for each order below.`
            : 'Order created successfully. Complete your online Mobile Money / Card payment below.',
        checkoutBatchRef,
        orders: createdOrdersInfo.map((o) => ({
          orderId: o.orderId,
          orderReference: o.orderReference,
          sellerBusinessName: o.sellerBusinessName,
          totalAmount: o.totalAmount,
          processingFeeAmount: o.processingFeeAmount,
          totalPayableWithFee: o.totalPayableWithFee,
          paystackReady: o.paystackReady,
        })),
        emailResults,
      };

      if (idempotencyKey) {
        try {
          db.prepare(
            `DELETE FROM checkout_idempotency WHERE created_at < datetime('now', '-7 days')`
          ).run();
          db.prepare(
            `INSERT OR IGNORE INTO checkout_idempotency (idempotency_key, buyer_id, checkout_batch_ref, response_json)
             VALUES (?, ?, ?, ?)`
          ).run(idempotencyKey, buyer.id, checkoutBatchRef, JSON.stringify(responseBody));
        } catch {
          // Non-fatal: order is already safely committed
        }
      }

      return { status: 201, body: responseBody };
    };

    if (lockKey) {
      const promise = runCheckout();
      inFlightCheckouts.set(lockKey, promise);
      try {
        const result = await promise;
        return res.status(result.status).json(result.body);
      } finally {
        inFlightCheckouts.delete(lockKey);
      }
    }

    const result = await runCheckout();
    return res.status(result.status).json(result.body);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to place order.';
    return res.status(400).json({ error: msg });
  }
});

buyerRouter.get('/buyer/orders', requireAuth, requireRole('buyer'), (req: Request, res: Response) => {
  const rows = db
    .prepare(
      `SELECT o.*, sp.business_name AS seller_business_name, sp.verified_badge AS seller_verified_badge,
              sp.phone AS seller_phone, sp.paystack_subaccount_code, sp.agreement_accepted AS seller_agreement_accepted,
              sp.momo_enabled, sp.momo_provider, sp.momo_account_name, sp.momo_number, sp.momo_instructions,
              sp.bank_enabled, sp.bank_name, sp.bank_account_name, sp.bank_account_number, sp.bank_branch, sp.bank_instructions
       FROM orders o
       JOIN seller_profiles sp ON sp.user_id = o.seller_id
       WHERE o.buyer_id = ? AND COALESCE(o.buyer_hidden, 0) = 0
       ORDER BY o.created_at DESC
       LIMIT 100`
    )
    .all(req.authUser!.id) as Record<string, any>[];

  return res.json({ orders: rows.map(formatOrderDetail) });
});

buyerRouter.delete('/buyer/orders/:id/history', requireAuth, requireRole('buyer'), (req: Request, res: Response) => {
  const orderId = parsePositiveIntId(req.params.id);
  if (!orderId) {
    return res.status(400).json({ error: 'Invalid order ID.' });
  }
  const buyerId = req.authUser!.id;
  const order = db
    .prepare(`SELECT id, order_reference, order_status FROM orders WHERE id = ? AND buyer_id = ?`)
    .get(orderId, buyerId) as { id: number; order_reference: string; order_status: string } | undefined;

  if (!order) {
    return res.status(404).json({ error: 'Order not found.' });
  }

  if (!['Completed', 'Cancelled'].includes(order.order_status)) {
    return res.status(400).json({
      error: 'Only Completed or Cancelled orders can be cleared from your history.',
    });
  }

  const activeRefund = db
    .prepare(
      `SELECT stage FROM refund_requests
       WHERE order_id = ? AND stage NOT IN ('Refunded', 'Admin Rejected', 'Cancelled')`
    )
    .get(orderId) as { stage: string } | undefined;

  if (activeRefund) {
    return res.status(400).json({
      error: `This order has an active refund claim (${activeRefund.stage}) and cannot be hidden until resolved.`,
    });
  }

  db.prepare(`UPDATE orders SET buyer_hidden = 1, updated_at = datetime('now') WHERE id = ? AND buyer_id = ?`).run(
    orderId,
    buyerId
  );

  return res.json({
    ok: true,
    message: `Order ${order.order_reference} cleared from your buyer history. Seller & platform audit records remain safely preserved.`,
  });
});

buyerRouter.post('/buyer/orders/clear-history', requireAuth, requireRole('buyer'), (req: Request, res: Response) => {
  const buyerId = req.authUser!.id;
  const upd = db
    .prepare(
      `UPDATE orders
       SET buyer_hidden = 1, updated_at = datetime('now')
       WHERE buyer_id = ?
         AND COALESCE(buyer_hidden, 0) = 0
         AND order_status IN ('Completed', 'Cancelled')
         AND NOT EXISTS (
           SELECT 1 FROM refund_requests rr
           WHERE rr.order_id = orders.id
             AND rr.stage NOT IN ('Refunded', 'Admin Rejected', 'Cancelled')
         )`
    )
    .run(buyerId);

  return res.json({
    ok: true,
    clearedCount: upd.changes,
    message:
      upd.changes > 0
        ? `Cleared ${upd.changes} completed/cancelled ${upd.changes === 1 ? 'order' : 'orders'} from your buyer history.`
        : 'No completed or cancelled orders eligible to clear right now.',
  });
});

buyerRouter.get('/buyer/orders/:id', requireAuth, requireRole('buyer'), (req: Request, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    return res.status(400).json({ error: 'Invalid order ID.' });
  }
  const row = db
    .prepare(
      `SELECT o.*, sp.business_name AS seller_business_name, sp.verified_badge AS seller_verified_badge,
              sp.phone AS seller_phone, sp.paystack_subaccount_code, sp.agreement_accepted AS seller_agreement_accepted,
              sp.momo_enabled, sp.momo_provider, sp.momo_account_name, sp.momo_number, sp.momo_instructions,
              sp.bank_enabled, sp.bank_name, sp.bank_account_name, sp.bank_account_number, sp.bank_branch, sp.bank_instructions
       FROM orders o
       JOIN seller_profiles sp ON sp.user_id = o.seller_id
       WHERE o.id = ? AND o.buyer_id = ?`
    )
    .get(id, req.authUser!.id) as Record<string, any> | undefined;

  if (!row) {
    return res.status(404).json({ error: 'Order not found.' });
  }
  return res.json({ order: formatOrderDetail(row) });
});

buyerRouter.post(
  '/buyer/orders/:id/confirm-delivery',
  requireAuth,
  requireRole('buyer'),
  async (req: Request, res: Response) => {
    const orderId = parsePositiveIntId(req.params.id);
    if (!orderId) {
      return res.status(400).json({ error: 'Invalid order ID.' });
    }
    const buyer = req.authUser!;
    const order = db
      .prepare(
        `SELECT o.*, sp.business_name, u.email AS seller_email
         FROM orders o
         JOIN seller_profiles sp ON sp.user_id = o.seller_id
         JOIN users u ON u.id = o.seller_id
         WHERE o.id = ? AND o.buyer_id = ?`
      )
      .get(orderId, buyer.id) as Record<string, any> | undefined;

    if (!order) {
      return res.status(404).json({ error: 'Order not found.' });
    }
    if (order.order_status === 'Cancelled') {
      return res.status(400).json({ error: 'Cancelled orders cannot be confirmed delivered.' });
    }
    if (order.order_status === 'Completed') {
      return res.json({ message: 'Order delivery is already confirmed.', orderStatus: 'Completed' });
    }

    const confirmedAt = new Date().toISOString();
    db.transaction(() => {
      db.prepare(
        `UPDATE orders
         SET order_status = 'Completed',
             tracking_stage = 'Delivered / Completed',
             delivery_confirmed_by = 'buyer',
             delivery_confirmed_at = ?,
             rider_tracking_active = 0,
             rider_token_hash = '',
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(confirmedAt, orderId);

      db.prepare(
        `INSERT INTO order_tracking_events (order_id, stage, location, note, courier_name, waybill_number, actor_user_id)
         VALUES (?, 'Delivered / Completed', ?, ?, ?, ?, ?)`
      ).run(
        orderId,
        order.tracking_location || order.delivery_address || 'Delivery Address',
        'Buyer confirmed physical delivery received.',
        order.courier_name || '',
        order.waybill_number || '',
        buyer.id
      );

      const payRow = db
        .prepare(`SELECT id, status, gateway_verified, escrow_status FROM payments WHERE order_id = ?`)
        .get(orderId) as
        | { id: number; status: string; gateway_verified: number; escrow_status: string }
        | undefined;

      if (
        payRow &&
        (payRow.gateway_verified === 1 || payRow.status === 'Payment Confirmed') &&
        !['Disputed / Frozen', 'Refunded'].includes(payRow.escrow_status)
      ) {
        db.prepare(
          `UPDATE payments
           SET escrow_status = 'Released on Delivery PIN',
               escrow_released_at = datetime('now'),
               escrow_release_trigger = 'buyer',
               updated_at = datetime('now')
           WHERE id = ?`
        ).run(payRow.id);

        db.prepare(
          `INSERT INTO payment_history (payment_id, action, status, actor_user_id, notes)
           VALUES (?, 'Escrow Released on Delivery Handover', ?, ?, 'Buyer confirmed physical delivery received.')`
        ).run(payRow.id, payRow.status, buyer.id);
      }

      createNotification({
        userId: order.seller_id,
        title: `Delivery Confirmed: ${order.order_reference}`,
        message: `${buyer.fullName} confirmed delivery received for order ${order.order_reference}. Escrow protection is now released.`,
        link: `/seller-dashboard?tab=payments`,
        type: 'order_completed',
      });
    })();

    return res.json({
      message: 'Thank you! Order delivery confirmed and marked Completed.',
      orderStatus: 'Completed',
    });
  }
);

buyerRouter.post('/buyer/orders/:id/report-payment', requireAuth, requireRole('buyer'), (_req: Request, res: Response) => {
  return res.status(410).json({
    error:
      'Direct manual payment reporting has been removed. Please complete payment via Online Checkout (Mobile Money / Card) and click "I Have Made Payment — Check Status".',
  });
});

buyerRouter.post('/buyer/orders/:id/cancel', requireAuth, requireRole('buyer'), async (req: Request, res: Response) => {
  const orderId = parsePositiveIntId(req.params.id);
  if (!orderId) {
    return res.status(400).json({ error: 'Invalid order ID.' });
  }
  const buyer = req.authUser!;
  const reason = sanitizeText(req.body?.reason, 400);

  const order = db
    .prepare(
      `SELECT o.*, sp.business_name, u.email AS seller_email
       FROM orders o
       JOIN seller_profiles sp ON sp.user_id = o.seller_id
       JOIN users u ON u.id = o.seller_id
       WHERE o.id = ? AND o.buyer_id = ?`
    )
    .get(orderId, buyer.id) as Record<string, any> | undefined;

  if (!order) {
    return res.status(404).json({ error: 'Order not found.' });
  }
  if (order.order_status === 'Cancelled') {
    return res.status(400).json({ error: 'This order is already cancelled.' });
  }
  if (order.order_status === 'Completed') {
    return res.status(400).json({
      error: 'Completed orders cannot be cancelled directly. Use Request Refund or submit a complaint if there is an issue.',
    });
  }
  if (order.order_status === 'Ready for Pickup / Dispatch') {
    return res.status(400).json({
      error: 'This order is already dispatched / ready for pickup. Use Request Refund or message the seller directly.',
    });
  }

  const payment = db.prepare(`SELECT id, status, payment_gateway, buyer_notes FROM payments WHERE order_id = ?`).get(orderId) as
    | { id: number; status: string; payment_gateway?: string; buyer_notes: string | null }
    | undefined;

  if (payment?.status === 'Payment Confirmed') {
    return res.status(400).json({
      error:
        'Payment for this order is already confirmed. Please use "Request Refund" and select a valid refund reason so your refund passes through review.',
    });
  }

  const hasPaidOrReported =
    payment &&
    ['Payment Reported — Awaiting Seller Verification', 'Payment Confirmed', 'Payment Amount Mismatch', 'Payment Under Review'].includes(
      payment.status
    );
  const nextPaymentStatus = hasPaidOrReported ? 'Refund Pending' : 'Payment Cancelled';
  const trackingNote = reason ? `Cancelled by buyer: ${reason}` : 'Cancelled by buyer before dispatch.';

  db.transaction(() => {
    const orderItems = db
      .prepare(`SELECT product_id, quantity FROM order_items WHERE order_id = ?`)
      .all(orderId) as Array<{ product_id: number; quantity: number }>;

    const restoreStock = db.prepare(`UPDATE products SET stock = stock + ?, updated_at = datetime('now') WHERE id = ?`);
    for (const oi of orderItems) {
      restoreStock.run(oi.quantity, oi.product_id);
    }

    db.prepare(
      `UPDATE orders
       SET order_status = 'Cancelled', tracking_stage = 'Cancelled', tracking_note = ?,
           rider_tracking_active = 0, rider_token_hash = '',
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(trackingNote, orderId);

    db.prepare(
      `INSERT INTO order_tracking_events (order_id, stage, location, note, actor_user_id)
       VALUES (?, 'Cancelled', '', ?, ?)`
    ).run(orderId, trackingNote, buyer.id);

    if (payment) {
      const updatedNotes = reason
        ? [payment.buyer_notes, `Cancellation reason: ${reason}`].filter(Boolean).join(' | ').slice(0, 500)
        : payment.buyer_notes;

      db.prepare(
        `UPDATE payments
         SET status = ?,
             escrow_status = ?,
             buyer_notes = ?,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        nextPaymentStatus,
        hasPaidOrReported ? 'Disputed / Frozen' : 'Not Funded',
        updatedNotes,
        payment.id
      );

      db.prepare(
        `INSERT INTO payment_history (payment_id, action, status, actor_user_id, notes)
         VALUES (?, 'Buyer Cancelled Order', ?, ?, ?)`
      ).run(
        payment.id,
        nextPaymentStatus,
        buyer.id,
        hasPaidOrReported
          ? `Buyer cancelled order after payment report (${reason || 'No reason specified'}). Refund marked pending.`
          : `Buyer cancelled unpaid order (${reason || 'No reason specified'}).`
      );
    }

    createNotification({
      userId: order.seller_id,
      title: `Order ${order.order_reference} Cancelled by Buyer`,
      message: hasPaidOrReported
        ? `${buyer.fullName} cancelled order ${order.order_reference} and requires a refund.${reason ? ` Reason: ${reason}` : ''}`
        : `${buyer.fullName} cancelled order ${order.order_reference}. Stock was automatically restored.${reason ? ` Reason: ${reason}` : ''}`,
      link: hasPaidOrReported ? `/seller-dashboard?tab=payments` : `/seller-dashboard?tab=orders`,
      type: 'order_cancelled',
    });
  })();

  const baseUrl = getAppBaseUrl(req);
  await sendTransactionalEmail({
    toEmail: order.seller_email,
    toName: order.business_name,
    subject: `Order ${order.order_reference} Cancelled by Buyer`,
    eventType: 'seller_order_cancelled',
    headline: `Order Cancelled: ${order.order_reference}`,
    bodyHtml: `
      <p><strong>${escapeHtml(buyer.fullName)}</strong> has cancelled order <strong>${escapeHtml(order.order_reference)}</strong>.</p>
      ${reason ? `<p><strong>Reason:</strong> ${escapeHtml(reason)}</p>` : ''}
      <p>${
        hasPaidOrReported
          ? 'Because payment was already reported or confirmed, this order has been marked <strong>Refund Pending</strong>. Please review and return the buyer’s funds.'
          : 'Item stock has been automatically restored to your inventory.'
      }</p>
    `,
    ctaLabel: hasPaidOrReported ? 'Review Refund in Payments' : 'View Orders in Dashboard',
    ctaUrl: `${baseUrl}/seller-dashboard?tab=${hasPaidOrReported ? 'payments' : 'orders'}`,
  });

  return res.json({
    message: hasPaidOrReported
      ? 'Order cancelled and refund request sent to the seller.'
      : 'Order cancelled and product stock restored.',
    orderStatus: 'Cancelled',
    paymentStatus: nextPaymentStatus,
  });
});

buyerRouter.post('/buyer/orders/:id/request-refund', requireAuth, requireRole('buyer'), async (req: Request, res: Response) => {
  const orderId = parsePositiveIntId(req.params.id);
  if (!orderId) {
    return res.status(400).json({ error: 'Invalid order ID.' });
  }
  const buyer = req.authUser!;
  const reasonCategory = sanitizeText(req.body?.reasonCategory, 100);
  const reasonDetails = sanitizeText(req.body?.reasonDetails || req.body?.reason, 800);
  const refundDetails = sanitizeText(req.body?.refundDetails, 240);

  if (!VALID_REFUND_REASONS.includes(reasonCategory as any)) {
    return res.status(400).json({
      error: `Please select a valid refund reason: ${VALID_REFUND_REASONS.join(', ')}.`,
    });
  }
  if (!reasonDetails || reasonDetails.length < 20) {
    return res.status(400).json({
      error: 'Please provide a detailed explanation for your refund claim (at least 20 characters).',
    });
  }

  const order = db
    .prepare(
      `SELECT o.*, sp.business_name, u.email AS seller_email
       FROM orders o
       JOIN seller_profiles sp ON sp.user_id = o.seller_id
       JOIN users u ON u.id = o.seller_id
       WHERE o.id = ? AND o.buyer_id = ?`
    )
    .get(orderId, buyer.id) as Record<string, any> | undefined;

  if (!order) {
    return res.status(404).json({ error: 'Order not found.' });
  }

  const payment = db
    .prepare(`SELECT id, status, payment_gateway, amount_due, amount_confirmed, buyer_notes FROM payments WHERE order_id = ?`)
    .get(orderId) as
    | {
        id: number;
        status: string;
        payment_gateway: string;
        amount_due: number;
        amount_confirmed: number | null;
        buyer_notes: string | null;
      }
    | undefined;

  if (!payment) {
    return res.status(404).json({ error: 'Payment record not found.' });
  }
  if (payment.status === 'Not Reported' || payment.status === 'Payment Cancelled') {
    return res.status(400).json({
      error: 'No payment has been made on this order. You can simply cancel the order instead.',
    });
  }
  if (payment.status === 'Refunded') {
    return res.status(400).json({ error: 'This order has already been marked Refunded.' });
  }

  const existingRefund = db
    .prepare(`SELECT id, stage FROM refund_requests WHERE order_id = ?`)
    .get(orderId) as { id: number; stage: string } | undefined;

  if (existingRefund && !['Cancelled', 'Admin Rejected'].includes(existingRefund.stage)) {
    return res.status(400).json({
      error: `A refund request for this order is already at stage "${existingRefund.stage}".`,
    });
  }

  if (payment.payment_gateway !== 'paystack' && !refundDetails) {
    return res.status(400).json({
      error: 'Please provide your Mobile Money or Bank account details so your refund can be returned.',
    });
  }

  const amountRequested = Number(payment.amount_confirmed || payment.amount_due || order.total_amount);
  const noteSummary = `Refund Request [${reasonCategory}]: ${reasonDetails}${
    refundDetails ? ` | Return To: ${refundDetails}` : ''
  }`;
  const combinedBuyerNotes = [payment.buyer_notes, noteSummary].filter(Boolean).join(' | ').slice(0, 500);

  let refundRequestId = 0;

  db.transaction(() => {
    if (existingRefund) {
      db.prepare(
        `UPDATE refund_requests
         SET amount_requested = ?, reason_category = ?, reason_details = ?, return_account_details = ?,
             stage = 'Requested', seller_response_note = '', seller_responded_at = NULL,
             admin_decision_note = '', admin_decided_by = NULL, admin_decided_at = NULL,
             paystack_refund_id = NULL, paystack_refund_status = NULL, refunded_at = NULL,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(amountRequested, reasonCategory, reasonDetails, refundDetails, existingRefund.id);
      refundRequestId = existingRefund.id;
    } else {
      const ins = db
        .prepare(
          `INSERT INTO refund_requests (
            order_id, order_reference, payment_id, buyer_id, seller_id,
            amount_requested, reason_category, reason_details, return_account_details, stage
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Requested')`
        )
        .run(
          orderId,
          order.order_reference,
          payment.id,
          buyer.id,
          order.seller_id,
          amountRequested,
          reasonCategory,
          reasonDetails,
          refundDetails
        );
      refundRequestId = Number(ins.lastInsertRowid);
    }

    db.prepare(
      `INSERT INTO refund_events (refund_request_id, stage, actor_user_id, actor_role, note)
       VALUES (?, 'Requested', ?, 'buyer', ?)`
    ).run(refundRequestId, buyer.id, `[${reasonCategory}] ${reasonDetails}`);

    db.prepare(
      `UPDATE payments
       SET status = 'Refund Pending',
           escrow_status = 'Disputed / Frozen',
           buyer_notes = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(combinedBuyerNotes, payment.id);

    db.prepare(
      `INSERT INTO payment_history (payment_id, action, status, actor_user_id, notes)
       VALUES (?, 'Buyer Requested Refund', 'Refund Pending', ?, ?)`
    ).run(payment.id, buyer.id, noteSummary.slice(0, 500));

    createNotification({
      userId: order.seller_id,
      title: `Refund Requested: ${order.order_reference}`,
      message: `${buyer.fullName} requested a refund (${reasonCategory}) for order ${order.order_reference}. Review and respond in your Seller Dashboard.`,
      link: `/seller-dashboard?tab=orders`,
      type: 'refund_requested',
    });

    const admins = db.prepare(`SELECT id FROM users WHERE role = 'admin'`).all() as Array<{ id: number }>;
    for (const adm of admins) {
      createNotification({
        userId: adm.id,
        title: `New Refund Request: ${order.order_reference}`,
        message: `${buyer.fullName} requested GHS ${amountRequested.toFixed(2)} refund from ${order.business_name} (${reasonCategory}).`,
        link: `/myaidoo?tab=refunds`,
        type: 'refund_requested',
      });
    }
  })();

  const baseUrl = getAppBaseUrl(req);
  await sendTransactionalEmail({
    toEmail: order.seller_email,
    toName: order.business_name,
    subject: `Refund Requested for Order ${order.order_reference} — ${reasonCategory}`,
    eventType: 'seller_refund_requested',
    headline: `Refund Request (${reasonCategory}): ${order.order_reference}`,
    bodyHtml: `
      <p>Buyer <strong>${escapeHtml(buyer.fullName)}</strong> (${escapeHtml(
        buyer.phone || buyer.email
      )}) submitted a staged refund claim for order <strong>${escapeHtml(order.order_reference)}</strong>.</p>
      <p><strong>Amount:</strong> GHS ${amountRequested.toFixed(2)}<br/>
         <strong>Valid Reason Category:</strong> ${escapeHtml(reasonCategory)}<br/>
         <strong>Details:</strong> ${escapeHtml(reasonDetails)}</p>
      ${refundDetails ? `<p><strong>Return Account Details:</strong> ${escapeHtml(refundDetails)}</p>` : ''}
      <p>Please open your Seller Dashboard to approve this refund or submit a dispute for Administrator review.</p>
    `,
    ctaLabel: 'Review Refund in Seller Dashboard',
    ctaUrl: `${baseUrl}/seller-dashboard?tab=orders`,
  }).catch(() => {});

  await sendAdminAlertEmail({
    subject: `AIDOOMART Refund Alert: Order ${order.order_reference}`,
    eventType: 'admin_refund_requested',
    headline: `New Refund Request: ${order.order_reference}`,
    bodyHtml: `
      <p><strong>Buyer:</strong> ${escapeHtml(buyer.fullName)} (${escapeHtml(buyer.email)})<br/>
         <strong>Seller:</strong> ${escapeHtml(order.business_name)}<br/>
         <strong>Amount:</strong> GHS ${amountRequested.toFixed(2)}<br/>
         <strong>Reason:</strong> ${escapeHtml(reasonCategory)} — ${escapeHtml(reasonDetails)}</p>
    `,
    ctaLabel: 'View Refunds in Admin Dashboard',
    ctaUrl: `${baseUrl}/myaidoo?tab=refunds`,
  }).catch(() => {});

  return res.json({
    message:
      'Refund request submitted and moved to Stage 1 (Requested). The seller will review and respond, with Admin arbitration available if disputed.',
    status: 'Refund Pending',
    refundStage: 'Requested',
    refundRequestId,
  });
});

buyerRouter.post(
  '/buyer/refunds/:refundId/cancel',
  requireAuth,
  requireRole('buyer'),
  (req: Request, res: Response) => {
    const buyer = req.authUser!;
    const refundId = parsePositiveIntId(req.params.refundId);
    if (!refundId) {
      return res.status(400).json({ error: 'Invalid refund request ID.' });
    }

    const row = db
      .prepare(
        `SELECT rr.*, p.amount_confirmed, p.payment_gateway
         FROM refund_requests rr
         JOIN payments p ON p.id = rr.payment_id
         WHERE rr.id = ? AND rr.buyer_id = ?`
      )
      .get(refundId, buyer.id) as Record<string, any> | undefined;

    if (!row) {
      return res.status(404).json({ error: 'Refund request not found.' });
    }
    if (!['Requested', 'Under Seller Review'].includes(row.stage)) {
      return res.status(400).json({
        error: `Refund request cannot be withdrawn once at stage "${row.stage}".`,
      });
    }

    const restoredPaymentStatus =
      row.amount_confirmed !== null && Number(row.amount_confirmed) > 0
        ? 'Payment Confirmed'
        : 'Payment Reported — Awaiting Seller Verification';

    db.transaction(() => {
      db.prepare(`UPDATE refund_requests SET stage = 'Cancelled', updated_at = datetime('now') WHERE id = ?`).run(
        refundId
      );
      db.prepare(
        `INSERT INTO refund_events (refund_request_id, stage, actor_user_id, actor_role, note)
         VALUES (?, 'Cancelled', ?, 'buyer', 'Buyer withdrew their refund request.')`
      ).run(refundId, buyer.id);
      const orderState = db
        .prepare(`SELECT order_status FROM orders WHERE id = ?`)
        .get(row.order_id) as { order_status: string } | undefined;
      const restoredEscrowStatus =
        orderState?.order_status === 'Completed'
          ? 'Released on Delivery PIN'
          : 'Held Pending Handover PIN';

      db.prepare(
        `UPDATE payments
         SET status = ?,
             escrow_status = CASE WHEN gateway_verified = 1 OR status = 'Payment Confirmed' OR ? = 'Payment Confirmed' THEN ? ELSE 'Not Funded' END,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(restoredPaymentStatus, restoredPaymentStatus, restoredEscrowStatus, row.payment_id);
      db.prepare(
        `INSERT INTO payment_history (payment_id, action, status, actor_user_id, notes)
         VALUES (?, 'Buyer Withdrew Refund Request', ?, ?, 'Payment status restored.')`
      ).run(row.payment_id, restoredPaymentStatus, buyer.id);
    })();

    return res.json({ message: 'Refund request withdrawn.', stage: 'Cancelled' });
  }
);

buyerRouter.get('/buyer/reviews/eligible', requireAuth, requireRole('buyer'), (req: Request, res: Response) => {
  const eligible = db
    .prepare(
      `SELECT o.id AS orderId, o.order_reference AS orderReference, o.created_at AS orderDate,
              oi.product_id AS productId, oi.product_title AS productTitle, oi.product_image AS productImage
       FROM orders o
       JOIN order_items oi ON oi.order_id = o.id
       LEFT JOIN reviews r ON r.order_id = o.id AND r.product_id = oi.product_id AND r.buyer_id = o.buyer_id
       WHERE o.buyer_id = ?
         AND o.order_status = 'Completed'
         AND r.id IS NULL
       ORDER BY o.created_at DESC`
    )
    .all(req.authUser!.id);

  const submitted = db
    .prepare(
      `SELECT r.id, r.product_id AS productId, p.title AS productTitle, r.order_id AS orderId,
              r.rating, r.comment, r.seller_response AS sellerResponse, r.created_at AS createdAt
       FROM reviews r
       JOIN products p ON p.id = r.product_id
       WHERE r.buyer_id = ?
       ORDER BY r.created_at DESC`
    )
    .all(req.authUser!.id);

  return res.json({ eligible, submitted });
});

buyerRouter.post('/buyer/reviews', requireAuth, requireRole('buyer'), (req: Request, res: Response) => {
  const buyer = req.authUser!;
  if (buyer.accountStatus !== 'Active') {
    return res.status(403).json({ error: 'Your account is currently restricted from posting reviews.' });
  }
  const orderId = parsePositiveIntId(req.body?.orderId);
  const productId = parsePositiveIntId(req.body?.productId);
  const rating = Math.floor(Number(req.body?.rating));
  const comment = sanitizeText(req.body?.comment, 1000);

  if (!orderId || !productId) {
    return res.status(400).json({ error: 'Valid order and product are required.' });
  }
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ error: 'Rating must be between 1 and 5 stars.' });
  }
  if (!comment || comment.length < 5) {
    return res.status(400).json({ error: 'Please write a short review (at least 5 characters).' });
  }

  // Strictly verify completed qualifying purchase
  const qualifying = db
    .prepare(
      `SELECT o.id, o.seller_id
       FROM orders o
       JOIN order_items oi ON oi.order_id = o.id
       WHERE o.id = ? AND o.buyer_id = ? AND oi.product_id = ? AND o.order_status = 'Completed'
       LIMIT 1`
    )
    .get(orderId, buyer.id, productId) as { id: number; seller_id: number } | undefined;

  if (!qualifying) {
    return res.status(403).json({
      error: 'Only buyers with a completed order for this product can submit a verified-purchase review.',
    });
  }

  const existing = db
    .prepare(`SELECT id FROM reviews WHERE order_id = ? AND product_id = ? AND buyer_id = ?`)
    .get(orderId, productId, buyer.id);
  if (existing) {
    return res.status(409).json({ error: 'You have already submitted a review for this purchase.' });
  }

  db.prepare(
    `INSERT INTO reviews (product_id, order_id, buyer_id, rating, comment) VALUES (?, ?, ?, ?, ?)`
  ).run(productId, orderId, buyer.id, rating, comment);

  createNotification({
    userId: qualifying.seller_id,
    title: 'New Verified Product Review',
    message: `${buyer.fullName} left a ${rating}-star review on your product.`,
    link: `/seller-dashboard?tab=feedback`,
    type: 'review',
  });

  return res.status(201).json({ message: 'Thank you. Your verified-purchase review has been published.' });
});

buyerRouter.get('/buyer/complaints', requireAuth, requireRole('buyer'), (req: Request, res: Response) => {
  const complaints = db
    .prepare(
      `SELECT c.id, c.order_id AS orderId, o.order_reference AS orderReference,
              c.reporter_id AS reporterId, u.full_name AS reporterName, u.role AS reporterRole,
              c.target_seller_id AS targetSellerId, sp.business_name AS targetSellerName,
              c.subject, c.message, c.status, c.seller_response AS sellerResponse,
              c.admin_notes AS adminNotes, c.created_at AS createdAt, c.updated_at AS updatedAt
       FROM complaints c
       JOIN users u ON u.id = c.reporter_id
       LEFT JOIN orders o ON o.id = c.order_id
       LEFT JOIN seller_profiles sp ON sp.user_id = c.target_seller_id
       WHERE c.reporter_id = ?
       ORDER BY c.created_at DESC`
    )
    .all(req.authUser!.id);
  return res.json({ complaints });
});

buyerRouter.post('/buyer/complaints', requireAuth, requireRole('buyer'), (req: Request, res: Response) => {
  const buyer = req.authUser!;
  const orderId = req.body?.orderId ? parsePositiveIntId(req.body.orderId) : null;
  if (req.body?.orderId && !orderId) {
    return res.status(400).json({ error: 'Invalid order reference.' });
  }
  const subject = sanitizeText(req.body?.subject, 160);
  const message = sanitizeText(req.body?.message, 1500);

  if (!subject || !message) {
    return res.status(400).json({ error: 'Subject and detailed message are required.' });
  }

  let targetSellerId: number | null = null;
  if (orderId) {
    const ord = db.prepare(`SELECT id, seller_id FROM orders WHERE id = ? AND buyer_id = ?`).get(orderId, buyer.id) as
      | { id: number; seller_id: number }
      | undefined;
    if (!ord) {
      return res.status(404).json({ error: 'Referenced order not found.' });
    }
    targetSellerId = ord.seller_id;
  }

  db.prepare(
    `INSERT INTO complaints (order_id, reporter_id, target_seller_id, subject, message)
     VALUES (?, ?, ?, ?, ?)`
  ).run(orderId, buyer.id, targetSellerId, subject, message);

  if (targetSellerId) {
    createNotification({
      userId: targetSellerId,
      title: 'New Buyer Complaint / Feedback',
      message: `${buyer.fullName} submitted feedback: "${subject}".`,
      link: '/seller-dashboard?tab=feedback',
      type: 'complaint',
    });
  }

  const admin = db.prepare(`SELECT id FROM users WHERE role = 'admin' LIMIT 1`).get() as { id: number } | undefined;
  if (admin) {
    createNotification({
      userId: admin.id,
      title: 'New Marketplace Complaint',
      message: `${buyer.fullName} filed a complaint: "${subject}".`,
      link: '/myaidoo?tab=complaints',
      type: 'complaint',
    });
  }

  return res.status(201).json({ message: 'Your complaint / feedback has been submitted.' });
});

buyerRouter.get('/buyer/messages', requireAuth, requireRole('buyer'), (req: Request, res: Response) => {
  const buyerId = req.authUser!.id;
  const focusSellerId = req.query.sellerId ? Number(req.query.sellerId) : null;

  const sellersRows = db
    .prepare(
      `SELECT DISTINCT sp.user_id AS sellerId, sp.business_name AS businessName,
              sp.verified_badge AS verifiedBadge, sp.phone AS phone, sp.storefront_image AS storefrontImage
       FROM seller_messages sm
       JOIN seller_profiles sp ON sp.user_id = sm.seller_id
       WHERE sm.buyer_id = ?`
    )
    .all(buyerId) as Array<Record<string, any>>;

  const sellerMap = new Map<number, Record<string, any>>();
  for (const s of sellersRows) {
    sellerMap.set(s.sellerId, s);
  }

  if (focusSellerId && Number.isFinite(focusSellerId) && !sellerMap.has(focusSellerId)) {
    const focus = db
      .prepare(
        `SELECT sp.user_id AS sellerId, sp.business_name AS businessName,
                sp.verified_badge AS verifiedBadge, sp.phone AS phone, sp.storefront_image AS storefrontImage
         FROM seller_profiles sp
         JOIN users u ON u.id = sp.user_id
         WHERE sp.user_id = ? AND sp.application_status = 'Approved' AND u.account_status = 'Active'`
      )
      .get(focusSellerId) as Record<string, any> | undefined;
    if (focus) {
      sellerMap.set(focus.sellerId, focus);
    }
  }

  const msgStmt = db.prepare(
    `SELECT sm.id, sm.buyer_id AS buyerId, sm.seller_id AS sellerId, sm.sender_id AS senderId,
            sm.product_id AS productId, p.title AS productTitle,
            sm.order_id AS orderId, o.order_reference AS orderReference,
            sm.message, sm.is_read AS isRead, sm.created_at AS createdAt
     FROM seller_messages sm
     LEFT JOIN products p ON p.id = sm.product_id
     LEFT JOIN orders o ON o.id = sm.order_id
     WHERE sm.buyer_id = ? AND sm.seller_id = ?
     ORDER BY sm.created_at ASC, sm.id ASC`
  );

  const conversations = Array.from(sellerMap.values()).map((s) => {
    const messages = msgStmt.all(buyerId, s.sellerId) as Array<Record<string, any>>;
    const unreadCount = messages.filter((m) => m.senderId !== buyerId && !m.isRead).length;
    const last = messages[messages.length - 1];
    return {
      sellerId: s.sellerId,
      sellerBusinessName: s.businessName,
      sellerVerifiedBadge: Boolean(s.verifiedBadge),
      sellerPhone: s.phone || '',
      storefrontImage: s.storefrontImage || null,
      unreadCount,
      lastMessage: last ? last.message : '',
      lastAt: last ? last.createdAt : null,
      messages: messages.map((m) => ({
        ...m,
        isRead: Boolean(m.isRead),
      })),
    };
  });

  conversations.sort((a, b) => {
    if (!a.lastAt && !b.lastAt) return 0;
    if (!a.lastAt) return -1;
    if (!b.lastAt) return 1;
    return String(b.lastAt).localeCompare(String(a.lastAt));
  });

  return res.json({ conversations });
});

buyerRouter.post('/buyer/messages', requireAuth, requireRole('buyer'), (req: Request, res: Response) => {
  const buyer = req.authUser!;
  if (buyer.accountStatus !== 'Active') {
    return res.status(403).json({ error: 'Your account is currently restricted from sending messages.' });
  }
  const sellerId = parsePositiveIntId(req.body?.sellerId);
  const productId = req.body?.productId ? parsePositiveIntId(req.body.productId) : null;
  const orderId = req.body?.orderId ? parsePositiveIntId(req.body.orderId) : null;
  const message = sanitizeText(req.body?.message, 1200);

  if (!sellerId) {
    return res.status(400).json({ error: 'Valid seller is required.' });
  }
  if (req.body?.productId && !productId) {
    return res.status(400).json({ error: 'Invalid product reference.' });
  }
  if (req.body?.orderId && !orderId) {
    return res.status(400).json({ error: 'Invalid order reference.' });
  }
  if (!message) {
    return res.status(400).json({ error: 'Please write a message before sending.' });
  }

  const seller = db
    .prepare(
      `SELECT sp.user_id, sp.business_name
       FROM seller_profiles sp
       JOIN users u ON u.id = sp.user_id
       WHERE sp.user_id = ? AND sp.application_status = 'Approved' AND u.account_status = 'Active'`
    )
    .get(sellerId) as { user_id: number; business_name: string } | undefined;

  if (!seller) {
    return res.status(404).json({ error: 'Seller storefront is not available for messaging.' });
  }

  if (productId) {
    const prod = db
      .prepare(`SELECT id FROM products WHERE id = ? AND seller_id = ? AND published = 1 AND moderated_reason IS NULL`)
      .get(productId, sellerId);
    if (!prod) {
      return res.status(400).json({ error: 'Referenced product does not belong to this seller.' });
    }
  }
  if (orderId) {
    const ord = db
      .prepare(`SELECT id FROM orders WHERE id = ? AND buyer_id = ? AND seller_id = ?`)
      .get(orderId, buyer.id, sellerId);
    if (!ord) {
      return res.status(400).json({ error: 'Referenced order does not belong to your account with this seller.' });
    }
  }

  const info = db
    .prepare(
      `INSERT INTO seller_messages (buyer_id, seller_id, sender_id, product_id, order_id, message)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(buyer.id, sellerId, buyer.id, productId, orderId, message);

  db.prepare(
    `UPDATE seller_messages SET is_read = 1
     WHERE buyer_id = ? AND seller_id = ? AND sender_id != ? AND is_read = 0`
  ).run(buyer.id, sellerId, buyer.id);

  const buyerFirstName = buyer.fullName.trim().split(/\s+/)[0] || buyer.fullName;
  createNotification({
    userId: sellerId,
    title: `New Message from ${buyerFirstName}`,
    message: message.slice(0, 140),
    link: `/seller-dashboard?tab=messages&buyerId=${buyer.id}`,
    type: 'buyer_message',
  });

  return res.status(201).json({
    message: 'Message sent to seller.',
    id: Number(info.lastInsertRowid),
  });
});

buyerRouter.post('/buyer/messages/:sellerId/read', requireAuth, requireRole('buyer'), (req: Request, res: Response) => {
  const buyerId = req.authUser!.id;
  const sellerId = parsePositiveIntId(req.params.sellerId);
  if (!sellerId) {
    return res.status(400).json({ error: 'Invalid seller.' });
  }
  db.prepare(
    `UPDATE seller_messages SET is_read = 1
     WHERE buyer_id = ? AND seller_id = ? AND sender_id != ? AND is_read = 0`
  ).run(buyerId, sellerId, buyerId);
  return res.json({ ok: true });
});

buyerRouter.get('/buyer/wishlist', requireAuth, requireRole('buyer'), (req: Request, res: Response) => {
  const buyerId = req.authUser!.id;
  const rows = db
    .prepare(
      `SELECT wi.id AS wishlistId, wi.saved_price AS savedPrice, wi.created_at AS savedAt,
              p.*, c.name AS category_name, c.slug AS category_slug,
              sp.id AS seller_profile_id, sp.business_name, sp.description AS seller_description,
              sp.storefront_image, sp.verified_badge, sp.location_city,
              sp.delivery_pickup_notes, sp.phone AS seller_phone,
              (SELECT AVG(r.rating) FROM reviews r WHERE r.product_id = p.id) AS rating_avg,
              (SELECT COUNT(*) FROM reviews r WHERE r.product_id = p.id) AS review_count
       FROM wishlist_items wi
       JOIN products p ON p.id = wi.product_id
       JOIN categories c ON c.id = p.category_id
       JOIN seller_profiles sp ON sp.user_id = p.seller_id
       JOIN users u ON u.id = p.seller_id
       WHERE wi.buyer_id = ?
         AND p.published = 1
         AND p.moderated_reason IS NULL
         AND c.active = 1
         AND sp.application_status = 'Approved'
         AND u.account_status = 'Active'
       ORDER BY wi.created_at DESC`
    )
    .all(buyerId) as Record<string, any>[];

  const baseFormatted = rows.map((row) => ({
    id: row.id,
    sellerId: row.seller_id,
    categoryId: row.category_id,
    categoryName: row.category_name,
    categorySlug: row.category_slug,
    title: row.title,
    description: row.description,
    price: Number(row.price),
    stock: Number(row.stock),
    sizes: JSON.parse(row.sizes_json || '[]'),
    colors: JSON.parse(row.colors_json || '[]'),
    variations: JSON.parse(row.variations_json || '[]'),
    quantityTiers: parseQuantityTiersJson(row.quantity_tiers_json),
    images: JSON.parse(row.images_json || '[]'),
    published: Boolean(row.published),
    moderatedReason: row.moderated_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ratingAvg: row.rating_avg !== null && row.rating_avg !== undefined ? Number(Number(row.rating_avg).toFixed(1)) : null,
    reviewCount: Number(row.review_count || 0),
    seller: {
      id: row.seller_profile_id,
      userId: row.seller_id,
      businessName: row.business_name,
      description: row.seller_description || '',
      storefrontImage: row.storefront_image || null,
      verifiedBadge: Boolean(row.verified_badge),
      locationCity: row.location_city || '',
      deliveryPickupNotes: row.delivery_pickup_notes || '',
      phone: row.seller_phone || '',
    },
    wishlistId: Number(row.wishlistId),
    savedPrice: Number(row.savedPrice),
    savedAt: String(row.savedAt),
  }));

  const withPromos = attachActivePromosToProducts(baseFormatted, buyerId).map((item) => {
    const priceDropAmount = Number(Math.max(0, item.savedPrice - item.price).toFixed(2));
    return {
      ...item,
      priceDropAmount,
      hasPriceDrop: priceDropAmount >= 0.01,
    };
  });

  return res.json({
    items: withPromos,
    productIds: withPromos.map((i) => i.id),
  });
});

buyerRouter.post('/buyer/wishlist', requireAuth, requireRole('buyer'), (req: Request, res: Response) => {
  const buyerId = req.authUser!.id;
  const productId = parsePositiveIntId(req.body?.productId);
  if (!productId) {
    return res.status(400).json({ error: 'Valid product ID is required.' });
  }
  const product = db
    .prepare(
      `SELECT p.id, p.title, p.price
       FROM products p
       JOIN seller_profiles sp ON sp.user_id = p.seller_id
       JOIN users u ON u.id = p.seller_id
       WHERE p.id = ? AND p.published = 1 AND p.moderated_reason IS NULL
         AND sp.application_status = 'Approved' AND u.account_status = 'Active'`
    )
    .get(productId) as { id: number; title: string; price: number } | undefined;

  if (!product) {
    return res.status(404).json({ error: 'Product is not available to save.' });
  }

  db.prepare(
    `INSERT INTO wishlist_items (buyer_id, product_id, saved_price)
     VALUES (?, ?, ?)
     ON CONFLICT(buyer_id, product_id) DO NOTHING`
  ).run(buyerId, productId, Number(product.price));

  return res.status(201).json({
    saved: true,
    productId,
    message: `"${product.title}" saved to your Wishlist for price-drop & promo alerts.`,
  });
});

buyerRouter.post('/buyer/wishlist/:productId/toggle', requireAuth, requireRole('buyer'), (req: Request, res: Response) => {
  const buyerId = req.authUser!.id;
  const productId = parsePositiveIntId(req.params.productId);
  if (!productId) {
    return res.status(400).json({ error: 'Valid product ID is required.' });
  }

  const existing = db
    .prepare(`SELECT id FROM wishlist_items WHERE buyer_id = ? AND product_id = ?`)
    .get(buyerId, productId) as { id: number } | undefined;

  if (existing) {
    db.prepare(`DELETE FROM wishlist_items WHERE id = ?`).run(existing.id);
    return res.json({ saved: false, productId, message: 'Removed from your Saved Wishlist.' });
  }

  const product = db
    .prepare(
      `SELECT p.id, p.title, p.price
       FROM products p
       JOIN seller_profiles sp ON sp.user_id = p.seller_id
       JOIN users u ON u.id = p.seller_id
       WHERE p.id = ? AND p.published = 1 AND p.moderated_reason IS NULL
         AND sp.application_status = 'Approved' AND u.account_status = 'Active'`
    )
    .get(productId) as { id: number; title: string; price: number } | undefined;

  if (!product) {
    return res.status(404).json({ error: 'Product is not available to save.' });
  }

  db.prepare(
    `INSERT INTO wishlist_items (buyer_id, product_id, saved_price) VALUES (?, ?, ?)`
  ).run(buyerId, productId, Number(product.price));

  return res.status(201).json({
    saved: true,
    productId,
    message: `"${product.title}" saved! We will alert you on price drops and promos.`,
  });
});

buyerRouter.delete('/buyer/wishlist/:productId', requireAuth, requireRole('buyer'), (req: Request, res: Response) => {
  const buyerId = req.authUser!.id;
  const productId = parsePositiveIntId(req.params.productId);
  if (!productId) {
    return res.status(400).json({ error: 'Valid product ID is required.' });
  }
  db.prepare(`DELETE FROM wishlist_items WHERE buyer_id = ? AND product_id = ?`).run(buyerId, productId);
  return res.json({ saved: false, productId, message: 'Removed from your Saved Wishlist.' });
});
