import { Router } from 'express';
import type { Request, Response } from 'express';
import crypto from 'node:crypto';
import { db, createNotification } from '../db.ts';
import { escapeHtml, generateOrderReference, parsePositiveIntId, sanitizeText } from '../security.ts';
import { sendTransactionalEmail } from '../email.ts';
import { getAppBaseUrl, requireAuth, requireRole } from '../middleware.ts';
import {
  evaluateCartPromotions,
  normalizePromoCodesInput,
  type EvaluatedCartItem,
} from '../promoEngine.ts';

export const buyerRouter = Router();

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
      `SELECT ote.id, ote.stage, ote.location, ote.note, u.role AS actorRole, ote.created_at AS createdAt
       FROM order_tracking_events ote
       JOIN users u ON u.id = ote.actor_user_id
       WHERE ote.order_id = ?
       ORDER BY ote.created_at DESC, ote.id DESC`
    )
    .all(orderRow.id);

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
    orderStatus: orderRow.order_status,
    trackingStage: orderRow.tracking_stage || 'Order Placed',
    trackingLocation: orderRow.tracking_location || '',
    trackingNote: orderRow.tracking_note || '',
    estimatedDelivery: orderRow.estimated_delivery || '',
    courierContact: orderRow.courier_contact || '',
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
          transactionReference: paymentRow.transaction_reference,
          reportedPaidAt: paymentRow.reported_paid_at,
          buyerNotes: paymentRow.buyer_notes,
          status: paymentRow.status,
          verifiedByName: paymentRow.verified_by_name,
          verifiedAt: paymentRow.verified_at,
          sellerNotes: paymentRow.seller_notes,
          history,
        }
      : null,
  };
}

buyerRouter.post('/orders/checkout', requireAuth, requireRole('buyer'), async (req: Request, res: Response) => {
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
      const qty = Math.floor(Number(item?.quantity));
      if (!Number.isInteger(qty) || qty <= 0 || qty > 999) {
        return res.status(400).json({ error: 'Each cart item quantity must be between 1 and 999.' });
      }
    }
    if (!buyerPhone) {
      return res.status(400).json({ error: 'A contact telephone number is required for checkout.' });
    }
    if (fulfillmentMethod === 'Delivery' && !deliveryAddress) {
      return res.status(400).json({ error: 'Please enter a delivery address.' });
    }

    const checkoutBatchRef = `BATCH-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    const createdOrdersInfo: Array<{
      orderId: number;
      orderReference: string;
      sellerId: number;
      sellerEmail: string;
      sellerBusinessName: string;
      totalAmount: number;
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

        const orderRes = db
          .prepare(
            `INSERT INTO orders (
              order_reference, checkout_batch_ref, buyer_id, buyer_name, buyer_email, buyer_phone,
              seller_id, fulfillment_method, delivery_address, delivery_notes,
              promo_code_used, discount_percent, subtotal_amount, discount_amount, total_amount,
              order_status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending Seller Confirmation')`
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
            totalAmount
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
              order_id, order_reference, buyer_id, seller_id, amount_due, status
            ) VALUES (?, ?, ?, ?, ?, 'Not Reported')`
          )
          .run(orderId, orderReference, buyer.id, sellerId, totalAmount);

        db.prepare(
          `INSERT INTO payment_history (payment_id, action, status, actor_user_id, notes)
           VALUES (?, 'Order Created', 'Not Reported', ?, 'Awaiting direct manual payment from buyer.')`
        ).run(Number(paymentRes.lastInsertRowid), buyer.id);

        db.prepare(
          `INSERT INTO order_tracking_events (order_id, stage, location, note, actor_user_id)
           VALUES (?, 'Order Placed', ?, ?, ?)`
        ).run(
          orderId,
          fulfillmentMethod === 'Pickup' ? 'Seller Storefront' : 'Awaiting Seller Confirmation',
          `Order ${orderReference} placed. Use code ${orderReference} as your Mobile Money payment reference and track progress anytime.`,
          buyer.id
        );

        createNotification({
          userId: sellerId,
          title: `New Order ${orderReference}`,
          message: `${buyer.fullName} placed a new order totaling GHS ${totalAmount.toFixed(2)}.`,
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
          items: sellerItems,
        });
      }
    });

    tx();

    // Dispatch genuine Brevo emails outside SQLite transaction
    const baseUrl = getAppBaseUrl(req);
    const emailResults: Array<{ target: string; delivered: boolean; status: string }> = [];

    for (const ord of createdOrdersInfo) {
      const itemsRowsHtml = ord.items
        .map(
          (i) =>
            `<li><strong>${escapeHtml(i.title)}</strong>${i.selectedVariation ? ` (${escapeHtml(i.selectedVariation)})` : ''} × ${i.quantity} — GHS ${i.finalLineTotal.toFixed(2)}${i.discountAmount > 0 ? ` <em>(${i.discountPercent}% off via ${escapeHtml(i.appliedPromoCode || '')})</em>` : ''}</li>`
        )
        .join('');

      // Email to Seller
      const sellerMail = await sendTransactionalEmail({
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
             <strong>Amount Payable:</strong> GHS ${ord.totalAmount.toFixed(2)}</p>
          <ul>${itemsRowsHtml}</ul>
          <p>Please open your Seller Dashboard to confirm receipt of this order and monitor manual payment reporting.</p>
        `,
        ctaLabel: 'Review Order in Seller Dashboard',
        ctaUrl: `${baseUrl}/seller-dashboard?tab=orders`,
      });
      emailResults.push({ target: `seller:${ord.orderReference}`, delivered: sellerMail.delivered, status: sellerMail.status });

      // Email to Buyer
      const buyerMail = await sendTransactionalEmail({
        toEmail: buyer.email,
        toName: buyer.fullName,
        subject: `AIDOOMART Order Confirmation — ${ord.orderReference}`,
        eventType: 'buyer_order_confirmation',
        dedupKey: `buyer_order_${ord.orderReference}`,
        headline: `Order Confirmed: ${ord.orderReference}`,
        bodyHtml: `
          <p>Hello ${escapeHtml(buyer.fullName)},</p>
          <p>Thank you for ordering from <strong>${escapeHtml(ord.sellerBusinessName)}</strong> on AIDOOMART.</p>
          <p><strong>Unique Order Reference:</strong> ${escapeHtml(ord.orderReference)}<br/>
             <strong>Total Payable:</strong> GHS ${ord.totalAmount.toFixed(2)}</p>
          <ul>${itemsRowsHtml}</ul>
          <p>Please open your order page to view the seller's direct payment instructions and include <strong>${escapeHtml(ord.orderReference)}</strong> in your payment narration. Once paid, click <em>"I Have Made Payment"</em>.</p>
        `,
        ctaLabel: 'View Payment Instructions & Order',
        ctaUrl: `${baseUrl}/buyer-dashboard/orders/${ord.orderId}`,
      });
      emailResults.push({ target: `buyer:${ord.orderReference}`, delivered: buyerMail.delivered, status: buyerMail.status });
    }

    return res.status(201).json({
      message:
        createdOrdersInfo.length > 1
          ? `Checkout complete. Created ${createdOrdersInfo.length} seller-specific orders so you can pay each seller directly.`
          : 'Order created successfully. Follow the seller payment instructions below.',
      checkoutBatchRef,
      orders: createdOrdersInfo.map((o) => ({
        orderId: o.orderId,
        orderReference: o.orderReference,
        sellerBusinessName: o.sellerBusinessName,
        totalAmount: o.totalAmount,
      })),
      emailResults,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to place order.';
    return res.status(400).json({ error: msg });
  }
});

buyerRouter.get('/buyer/orders', requireAuth, requireRole('buyer'), (req: Request, res: Response) => {
  const rows = db
    .prepare(
      `SELECT o.*, sp.business_name AS seller_business_name, sp.verified_badge AS seller_verified_badge,
              sp.phone AS seller_phone,
              sp.momo_enabled, sp.momo_provider, sp.momo_account_name, sp.momo_number, sp.momo_instructions,
              sp.bank_enabled, sp.bank_name, sp.bank_account_name, sp.bank_account_number, sp.bank_branch, sp.bank_instructions
       FROM orders o
       JOIN seller_profiles sp ON sp.user_id = o.seller_id
       WHERE o.buyer_id = ?
       ORDER BY o.created_at DESC`
    )
    .all(req.authUser!.id) as Record<string, any>[];

  return res.json({ orders: rows.map(formatOrderDetail) });
});

buyerRouter.get('/buyer/orders/:id', requireAuth, requireRole('buyer'), (req: Request, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    return res.status(400).json({ error: 'Invalid order ID.' });
  }
  const row = db
    .prepare(
      `SELECT o.*, sp.business_name AS seller_business_name, sp.verified_badge AS seller_verified_badge,
              sp.phone AS seller_phone,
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

buyerRouter.post('/buyer/orders/:id/report-payment', requireAuth, requireRole('buyer'), (req: Request, res: Response) => {
  const orderId = parsePositiveIntId(req.params.id);
  if (!orderId) {
    return res.status(400).json({ error: 'Invalid order ID.' });
  }
  const buyer = req.authUser!;

  const order = db
    .prepare(
      `SELECT o.*, sp.momo_enabled, sp.bank_enabled, sp.business_name
       FROM orders o
       JOIN seller_profiles sp ON sp.user_id = o.seller_id
       WHERE o.id = ? AND o.buyer_id = ?`
    )
    .get(orderId, buyer.id) as Record<string, any> | undefined;

  if (!order) {
    return res.status(404).json({ error: 'Order not found.' });
  }
  if (order.order_status === 'Cancelled') {
    return res.status(400).json({ error: 'Cannot report payment on a cancelled order.' });
  }

  const paymentMethod = sanitizeText(req.body?.paymentMethod, 80);
  const amountReported = Number(req.body?.amountReported);
  const transactionReference = sanitizeText(req.body?.transactionReference, 120);
  const reportedPaidAt = sanitizeText(req.body?.reportedPaidAt, 80) || new Date().toISOString();
  const buyerNotes = sanitizeText(req.body?.buyerNotes, 500);

  if (!paymentMethod) {
    return res.status(400).json({ error: 'Please select the payment method you used.' });
  }
  if (paymentMethod.toLowerCase().includes('mobile') && !order.momo_enabled) {
    return res.status(400).json({ error: 'This seller has not enabled Mobile Money payments.' });
  }
  if (paymentMethod.toLowerCase().includes('bank') && !order.bank_enabled) {
    return res.status(400).json({ error: 'This seller has not enabled Bank Transfer payments.' });
  }
  if (!Number.isFinite(amountReported) || amountReported <= 0 || amountReported > 10_000_000) {
    return res.status(400).json({ error: 'Please enter the exact valid amount you paid.' });
  }

  const payment = db.prepare(`SELECT id, status FROM payments WHERE order_id = ?`).get(orderId) as
    | { id: number; status: string }
    | undefined;

  if (!payment) {
    return res.status(404).json({ error: 'Payment record not found.' });
  }
  if (payment.status === 'Payment Confirmed') {
    return res.status(400).json({ error: 'Payment has already been confirmed by the seller.' });
  }

  const newStatus = 'Payment Reported — Awaiting Seller Verification';
  db.transaction(() => {
    db.prepare(
      `UPDATE payments
       SET payment_method = ?, amount_reported = ?, transaction_reference = ?,
           reported_paid_at = ?, buyer_notes = ?, status = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(paymentMethod, amountReported, transactionReference, reportedPaidAt, buyerNotes, newStatus, payment.id);

    db.prepare(
      `INSERT INTO payment_history (payment_id, action, status, actor_user_id, notes)
       VALUES (?, 'Buyer Reported Payment', ?, ?, ?)`
    ).run(
      payment.id,
      newStatus,
      buyer.id,
      `Reported GHS ${amountReported.toFixed(2)} via ${paymentMethod}${transactionReference ? ` (Ref: ${transactionReference})` : ''}.`
    );

    createNotification({
      userId: order.seller_id,
      title: `Payment Reported for ${order.order_reference}`,
      message: `${buyer.fullName} reported payment of GHS ${amountReported.toFixed(2)}. Check your receiving account before confirming.`,
      link: `/seller-dashboard?tab=payments`,
      type: 'payment_reported',
    });
  })();

  return res.json({
    message: 'Payment report saved. Status set to Payment Reported — Awaiting Seller Verification.',
    status: newStatus,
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

  const payment = db.prepare(`SELECT id, status, buyer_notes FROM payments WHERE order_id = ?`).get(orderId) as
    | { id: number; status: string; buyer_notes: string | null }
    | undefined;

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
       SET order_status = 'Cancelled', tracking_stage = 'Cancelled', tracking_note = ?, updated_at = datetime('now')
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
        `UPDATE payments SET status = ?, buyer_notes = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(nextPaymentStatus, updatedNotes, payment.id);

      db.prepare(
        `INSERT INTO payment_history (payment_id, action, status, actor_user_id, notes)
         VALUES (?, 'Buyer Cancelled Order', ?, ?, ?)`
      ).run(
        payment.id,
        nextPaymentStatus,
        buyer.id,
        hasPaidOrReported
          ? `Buyer cancelled order after payment (${reason || 'No reason specified'}). Refund marked pending.`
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
  const reason = sanitizeText(req.body?.reason, 350);
  const refundDetails = sanitizeText(req.body?.refundDetails, 200);

  if (!reason || reason.length < 5) {
    return res.status(400).json({ error: 'Please explain why you are requesting a refund (at least 5 characters).' });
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

  const payment = db.prepare(`SELECT id, status, buyer_notes FROM payments WHERE order_id = ?`).get(orderId) as
    | { id: number; status: string; buyer_notes: string | null }
    | undefined;

  if (!payment) {
    return res.status(404).json({ error: 'Payment record not found.' });
  }
  if (payment.status === 'Not Reported' || payment.status === 'Payment Cancelled') {
    return res.status(400).json({
      error: 'No payment has been reported on this order. You can simply cancel the order instead.',
    });
  }
  if (payment.status === 'Refunded') {
    return res.status(400).json({ error: 'This order has already been marked Refunded.' });
  }
  if (payment.status === 'Refund Pending') {
    return res.status(400).json({ error: 'A refund request is already pending for this order.' });
  }

  const noteSummary = `Refund Request: ${reason}${refundDetails ? ` | Return To: ${refundDetails}` : ''}`;
  const combinedBuyerNotes = [payment.buyer_notes, noteSummary].filter(Boolean).join(' | ').slice(0, 500);

  db.transaction(() => {
    db.prepare(
      `UPDATE payments SET status = 'Refund Pending', buyer_notes = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(combinedBuyerNotes, payment.id);

    db.prepare(
      `INSERT INTO payment_history (payment_id, action, status, actor_user_id, notes)
       VALUES (?, 'Buyer Requested Refund', 'Refund Pending', ?, ?)`
    ).run(payment.id, buyer.id, noteSummary.slice(0, 500));

    createNotification({
      userId: order.seller_id,
      title: `Refund Requested: ${order.order_reference}`,
      message: `${buyer.fullName} requested a refund for order ${order.order_reference}: ${reason}`,
      link: `/seller-dashboard?tab=payments`,
      type: 'refund_requested',
    });
  })();

  const baseUrl = getAppBaseUrl(req);
  await sendTransactionalEmail({
    toEmail: order.seller_email,
    toName: order.business_name,
    subject: `Refund Requested for Order ${order.order_reference}`,
    eventType: 'seller_refund_requested',
    headline: `Refund Request: ${order.order_reference}`,
    bodyHtml: `
      <p>Buyer <strong>${escapeHtml(buyer.fullName)}</strong> (${escapeHtml(buyer.phone || buyer.email)}) requested a refund for order <strong>${escapeHtml(order.order_reference)}</strong>.</p>
      <p><strong>Reason:</strong> ${escapeHtml(reason)}</p>
      ${refundDetails ? `<p><strong>Buyer Return Account / MoMo Details:</strong> ${escapeHtml(refundDetails)}</p>` : ''}
      <p>Please open your Seller Dashboard → Payments to verify and mark the refund once sent.</p>
    `,
    ctaLabel: 'Open Payments in Seller Dashboard',
    ctaUrl: `${baseUrl}/seller-dashboard?tab=payments`,
  });

  return res.json({
    message: 'Refund request submitted. Payment status is now Refund Pending and the seller has been notified.',
    status: 'Refund Pending',
  });
});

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
      link: '/admin?tab=complaints',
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
