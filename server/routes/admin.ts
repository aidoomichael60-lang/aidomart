import { Router } from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  db,
  createNotification,
  getDbIndexCount,
  recordActivityLog,
  recordAdminOversightLog,
  SINGLE_ADMIN_EMAIL,
} from '../db.ts';
import { getCacheStats, invalidateMarketplaceCache } from '../cache.ts';
import { getJobQueueStats } from '../jobs.ts';
import {
  createRateLimiter,
  escapeHtml,
  hashPassword,
  isSafeUploadFilename,
  parsePositiveIntId,
  sanitizeText,
  validatePasswordStrength,
  verifyPassword,
} from '../security.ts';
import { sendTransactionalEmail } from '../email.ts';
import { DEFAULT_POLICIES } from '../cmsDefaults.ts';
import {
  ALLOWED_DOC_MIME,
  getAppBaseUrl,
  getPlatformSetting,
  PRIVATE_UPLOAD_DIR,
  requireAuth,
  requireMainAdmin,
  requireRole,
} from '../middleware.ts';
import { createRefund, isPaystackConfigured, PLATFORM_FEE_PERCENT } from '../paystack.ts';
import {
  computeCatalogModerationFlags,
  getModerationSettings,
  parseKeywordsList,
  scanAndCleanDuplicates,
  setPlatformSettingValue,
} from '../productModeration.ts';
import { computePlatformCampaignStatus } from '../promoEngine.ts';

export const adminRouter = Router();

function getClientIp(req: Request): string {
  return String(req.headers['x-forwarded-for'] || req.ip || '')
    .split(',')[0]
    .trim()
    .slice(0, 80);
}

function logAdminAction(
  req: Request,
  params: {
    category:
      | 'login'
      | 'sellers'
      | 'documents'
      | 'users'
      | 'products'
      | 'categories'
      | 'promotions'
      | 'refunds'
      | 'complaints'
      | 'content'
      | 'settings'
      | 'admins';
    actionType: string;
    targetType?: string | null;
    targetId?: string | number | null;
    summary: string;
    details?: string | null;
  }
) {
  const actor = req.authUser;
  if (!actor) return;
  recordAdminOversightLog({
    actorUserId: actor.id,
    actorName: actor.fullName,
    actorEmail: actor.email,
    actorIsMainAdmin: Boolean(actor.isMainAdmin),
    category: params.category,
    actionType: params.actionType,
    targetType: params.targetType ?? null,
    targetId: params.targetId ?? null,
    summary: params.summary,
    details: params.details ?? null,
    ipAddress: getClientIp(req),
  });
}

function buildPlatformCampaignsData() {
  const rows = db
    .prepare(
      `SELECT pc.*, u.full_name AS created_by_name, u.email AS created_by_email
       FROM platform_campaigns pc
       LEFT JOIN users u ON u.id = pc.created_by_user_id
       ORDER BY pc.is_active DESC, pc.discount_percent DESC, pc.id DESC`
    )
    .all() as Array<Record<string, any>>;

  return rows.map((r) => ({
    id: Number(r.id),
    title: String(r.title || ''),
    campaignType: String(r.campaign_type || 'Newcomer Welcome'),
    discountPercent: Number(r.discount_percent || 0),
    audience: r.audience === 'all_buyers' ? 'all_buyers' : 'new_buyers',
    newAccountDays: Number(r.new_account_days ?? 30),
    maxOrdersPerBuyer: Number(r.max_orders_per_buyer ?? 1),
    minOrderAmount: Number(r.min_order_amount || 0),
    maxDiscountAmount: Number(r.max_discount_amount || 0),
    startsAt: r.starts_at || null,
    expiresAt: r.expires_at || null,
    isActive: Boolean(r.is_active),
    effectiveStatus: computePlatformCampaignStatus({
      starts_at: r.starts_at,
      expires_at: r.expires_at,
      is_active: Number(r.is_active),
    }),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

const adminSensitiveLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxAttempts: 12,
  prefix: 'admin_sensitive',
});

adminRouter.use(requireAuth, requireRole('admin'));

// Keep cached public marketplace endpoints fresh whenever an administrator modifies data
adminRouter.use((req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 400) {
        invalidateMarketplaceCache();
      }
    });
  }
  next();
});

adminRouter.get('/scale-status', requireMainAdmin, (_req: Request, res: Response) => {
  const isServerless = Boolean(process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME);
  return res.json({
    cache: getCacheStats(),
    queue: getJobQueueStats(),
    database: {
      engine: 'sqlite',
      storage: isServerless ? 'netlify-blobs (optimistic ETag sync)' : 'local-disk',
      indexCount: getDbIndexCount(),
      postgresReadyEnv: Boolean((process.env.DATABASE_URL || '').trim()),
    },
    scaling: {
      horizontalAppReady: true,
      sharedRedisConfigured: getCacheStats().backend === 'redis+memory',
      loadTestCommand: 'npm run loadtest',
    },
  });
});

function buildOverviewData(viewer?: { id: number; isMainAdmin: boolean }) {
  const isMain = Boolean(viewer?.isMainAdmin);
  const counts = db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM users WHERE role = 'buyer' AND email NOT LIKE 'deleted-%@deleted.local') AS totalBuyers,
        (SELECT COUNT(*) FROM users WHERE role = 'seller' AND email NOT LIKE 'deleted-%@deleted.local') AS totalSellers,
        (SELECT COUNT(*) FROM users WHERE role IN ('buyer', 'seller') AND email NOT LIKE 'deleted-%@deleted.local') AS totalActiveUsers,
        (SELECT COUNT(*) FROM users WHERE email LIKE 'deleted-%@deleted.local') AS deletedAccounts,
        (SELECT COUNT(*) FROM seller_profiles WHERE application_status IN ('Pending Review', 'Additional Information Required', 'Draft')) AS pendingSellers,
        (SELECT COUNT(*) FROM seller_profiles WHERE application_status = 'Draft') AS draftSellers,
        (SELECT COUNT(*) FROM seller_profiles WHERE application_status = 'Approved') AS approvedSellers,
        (SELECT COUNT(*) FROM seller_profiles WHERE verified_badge = 1) AS verifiedSellers,
        (SELECT COUNT(*) FROM seller_profiles WHERE agreement_accepted = 1) AS agreementAcceptedSellers,
        (SELECT COUNT(*) FROM seller_profiles WHERE paystack_subaccount_code != '' AND paystack_verified = 1) AS paystackLinkedSellers,
        (SELECT COUNT(*) FROM products WHERE published = 1 AND moderated_reason IS NULL) AS publishedProducts,
        (SELECT COUNT(*) FROM orders) AS totalOrders,
        (SELECT COALESCE(SUM(total_amount), 0) FROM orders WHERE order_status != 'Cancelled') AS totalOrderVolume,
        (SELECT COALESCE(SUM(amount_confirmed), 0) FROM payments WHERE status = 'Payment Confirmed') AS confirmedPaymentVolume,
        (SELECT COALESCE(SUM(CASE WHEN platform_fee_amount > 0 THEN platform_fee_amount ELSE COALESCE(amount_confirmed, 0) * 0.10 END), 0) FROM payments WHERE status = 'Payment Confirmed') AS platformCommissionTotal,
        (SELECT COALESCE(SUM(amount_confirmed), 0) FROM payments WHERE status = 'Payment Confirmed' AND payment_gateway = 'paystack') AS paystackConfirmedVolume,
        (SELECT COUNT(*) FROM refund_requests WHERE stage IN ('Requested', 'Under Seller Review', 'Disputed', 'Under Admin Review', 'Processing Paystack Refund', 'Seller Approved', 'Admin Approved')) AS pendingRefundRequests,
        (SELECT COUNT(*) FROM refund_requests WHERE stage IN ('Disputed', 'Under Admin Review')) AS disputedRefundRequests,
        (SELECT COUNT(*) FROM complaints WHERE status IN ('Open', 'Under Review')) AS openComplaints`
    )
    .get() as Record<string, number>;

  const emailLogs = db
    .prepare(
      `SELECT id, recipient_email AS recipientEmail, subject, event_type AS eventType,
              status, brevo_message_id AS brevoMessageId, error_message AS errorMessage,
              attempts, created_at AS createdAt
       FROM email_logs
       ORDER BY id DESC
       LIMIT 30`
    )
    .all();

  const activityLogs = isMain
    ? db
        .prepare(
          `SELECT id, actor_user_id AS actorUserId, actor_email AS actorEmail, actor_role AS actorRole,
                  event_type AS eventType, summary, details, created_at AS createdAt
           FROM activity_logs
           ORDER BY id DESC
           LIMIT 50`
        )
        .all()
    : db
        .prepare(
          `SELECT id, actor_user_id AS actorUserId, actor_email AS actorEmail, actor_role AS actorRole,
                  event_type AS eventType, summary, details, created_at AS createdAt
           FROM activity_logs
           WHERE (actor_role != 'admin' OR actor_user_id = ?)
             AND event_type NOT IN ('admin_created', 'admin_password_reset', 'admin_access_revoked', 'main_admin_password_updated')
           ORDER BY id DESC
           LIMIT 50`
        )
        .all(viewer?.id ?? -1);

  const brevoConfigured = Boolean(process.env.BREVO_API_KEY?.trim());
  const promoCreatorPolicy = getPlatformSetting('promo_creator_policy', 'seller');
  const requireLoginEmailOtp = getPlatformSetting('require_login_email_otp', 'true') === 'true';
  const storedGaId = getPlatformSetting('ga_measurement_id', '').trim().toUpperCase();
  const envGaId = (process.env.VITE_GA_MEASUREMENT_ID || process.env.GA_MEASUREMENT_ID || '')
    .trim()
    .toUpperCase();

  const modSettings = getModerationSettings();

  const deletionByReason = db
    .prepare(
      `SELECT reason, COUNT(*) AS count
       FROM account_deletion_feedback
       GROUP BY reason
       ORDER BY count DESC, reason ASC`
    )
    .all() as Array<{ reason: string; count: number }>;

  const deletionRecent = db
    .prepare(
      `SELECT id, user_role AS userRole, reason, details, created_at AS createdAt
       FROM account_deletion_feedback
       ORDER BY id DESC
       LIMIT 25`
    )
    .all();

  const totalFeedback = deletionByReason.reduce((sum, row) => sum + Number(row.count || 0), 0);

  return {
    counts,
    deletionSummary: {
      totalFeedback,
      byReason: deletionByReason,
      recent: deletionRecent,
    },
    emailLogs,
    activityLogs,
    settings: {
      brevoConfigured,
      paystackConfigured: isPaystackConfigured(),
      platformFeePercent: PLATFORM_FEE_PERCENT,
      promoCreatorPolicy,
      requireLoginEmailOtp,
      gaMeasurementId: storedGaId || envGaId || 'G-SDH8TNSES3',
      gaMeasurementSource: storedGaId ? 'admin' : envGaId ? 'env' : 'default',
      prohibitedKeywordsText: modSettings.prohibitedKeywordsText,
      prohibitedAutoAction: modSettings.prohibitedAutoAction,
      autoRemoveDuplicates: modSettings.autoRemoveDuplicates,
    },
  };
}

function buildSellersData() {
  // Ensure any seller user missing a profile row still appears for admin verification
  const orphanSellers = db
    .prepare(
      `SELECT u.id, u.full_name, u.email, u.phone
       FROM users u
       LEFT JOIN seller_profiles sp ON sp.user_id = u.id
       WHERE u.role = 'seller' AND sp.id IS NULL`
    )
    .all() as Array<{ id: number; full_name: string; email: string; phone: string | null }>;

  if (orphanSellers.length > 0) {
    const insertMissingProfile = db.prepare(
      `INSERT OR IGNORE INTO seller_profiles (
        user_id, legal_name, business_name, email, phone, description,
        categories_json, physical_address, location_city, delivery_pickup_notes,
        application_status, verified_badge
      ) VALUES (?, ?, ?, ?, ?, '', '[]', '', '', '', 'Pending Review', 0)`
    );
    for (const u of orphanSellers) {
      const fallbackBiz = `${(u.full_name || 'Seller').split(/\s+/)[0]}'s Store`;
      insertMissingProfile.run(u.id, u.full_name, fallbackBiz, u.email, u.phone || '');
    }
  }

  const rows = db
    .prepare(
      `SELECT sp.*, u.email_verified, u.account_status, u2.full_name AS reviewed_by_name
       FROM seller_profiles sp
       JOIN users u ON u.id = sp.user_id
       LEFT JOIN users u2 ON u2.id = sp.reviewed_by_id
       ORDER BY
         CASE sp.application_status
           WHEN 'Pending Review' THEN 1
           WHEN 'Additional Information Required' THEN 2
           WHEN 'Draft' THEN 3
           WHEN 'Approved' THEN 4
           ELSE 5
         END,
         sp.updated_at DESC
         LIMIT 200`
    )
    .all() as Record<string, any>[];

  const sellerProfileIds = rows.map((r) => Number(r.id)).filter((id) => Number.isFinite(id) && id > 0);
  const docsByProfileId = new Map<number, Record<string, any>[]>();
  const logsByProfileId = new Map<number, Record<string, any>[]>();

  if (sellerProfileIds.length > 0) {
    const placeholders = sellerProfileIds.map(() => '?').join(',');
    const allDocs = db
      .prepare(
        `SELECT seller_profile_id AS sellerProfileId, id, original_name AS originalName,
                mime_type AS mimeType, size_bytes AS sizeBytes,
                doc_type AS docType, uploaded_at AS uploadedAt
         FROM seller_documents
         WHERE seller_profile_id IN (${placeholders})
         ORDER BY uploaded_at DESC`
      )
      .all(...sellerProfileIds) as Record<string, any>[];
    for (const d of allDocs) {
      const key = Number(d.sellerProfileId);
      const bucket = docsByProfileId.get(key) || [];
      bucket.push(d);
      docsByProfileId.set(key, bucket);
    }

    const allLogs = db
      .prepare(
        `SELECT sal.seller_profile_id AS sellerProfileId, sal.id, sal.action,
                sal.previous_status AS previousStatus, sal.new_status AS newStatus,
                sal.verified_badge_state AS verifiedBadgeState,
                sal.physical_inspection_conducted AS physicalInspectionConducted,
                sal.notes, sal.created_at AS createdAt, COALESCE(u.full_name, 'System') AS actorName
         FROM seller_audit_logs sal
         LEFT JOIN users u ON u.id = sal.actor_user_id
         WHERE sal.seller_profile_id IN (${placeholders})
         ORDER BY sal.created_at DESC, sal.id DESC`
      )
      .all(...sellerProfileIds) as Record<string, any>[];
    for (const l of allLogs) {
      const key = Number(l.sellerProfileId);
      const bucket = logsByProfileId.get(key) || [];
      bucket.push(l);
      logsByProfileId.set(key, bucket);
    }
  }

  return rows.map((row) => {
    const documents = docsByProfileId.get(Number(row.id)) || [];
    const auditLogs = logsByProfileId.get(Number(row.id)) || [];

    return {
      id: row.id,
      userId: row.user_id,
      legalName: row.legal_name,
      businessName: row.business_name,
      email: row.email,
      emailVerified: Boolean(row.email_verified),
      accountStatus: row.account_status,
      phone: row.phone,
      description: row.description,
      categories: JSON.parse(row.categories_json || '[]'),
      physicalAddress: row.physical_address,
      locationCity: row.location_city,
      ghanaPostGps: row.ghana_post_gps || '',
      ghanaCardNumber: row.ghana_card_number || '',
      deliveryPickupNotes: row.delivery_pickup_notes,
      storefrontImage: row.storefront_image,
      businessPhotos: JSON.parse(row.business_photos_json || '[]'),
      applicationStatus: row.application_status,
      verifiedBadge: Boolean(row.verified_badge),
      adminFeedback: row.admin_feedback,
      physicalInspectionConducted: Boolean(row.physical_inspection_conducted),
      physicalInspectionDate: row.physical_inspection_date,
      physicalInspectionNotes: row.physical_inspection_notes,
      reviewedByName: row.reviewed_by_name,
      reviewedAt: row.reviewed_at,
      agreementAccepted: Boolean(row.agreement_accepted),
      agreementVersion: row.agreement_version || '',
      agreementAcceptedAt: row.agreement_accepted_at || null,
      paystackSubaccountCode: row.paystack_subaccount_code || '',
      paystackAccountName: row.paystack_account_name || '',
      paystackSettlementType: row.paystack_settlement_type || '',
      paystackVerified: Boolean(row.paystack_verified),
      paystackLastSyncedAt: row.paystack_last_synced_at || null,
      paystackError: row.paystack_error || null,
      documents,
      auditLogs,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  });
}

function buildRefundsData() {
  const rows = db
    .prepare(
      `SELECT rr.*, u_b.full_name AS buyer_name, u_b.email AS buyer_email, u_b.phone AS buyer_phone,
              sp.business_name AS seller_business_name, u_s.email AS seller_email,
              p.payment_gateway, p.paystack_reference, p.status AS payment_status
       FROM refund_requests rr
       JOIN users u_b ON u_b.id = rr.buyer_id
       JOIN users u_s ON u_s.id = rr.seller_id
       JOIN seller_profiles sp ON sp.user_id = rr.seller_id
       JOIN payments p ON p.id = rr.payment_id
       ORDER BY
         CASE rr.stage
           WHEN 'Disputed' THEN 1
           WHEN 'Under Admin Review' THEN 2
           WHEN 'Requested' THEN 3
           WHEN 'Under Seller Review' THEN 4
           WHEN 'Seller Approved' THEN 5
           WHEN 'Processing Paystack Refund' THEN 6
           ELSE 7
         END,
         rr.updated_at DESC
         LIMIT 200`
    )
    .all() as Record<string, any>[];

  const refundIds = rows.map((r) => Number(r.id)).filter((id) => Number.isFinite(id) && id > 0);
  const eventsByRefundId = new Map<number, Record<string, any>[]>();

  if (refundIds.length > 0) {
    const placeholders = refundIds.map(() => '?').join(',');
    const allEvents = db
      .prepare(
        `SELECT re.refund_request_id AS refundRequestId, re.id, re.stage, re.actor_role AS actorRole,
                COALESCE(u.full_name, 'System') AS actorName, re.note, re.created_at AS createdAt
         FROM refund_events re
         LEFT JOIN users u ON u.id = re.actor_user_id
         WHERE re.refund_request_id IN (${placeholders})
         ORDER BY re.created_at DESC, re.id DESC`
      )
      .all(...refundIds) as Record<string, any>[];
    for (const ev of allEvents) {
      const key = Number(ev.refundRequestId);
      const bucket = eventsByRefundId.get(key) || [];
      bucket.push(ev);
      eventsByRefundId.set(key, bucket);
    }
  }

  return rows.map((r) => ({
    id: r.id,
    orderId: r.order_id,
    orderReference: r.order_reference,
    buyerName: r.buyer_name,
    buyerEmail: r.buyer_email,
    buyerPhone: r.buyer_phone || '',
    sellerBusinessName: r.seller_business_name,
    sellerEmail: r.seller_email,
    amountRequested: Number(r.amount_requested),
    reasonCategory: r.reason_category,
    reasonDetails: r.reason_details,
    returnAccountDetails: r.return_account_details || '',
    stage: r.stage,
    paymentGateway: r.payment_gateway || 'manual',
    paystackReference: r.paystack_reference || null,
    paymentStatus: r.payment_status,
    sellerResponseNote: r.seller_response_note || '',
    sellerRespondedAt: r.seller_responded_at || null,
    adminDecisionNote: r.admin_decision_note || '',
    adminDecidedAt: r.admin_decided_at || null,
    paystackRefundId: r.paystack_refund_id || null,
    paystackRefundStatus: r.paystack_refund_status || null,
    refundedAt: r.refunded_at || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    events: eventsByRefundId.get(Number(r.id)) || [],
  }));
}

function buildAdminProductsData() {
  const rows = db
    .prepare(
      `SELECT p.id, p.seller_id AS sellerId, p.category_id AS categoryId, p.title, p.description,
              p.price, p.stock, p.published, p.moderated_reason AS moderatedReason,
              COALESCE(p.moderation_status, 'Approved') AS moderationStatus,
              p.prohibited_flags_json AS prohibitedFlagsJson,
              p.duplicate_of_product_id AS duplicateOfProductId,
              p.moderation_updated_at AS moderationUpdatedAt,
              p.images_json AS imagesJson,
              p.created_at AS createdAt, c.name AS categoryName,
              sp.business_name AS sellerBusinessName, u.email AS sellerEmail, u.full_name AS sellerName
       FROM products p
       JOIN categories c ON c.id = p.category_id
       JOIN seller_profiles sp ON sp.user_id = p.seller_id
       JOIN users u ON u.id = p.seller_id
       ORDER BY p.created_at DESC
       LIMIT 300`
    )
    .all() as Array<Record<string, any>>;

  const parsed = rows.map((p) => {
    let images: string[] = [];
    let prohibitedFlags: string[] = [];
    try {
      images = JSON.parse(p.imagesJson || '[]');
    } catch {
      images = [];
    }
    try {
      prohibitedFlags = JSON.parse(p.prohibitedFlagsJson || '[]');
    } catch {
      prohibitedFlags = [];
    }
    return {
      id: Number(p.id),
      sellerId: Number(p.sellerId),
      categoryId: Number(p.categoryId),
      title: p.title,
      description: p.description || '',
      price: Number(p.price),
      stock: Number(p.stock),
      published: Boolean(p.published),
      moderatedReason: p.moderatedReason || null,
      moderationStatus: p.moderationStatus || (p.moderatedReason ? 'Hidden' : 'Approved'),
      prohibitedFlags,
      duplicateOfProductId: p.duplicateOfProductId ? Number(p.duplicateOfProductId) : null,
      moderationUpdatedAt: p.moderationUpdatedAt || null,
      images,
      createdAt: p.createdAt,
      categoryName: p.categoryName,
      sellerBusinessName: p.sellerBusinessName,
      sellerEmail: p.sellerEmail,
      sellerName: p.sellerName,
    };
  });

  const liveFlags = computeCatalogModerationFlags(parsed);
  return parsed.map((p) => ({
    ...p,
    liveProhibitedMatches: liveFlags[p.id]?.liveProhibitedMatches || [],
    liveDuplicateOfId: liveFlags[p.id]?.liveDuplicateOfId || null,
    liveDuplicateOfTitle: liveFlags[p.id]?.liveDuplicateOfTitle || null,
  }));
}

adminRouter.get('/bootstrap', (req: Request, res: Response) => {
  const ref = sanitizeText(req.query.ref, 60);
  const overview = buildOverviewData(
    req.authUser ? { id: req.authUser.id, isMainAdmin: Boolean(req.authUser.isMainAdmin) } : undefined
  );
  const sellers = buildSellersData();

  const users = db
    .prepare(
      `SELECT u.id, u.email, u.full_name AS fullName, u.phone, u.role,
              u.is_main_admin AS isMainAdmin, u.created_by_admin_id AS createdByAdminId,
              u.email_verified AS emailVerified, u.account_status AS accountStatus, u.created_at AS createdAt,
              sp.business_name AS businessName
       FROM users u
       LEFT JOIN seller_profiles sp ON sp.user_id = u.id
       ORDER BY u.created_at DESC
       LIMIT 300`
    )
    .all()
    .map((u: any) => ({
      ...u,
      emailVerified: Boolean(u.emailVerified),
      isMainAdmin:
        u.role === 'admin' &&
        (Boolean(u.isMainAdmin) || String(u.email || '').trim().toLowerCase() === SINGLE_ADMIN_EMAIL),
    }));

  const products = buildAdminProductsData();

  const categories = db.prepare(`SELECT * FROM categories ORDER BY id ASC`).all();

  const promotions = db
    .prepare(
      `SELECT pr.*, sp.business_name AS sellerBusinessName, p.title AS productTitle
       FROM seller_promotions pr
       JOIN seller_profiles sp ON sp.user_id = pr.seller_id
       LEFT JOIN products p ON p.id = pr.product_id
       ORDER BY pr.created_at DESC
       LIMIT 200`
    )
    .all();

  let orderSql = `
    SELECT o.id, o.order_reference AS orderReference, o.buyer_name AS buyerName, o.buyer_email AS buyerEmail,
           o.total_amount AS totalAmount, o.order_status AS orderStatus, o.fulfillment_method AS fulfillmentMethod,
           o.courier_name AS courierName, o.waybill_number AS waybillNumber,
           o.created_at AS createdAt, sp.business_name AS sellerBusinessName,
           p.status AS paymentStatus, p.payment_gateway AS paymentGateway,
           p.paystack_reference AS paystackReference, p.platform_fee_amount AS platformFeeAmount,
           p.seller_payout_amount AS sellerPayoutAmount,
           p.amount_reported AS amountReported, p.amount_confirmed AS amountConfirmed,
           p.transaction_reference AS transactionReference
    FROM orders o
    JOIN seller_profiles sp ON sp.user_id = o.seller_id
    LEFT JOIN payments p ON p.order_id = o.id
  `;
  const orderParams: any[] = [];
  if (ref) {
    orderSql += ` WHERE o.order_reference LIKE ?`;
    orderParams.push(`%${ref}%`);
  }
  orderSql += ` ORDER BY o.created_at DESC LIMIT 100`;
  const orders = db.prepare(orderSql).all(...orderParams);

  const complaints = db
    .prepare(
      `SELECT c.id, c.order_id AS orderId, o.order_reference AS orderReference,
              c.reporter_id AS reporterId, u.full_name AS reporterName, u.role AS reporterRole,
              sp_rep.business_name AS reporterBusinessName,
              c.target_seller_id AS targetSellerId, sp.business_name AS targetSellerName,
              c.subject, c.message, c.status, c.seller_response AS sellerResponse,
              c.admin_notes AS adminNotes, c.created_at AS createdAt, c.updated_at AS updatedAt
       FROM complaints c
       JOIN users u ON u.id = c.reporter_id
       LEFT JOIN seller_profiles sp_rep ON sp_rep.user_id = c.reporter_id
       LEFT JOIN orders o ON o.id = c.order_id
       LEFT JOIN seller_profiles sp ON sp.user_id = c.target_seller_id
       ORDER BY c.created_at DESC
       LIMIT 200`
    )
    .all();

  const refunds = buildRefundsData();

  let mainAdminHasPassword: boolean | undefined;
  if (req.authUser?.isMainAdmin) {
    const me = db.prepare(`SELECT password_hash FROM users WHERE id = ?`).get(req.authUser.id) as
      | { password_hash: string }
      | undefined;
    mainAdminHasPassword = Boolean(me?.password_hash && me.password_hash.trim().length > 0);
  }

  const platformCampaigns = buildPlatformCampaignsData();

  return res.json({
    overview,
    sellers,
    users,
    products,
    categories,
    promotions,
    platformCampaigns,
    orders,
    complaints,
    refunds,
    ...(mainAdminHasPassword !== undefined ? { mainAdminHasPassword } : {}),
  });
});

adminRouter.get('/overview', (req: Request, res: Response) => {
  return res.json(
    buildOverviewData(
      req.authUser ? { id: req.authUser.id, isMainAdmin: Boolean(req.authUser.isMainAdmin) } : undefined
    )
  );
});

// Secret Main-Admin-only oversight log endpoint (strictly inaccessible to delegated admins)
adminRouter.get('/oversight', requireMainAdmin, (req: Request, res: Response) => {
  const adminIdParam = req.query.adminId ? parsePositiveIntId(req.query.adminId) : null;
  const categoryParam = sanitizeText(req.query.category, 40).toLowerCase();
  const includeMain = req.query.includeMain === '1' || req.query.includeMain === 'true';

  const delegatedAdminsRaw = db
    .prepare(
      `SELECT id, full_name AS fullName, email, phone, account_status AS accountStatus, created_at AS createdAt
       FROM users
       WHERE role = 'admin' AND is_main_admin = 0 AND LOWER(email) != ?
       ORDER BY created_at DESC`
    )
    .all(SINGLE_ADMIN_EMAIL) as Array<{
    id: number;
    fullName: string;
    email: string;
    phone: string | null;
    accountStatus: string;
    createdAt: string;
  }>;

  const statsStmt = db.prepare(
    `SELECT
       COUNT(*) AS totalActions,
       SUM(CASE WHEN action_type = 'seller_review_approved' THEN 1 ELSE 0 END) AS sellersApproved,
       SUM(CASE WHEN action_type IN ('seller_review_rejected', 'seller_review_suspended') THEN 1 ELSE 0 END) AS sellersRejectedOrSuspended,
       SUM(CASE WHEN action_type = 'seller_review_additional_information_required' THEN 1 ELSE 0 END) AS sellersInfoRequested,
       SUM(CASE WHEN category = 'documents' THEN 1 ELSE 0 END) AS documentsViewed,
       SUM(CASE WHEN category = 'products' THEN 1 ELSE 0 END) AS productsModerated,
       SUM(CASE WHEN category = 'refunds' THEN 1 ELSE 0 END) AS refundsDecided,
       SUM(CASE WHEN category = 'promotions' THEN 1 ELSE 0 END) AS promotionsManaged,
       SUM(CASE WHEN category = 'users' THEN 1 ELSE 0 END) AS userStatusChanges,
       MAX(CASE WHEN category = 'login' THEN created_at ELSE NULL END) AS lastLoginAt,
       MAX(created_at) AS lastActionAt
     FROM admin_oversight_logs
     WHERE actor_user_id = ?`
  );

  const delegatedAdmins = delegatedAdminsRaw.map((adm) => {
    const st = statsStmt.get(adm.id) as Record<string, any>;
    return {
      ...adm,
      stats: {
        totalActions: Number(st?.totalActions || 0),
        sellersApproved: Number(st?.sellersApproved || 0),
        sellersRejectedOrSuspended: Number(st?.sellersRejectedOrSuspended || 0),
        sellersInfoRequested: Number(st?.sellersInfoRequested || 0),
        documentsViewed: Number(st?.documentsViewed || 0),
        productsModerated: Number(st?.productsModerated || 0),
        refundsDecided: Number(st?.refundsDecided || 0),
        promotionsManaged: Number(st?.promotionsManaged || 0),
        userStatusChanges: Number(st?.userStatusChanges || 0),
        lastLoginAt: st?.lastLoginAt || null,
        lastActionAt: st?.lastActionAt || null,
      },
    };
  });

  const whereClauses: string[] = [];
  const params: any[] = [];
  if (!includeMain) {
    whereClauses.push(`actor_is_main_admin = 0`);
  }
  if (adminIdParam) {
    whereClauses.push(`actor_user_id = ?`);
    params.push(adminIdParam);
  }
  if (categoryParam && categoryParam !== 'all') {
    whereClauses.push(`category = ?`);
    params.push(categoryParam);
  }

  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
  const logs = db
    .prepare(
      `SELECT id, actor_user_id AS actorUserId, actor_name AS actorName, actor_email AS actorEmail,
              actor_is_main_admin AS actorIsMainAdmin, category, action_type AS actionType,
              target_type AS targetType, target_id AS targetId, summary, details,
              ip_address AS ipAddress, created_at AS createdAt
       FROM admin_oversight_logs
       ${whereSql}
       ORDER BY id DESC
       LIMIT 300`
    )
    .all(...params)
    .map((row: any) => ({ ...row, actorIsMainAdmin: Boolean(row.actorIsMainAdmin) }));

  return res.json({ delegatedAdmins, logs });
});

// Platform-Wide Newcomer Welcome & Occasion Discount Campaigns
adminRouter.get('/platform-campaigns', (_req: Request, res: Response) => {
  return res.json({ campaigns: buildPlatformCampaignsData() });
});

adminRouter.post('/platform-campaigns', (req: Request, res: Response) => {
  const title = sanitizeText(req.body?.title, 100);
  const campaignType = sanitizeText(req.body?.campaignType, 50) || 'Newcomer Welcome';
  const discountPercent = Number(Number(req.body?.discountPercent).toFixed(2));
  const audience = req.body?.audience === 'all_buyers' ? 'all_buyers' : 'new_buyers';
  const newAccountDaysRaw = Number(req.body?.newAccountDays ?? 30);
  const newAccountDays =
    audience === 'new_buyers'
      ? Number.isFinite(newAccountDaysRaw)
        ? Math.max(0, Math.min(365, Math.floor(newAccountDaysRaw)))
        : 30
      : 0;
  // Simplified newcomer rule: strictly 1st qualifying order only
  const maxOrdersPerBuyer = audience === 'new_buyers' ? 1 : 0;
  const minOrderAmountRaw = Number(req.body?.minOrderAmount ?? 0);
  const maxDiscountAmountRaw = Number(req.body?.maxDiscountAmount ?? 0);
  if (!Number.isFinite(minOrderAmountRaw) || minOrderAmountRaw < 0 || minOrderAmountRaw > 1_000_000) {
    return res.status(400).json({ error: 'Minimum order spend must be between GHS 0 and GHS 1,000,000.' });
  }
  if (!Number.isFinite(maxDiscountAmountRaw) || maxDiscountAmountRaw < 0 || maxDiscountAmountRaw > 1_000_000) {
    return res.status(400).json({ error: 'Maximum discount cap must be between GHS 0 and GHS 1,000,000.' });
  }
  const minOrderAmount = Number(minOrderAmountRaw.toFixed(2));
  const maxDiscountAmount = Number(maxDiscountAmountRaw.toFixed(2));
  const startsAtRaw = sanitizeText(req.body?.startsAt, 40);
  const expiresAtRaw = sanitizeText(req.body?.expiresAt, 40);
  const isActive = req.body?.isActive === false ? 0 : 1;

  if (title.length < 3) {
    return res.status(400).json({ error: 'Enter a clear campaign name (at least 3 characters).' });
  }
  if (!Number.isFinite(discountPercent) || discountPercent < 1 || discountPercent > 90) {
    return res.status(400).json({ error: 'Discount percentage must be between 1% and 90%.' });
  }
  const startsAt = startsAtRaw ? new Date(startsAtRaw).toISOString() : null;
  const expiresAt = expiresAtRaw ? new Date(expiresAtRaw).toISOString() : null;
  if (startsAtRaw && Number.isNaN(Date.parse(startsAtRaw))) {
    return res.status(400).json({ error: 'Invalid start date.' });
  }
  if (expiresAtRaw && Number.isNaN(Date.parse(expiresAtRaw))) {
    return res.status(400).json({ error: 'Invalid end date.' });
  }
  if (startsAt && expiresAt && Date.parse(expiresAt) <= Date.parse(startsAt)) {
    return res.status(400).json({ error: 'End date must be after the start date.' });
  }

  const ins = db
    .prepare(
      `INSERT INTO platform_campaigns (
        title, campaign_type, discount_percent, audience, new_account_days,
        max_orders_per_buyer, min_order_amount, max_discount_amount,
        starts_at, expires_at, is_active, created_by_user_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      title,
      campaignType,
      discountPercent,
      audience,
      newAccountDays,
      maxOrdersPerBuyer,
      minOrderAmount,
      maxDiscountAmount,
      startsAt,
      expiresAt,
      isActive,
      req.authUser!.id
    );

  const createdId = Number(ins.lastInsertRowid);
  const capDetails = [
    minOrderAmount > 0 ? `Min spend GHS ${minOrderAmount.toFixed(2)}` : null,
    maxDiscountAmount > 0 ? `Max off GHS ${maxDiscountAmount.toFixed(2)}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  logAdminAction(req, {
    category: 'promotions',
    actionType: 'platform_campaign_created',
    targetType: 'platform_campaign',
    targetId: createdId,
    summary: `Created platform discount "${title}" (${discountPercent}% OFF)`,
    details: [
      audience === 'new_buyers'
        ? `New buyers · 1st order only · Window: ${newAccountDays === 0 ? 'Any time before 1st order' : `${newAccountDays} days`}`
        : `All shoppers · ${campaignType}`,
      capDetails,
    ]
      .filter(Boolean)
      .join(' · '),
  });

  return res.status(201).json({
    id: createdId,
    message: `Platform campaign "${title}" created.`,
    campaigns: buildPlatformCampaignsData(),
  });
});

adminRouter.put('/platform-campaigns/:id', (req: Request, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid campaign ID.' });
  const existing = db.prepare(`SELECT * FROM platform_campaigns WHERE id = ?`).get(id) as
    | Record<string, any>
    | undefined;
  if (!existing) return res.status(404).json({ error: 'Campaign not found.' });

  const title = sanitizeText(req.body?.title, 100);
  const campaignType = sanitizeText(req.body?.campaignType, 50) || existing.campaign_type;
  const discountPercent = Number(Number(req.body?.discountPercent).toFixed(2));
  const audience = req.body?.audience === 'all_buyers' ? 'all_buyers' : 'new_buyers';
  const newAccountDaysRaw = Number(req.body?.newAccountDays ?? existing.new_account_days ?? 30);
  const newAccountDays =
    audience === 'new_buyers'
      ? Number.isFinite(newAccountDaysRaw)
        ? Math.max(0, Math.min(365, Math.floor(newAccountDaysRaw)))
        : 30
      : 0;
  const maxOrdersPerBuyer = audience === 'new_buyers' ? 1 : 0;
  const minOrderAmountRaw = Number(req.body?.minOrderAmount ?? existing.min_order_amount ?? 0);
  const maxDiscountAmountRaw = Number(req.body?.maxDiscountAmount ?? existing.max_discount_amount ?? 0);
  if (!Number.isFinite(minOrderAmountRaw) || minOrderAmountRaw < 0 || minOrderAmountRaw > 1_000_000) {
    return res.status(400).json({ error: 'Minimum order spend must be between GHS 0 and GHS 1,000,000.' });
  }
  if (!Number.isFinite(maxDiscountAmountRaw) || maxDiscountAmountRaw < 0 || maxDiscountAmountRaw > 1_000_000) {
    return res.status(400).json({ error: 'Maximum discount cap must be between GHS 0 and GHS 1,000,000.' });
  }
  const minOrderAmount = Number(minOrderAmountRaw.toFixed(2));
  const maxDiscountAmount = Number(maxDiscountAmountRaw.toFixed(2));
  const startsAtRaw =
    req.body?.startsAt !== undefined ? sanitizeText(req.body.startsAt, 40) : existing.starts_at || '';
  const expiresAtRaw =
    req.body?.expiresAt !== undefined ? sanitizeText(req.body.expiresAt, 40) : existing.expires_at || '';
  const isActive =
    typeof req.body?.isActive === 'boolean' ? (req.body.isActive ? 1 : 0) : Number(existing.is_active);

  if (title.length < 3) {
    return res.status(400).json({ error: 'Enter a clear campaign name (at least 3 characters).' });
  }
  if (!Number.isFinite(discountPercent) || discountPercent < 1 || discountPercent > 90) {
    return res.status(400).json({ error: 'Discount percentage must be between 1% and 90%.' });
  }
  const startsAt = startsAtRaw ? new Date(startsAtRaw).toISOString() : null;
  const expiresAt = expiresAtRaw ? new Date(expiresAtRaw).toISOString() : null;
  if (startsAtRaw && Number.isNaN(Date.parse(startsAtRaw))) {
    return res.status(400).json({ error: 'Invalid start date.' });
  }
  if (expiresAtRaw && Number.isNaN(Date.parse(expiresAtRaw))) {
    return res.status(400).json({ error: 'Invalid end date.' });
  }
  if (startsAt && expiresAt && Date.parse(expiresAt) <= Date.parse(startsAt)) {
    return res.status(400).json({ error: 'End date must be after the start date.' });
  }

  db.prepare(
    `UPDATE platform_campaigns
     SET title = ?, campaign_type = ?, discount_percent = ?, audience = ?,
         new_account_days = ?, max_orders_per_buyer = ?,
         min_order_amount = ?, max_discount_amount = ?,
         starts_at = ?, expires_at = ?,
         is_active = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    title,
    campaignType,
    discountPercent,
    audience,
    newAccountDays,
    maxOrdersPerBuyer,
    minOrderAmount,
    maxDiscountAmount,
    startsAt,
    expiresAt,
    isActive,
    id
  );

  logAdminAction(req, {
    category: 'promotions',
    actionType: 'platform_campaign_updated',
    targetType: 'platform_campaign',
    targetId: id,
    summary: `Updated platform discount "${title}" (${discountPercent}% OFF)`,
    details: `Was ${existing.discount_percent}% (${existing.audience}) -> Now ${discountPercent}% (${audience}, Min GHS ${minOrderAmount.toFixed(2)}, Cap GHS ${maxDiscountAmount.toFixed(2)}, Active: ${Boolean(isActive)})`,
  });

  return res.json({
    message: `Platform campaign "${title}" updated.`,
    campaigns: buildPlatformCampaignsData(),
  });
});

adminRouter.patch('/platform-campaigns/:id/toggle', (req: Request, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid campaign ID.' });
  const existing = db.prepare(`SELECT id, title, is_active FROM platform_campaigns WHERE id = ?`).get(id) as
    | { id: number; title: string; is_active: number }
    | undefined;
  if (!existing) return res.status(404).json({ error: 'Campaign not found.' });

  const nextActive = typeof req.body?.isActive === 'boolean' ? (req.body.isActive ? 1 : 0) : existing.is_active ? 0 : 1;
  db.prepare(`UPDATE platform_campaigns SET is_active = ?, updated_at = datetime('now') WHERE id = ?`).run(
    nextActive,
    id
  );

  logAdminAction(req, {
    category: 'promotions',
    actionType: 'platform_campaign_toggled',
    targetType: 'platform_campaign',
    targetId: id,
    summary: `${nextActive ? 'Enabled' : 'Paused'} platform discount "${existing.title}"`,
  });

  return res.json({
    message: nextActive ? `Campaign "${existing.title}" is now active.` : `Campaign "${existing.title}" paused.`,
    campaigns: buildPlatformCampaignsData(),
  });
});

adminRouter.delete('/platform-campaigns/:id', (req: Request, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid campaign ID.' });
  const existing = db.prepare(`SELECT id, title, discount_percent FROM platform_campaigns WHERE id = ?`).get(id) as
    | { id: number; title: string; discount_percent: number }
    | undefined;
  if (!existing) return res.status(404).json({ error: 'Campaign not found.' });

  db.prepare(`DELETE FROM platform_campaigns WHERE id = ?`).run(id);
  logAdminAction(req, {
    category: 'promotions',
    actionType: 'platform_campaign_deleted',
    targetType: 'platform_campaign',
    targetId: id,
    summary: `Deleted platform discount "${existing.title}" (${existing.discount_percent}% OFF)`,
  });

  return res.json({
    message: `Campaign "${existing.title}" deleted.`,
    campaigns: buildPlatformCampaignsData(),
  });
});

adminRouter.put('/settings', (req: Request, res: Response) => {
  const promoCreatorPolicy = sanitizeText(req.body?.promoCreatorPolicy, 20);
  const requireLoginEmailOtp = req.body?.requireLoginEmailOtp;
  const hasGaMeasurementId = Object.prototype.hasOwnProperty.call(req.body || {}, 'gaMeasurementId');

  if (promoCreatorPolicy && ['buyer', 'seller', 'both'].includes(promoCreatorPolicy)) {
    db.prepare(
      `INSERT INTO platform_settings (key, value, updated_at) VALUES ('promo_creator_policy', ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
    ).run(promoCreatorPolicy);
  }
  if (typeof requireLoginEmailOtp === 'boolean') {
    db.prepare(
      `INSERT INTO platform_settings (key, value, updated_at) VALUES ('require_login_email_otp', ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
    ).run(requireLoginEmailOtp ? 'true' : 'false');
  }
  if (hasGaMeasurementId) {
    const rawGa = sanitizeText(req.body?.gaMeasurementId, 40).toUpperCase();
    if (rawGa !== '' && !/^G-[A-Z0-9]{4,20}$/.test(rawGa)) {
      return res.status(400).json({
        error: 'Enter a valid GA4 Measurement ID formatted like G-XXXXXXXXXX, or leave blank to disable.',
      });
    }
    setPlatformSettingValue('ga_measurement_id', rawGa);
  }
  if (Object.prototype.hasOwnProperty.call(req.body || {}, 'prohibitedKeywordsText')) {
    const parsed = parseKeywordsList(String(req.body?.prohibitedKeywordsText || '').slice(0, 4000));
    setPlatformSettingValue('prohibited_keywords', parsed.join(', '));
  }
  if (typeof req.body?.prohibitedAutoAction === 'string') {
    const action = req.body.prohibitedAutoAction.trim().toLowerCase();
    if (!['block', 'flag'].includes(action)) {
      return res.status(400).json({ error: 'Prohibited item action must be either "block" or "flag".' });
    }
    setPlatformSettingValue('prohibited_auto_action', action);
  }
  if (typeof req.body?.autoRemoveDuplicates === 'boolean') {
    setPlatformSettingValue('auto_remove_duplicates', req.body.autoRemoveDuplicates ? 'true' : 'false');
  }

  logAdminAction(req, {
    category: 'settings',
    actionType: 'settings_updated',
    targetType: 'platform_settings',
    summary: 'Updated platform & security configuration',
    details: Object.keys(req.body || {}).join(', '),
  });

  return res.json({ message: 'Platform settings updated.' });
});

adminRouter.get('/sellers', (_req: Request, res: Response) => {
  return res.json({ sellers: buildSellersData() });
});

adminRouter.get('/documents/:docId', (req: Request, res: Response) => {
  const docId = parsePositiveIntId(req.params.docId);
  if (!docId) return res.status(400).json({ error: 'Invalid document ID.' });

  const doc = db
    .prepare(`SELECT original_name, stored_path, mime_type FROM seller_documents WHERE id = ?`)
    .get(docId) as { original_name: string; stored_path: string; mime_type: string } | undefined;

  if (!doc) return res.status(404).json({ error: 'Document not found.' });

  const safeName = path.basename(doc.stored_path || '');
  if (!isSafeUploadFilename(safeName)) {
    return res.status(400).json({ error: 'Invalid stored document reference.' });
  }
  const baseDir = path.resolve(PRIVATE_UPLOAD_DIR);
  const fullPath = path.resolve(baseDir, safeName);
  if (!fullPath.startsWith(baseDir + path.sep)) {
    return res.status(403).json({ error: 'Invalid document path.' });
  }
  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ error: 'Stored file missing on disk.' });
  }

  const safeMime = ALLOWED_DOC_MIME.has((doc.mime_type || '').toLowerCase())
    ? doc.mime_type.toLowerCase()
    : 'application/octet-stream';
  const cleanDispositionName = safeName.replace(/[^a-zA-Z0-9._-]/g, '_');

  logAdminAction(req, {
    category: 'documents',
    actionType: 'seller_document_viewed',
    targetType: 'seller_document',
    targetId: docId,
    summary: `Viewed seller verification document: ${doc.original_name}`,
    details: safeName,
  });

  res.setHeader('Content-Type', safeMime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', 'sandbox');
  res.setHeader('Content-Disposition', `inline; filename="${cleanDispositionName}"`);
  return res.sendFile(fullPath);
});

adminRouter.post('/sellers/:profileId/review', async (req: Request, res: Response) => {
  const admin = req.authUser!;
  const profileId = parsePositiveIntId(req.params.profileId);
  if (!profileId) {
    return res.status(400).json({ error: 'Invalid seller profile ID.' });
  }

  const profile = db.prepare(`SELECT * FROM seller_profiles WHERE id = ?`).get(profileId) as
    | Record<string, any>
    | undefined;
  if (!profile) {
    return res.status(404).json({ error: 'Seller application not found.' });
  }

  const allowedStatuses = new Set([
    'Draft',
    'Pending Review',
    'Additional Information Required',
    'Approved',
    'Rejected',
    'Suspended',
  ]);

  const newStatus = sanitizeText(req.body?.applicationStatus, 60);
  if (!allowedStatuses.has(newStatus)) {
    return res.status(400).json({ error: 'Invalid seller application status.' });
  }

  const grantVerifiedBadge =
    newStatus === 'Approved' ? (req.body?.verifiedBadge ? 1 : 0) : 0;

  const physicalInspectionConducted = req.body?.physicalInspectionConducted ? 1 : 0;
  const physicalInspectionDate = physicalInspectionConducted
    ? sanitizeText(req.body?.physicalInspectionDate, 40) || new Date().toISOString().slice(0, 10)
    : null;
  const physicalInspectionNotes = physicalInspectionConducted
    ? sanitizeText(req.body?.physicalInspectionNotes, 600)
    : null;
  const adminFeedback = sanitizeText(req.body?.adminFeedback, 1000);

  db.transaction(() => {
    db.prepare(
      `UPDATE seller_profiles
       SET application_status = ?, verified_badge = ?, admin_feedback = ?,
           physical_inspection_conducted = ?, physical_inspection_date = ?, physical_inspection_notes = ?,
           reviewed_by_id = ?, reviewed_at = datetime('now'), updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      newStatus,
      grantVerifiedBadge,
      adminFeedback || null,
      physicalInspectionConducted,
      physicalInspectionDate,
      physicalInspectionNotes,
      admin.id,
      profileId
    );

    db.prepare(
      `INSERT INTO seller_audit_logs (
        seller_profile_id, actor_user_id, action, previous_status, new_status,
        verified_badge_state, physical_inspection_conducted, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      profileId,
      admin.id,
      `Admin Review: ${newStatus}`,
      profile.application_status,
      newStatus,
      grantVerifiedBadge,
      physicalInspectionConducted,
      adminFeedback || `Status updated to ${newStatus}. Verified Badge: ${grantVerifiedBadge ? 'Granted' : 'Not Granted'}.`
    );

    createNotification({
      userId: profile.user_id,
      title: `Seller Application: ${newStatus}`,
      message:
        adminFeedback ||
        `Your AIDOOMART seller application status is now ${newStatus}.`,
      link: '/seller-dashboard',
      type: 'seller_review',
    });
  })();

  recordActivityLog({
    actorUserId: admin.id,
    actorEmail: admin.email,
    actorRole: 'admin',
    eventType: 'admin_seller_review',
    summary: `Admin set ${profile.business_name} to ${newStatus}${grantVerifiedBadge ? ' (Verified Badge)' : ''}`,
    details: adminFeedback || profile.email,
  });

  logAdminAction(req, {
    category: 'sellers',
    actionType: `seller_review_${newStatus.toLowerCase().replace(/\s+/g, '_')}`,
    targetType: 'seller_profile',
    targetId: profileId,
    summary: `${profile.business_name}: ${profile.application_status} → ${newStatus}${grantVerifiedBadge ? ' (Verified Badge)' : ''}`,
    details: [
      `Seller Email: ${profile.email}`,
      physicalInspectionConducted ? `Physical Inspection: Yes (${physicalInspectionDate || 'recorded'})` : '',
      adminFeedback ? `Notes: ${adminFeedback}` : '',
    ]
      .filter(Boolean)
      .join(' | '),
  });

  const baseUrl = getAppBaseUrl(req);
  const emailRes = await sendTransactionalEmail({
    toEmail: profile.email,
    toName: profile.business_name,
    subject: `AIDOOMART Seller Application Update — ${newStatus}`,
    eventType: `seller_review_${newStatus.toLowerCase().replace(/\s+/g, '_')}`,
    headline: `Seller Application: ${newStatus}`,
    bodyHtml: `
      <p>Hello ${escapeHtml(profile.legal_name)},</p>
      <p>An AIDOOMART administrator has reviewed your seller application for <strong>${escapeHtml(profile.business_name)}</strong>.</p>
      <p><strong>Updated Status:</strong> ${escapeHtml(newStatus)}<br/>
         <strong>Verified Seller Badge:</strong> ${grantVerifiedBadge ? 'Granted' : 'Not Granted'}</p>
      ${adminFeedback ? `<p><strong>Administrator Notes:</strong> ${escapeHtml(adminFeedback)}</p>` : ''}
    `,
    ctaLabel: 'Open Seller Dashboard',
    ctaUrl: `${baseUrl}/seller-dashboard`,
  }).catch(() => ({ delivered: false, status: 'failed' as const }));

  return res.json({
    message: `Seller status updated to ${newStatus}.`,
    applicationStatus: newStatus,
    verifiedBadge: Boolean(grantVerifiedBadge),
    emailDelivered: emailRes.delivered,
  });
});

adminRouter.get('/users', (_req: Request, res: Response) => {
  const users = db
    .prepare(
      `SELECT u.id, u.email, u.full_name AS fullName, u.phone, u.role,
              u.is_main_admin AS isMainAdmin, u.created_by_admin_id AS createdByAdminId,
              u.email_verified AS emailVerified, u.account_status AS accountStatus, u.created_at AS createdAt,
              sp.business_name AS businessName
       FROM users u
       LEFT JOIN seller_profiles sp ON sp.user_id = u.id
       ORDER BY u.created_at DESC
       LIMIT 300`
    )
    .all()
    .map((u: any) => ({
      ...u,
      emailVerified: Boolean(u.emailVerified),
      isMainAdmin:
        u.role === 'admin' &&
        (Boolean(u.isMainAdmin) || String(u.email || '').trim().toLowerCase() === SINGLE_ADMIN_EMAIL),
    }));

  return res.json({ users });
});

adminRouter.patch('/users/:id/status', (req: Request, res: Response) => {
  const targetId = parsePositiveIntId(req.params.id);
  if (!targetId) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }
  const accountStatus = sanitizeText(req.body?.accountStatus, 30);
  if (!['Active', 'Restricted', 'Suspended'].includes(accountStatus)) {
    return res.status(400).json({ error: 'Invalid account status.' });
  }
  if (targetId === req.authUser!.id) {
    return res.status(400).json({ error: 'You cannot restrict or suspend your own administrator account.' });
  }

  const target = db
    .prepare(`SELECT id, email, role, is_main_admin FROM users WHERE id = ?`)
    .get(targetId) as
    | { id: number; email: string; role: string; is_main_admin: number }
    | undefined;

  if (!target) {
    return res.status(404).json({ error: 'User not found.' });
  }

  const targetIsMainAdmin =
    Boolean(target.is_main_admin) || target.email.trim().toLowerCase() === SINGLE_ADMIN_EMAIL;
  if (targetIsMainAdmin) {
    return res.status(403).json({ error: 'The Main Administrator account cannot be modified or suspended.' });
  }

  if (target.role === 'admin') {
    const actorIsMain =
      Boolean(req.authUser!.isMainAdmin) ||
      req.authUser!.email.trim().toLowerCase() === SINGLE_ADMIN_EMAIL;
    if (!actorIsMain) {
      return res.status(403).json({ error: 'Only the Main Administrator can modify delegated administrator accounts.' });
    }
  }

  db.prepare(`UPDATE users SET account_status = ? WHERE id = ?`).run(accountStatus, targetId);
  if (accountStatus === 'Suspended') {
    db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(targetId);
  }

  recordActivityLog({
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    actorRole: 'admin',
    eventType: 'admin_user_status_changed',
    summary: `Updated account status for ${target.email} (${target.role}) to ${accountStatus}`,
    details: `User #${targetId}`,
  });

  logAdminAction(req, {
    category: 'users',
    actionType: 'user_status_changed',
    targetType: 'user',
    targetId,
    summary: `Set ${target.email} (${target.role}) status to ${accountStatus}`,
  });

  return res.json({ message: `Account status updated to ${accountStatus}.` });
});

adminRouter.post('/admins', adminSensitiveLimiter, requireMainAdmin, (req: Request, res: Response) => {
  const fullName = sanitizeText(req.body?.fullName, 120);
  const email = sanitizeText(req.body?.email, 160).toLowerCase();
  const phone = sanitizeText(req.body?.phone, 32);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (fullName.length < 2) {
    return res.status(400).json({ error: 'Full name must be at least 2 characters.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return res.status(400).json({ error: 'Please enter a valid administrator email address.' });
  }
  if (email === SINGLE_ADMIN_EMAIL) {
    return res.status(400).json({ error: 'This email is reserved for the Main Administrator.' });
  }

  const passwordCheck = validatePasswordStrength(password);
  if (!passwordCheck.valid) {
    return res.status(400).json({ error: passwordCheck.message });
  }

  const existing = db.prepare(`SELECT id FROM users WHERE LOWER(email) = ?`).get(email) as
    | { id: number }
    | undefined;
  if (existing) {
    return res.status(409).json({
      error: 'An account with that email address already exists. Use a dedicated email for each administrator.',
    });
  }

  const passwordHash = hashPassword(password);
  const result = db
    .prepare(
      `INSERT INTO users (
        email, password_hash, full_name, phone, role,
        is_main_admin, created_by_admin_id, email_verified, login_2fa_enabled, account_status
      ) VALUES (?, ?, ?, ?, 'admin', 0, ?, 1, 0, 'Active')`
    )
    .run(email, passwordHash, fullName, phone || '', req.authUser!.id);

  const createdId = Number(result.lastInsertRowid);

  recordActivityLog({
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    actorRole: 'admin',
    eventType: 'admin_created',
    summary: `Main Administrator created delegated admin account: ${email}`,
    details: `${fullName} (#${createdId})`,
  });

  return res.status(201).json({
    message: `Delegated administrator account created for ${email}.`,
    admin: {
      id: createdId,
      email,
      fullName,
      phone: phone || '',
      role: 'admin',
      isMainAdmin: false,
      accountStatus: 'Active',
    },
  });
});

adminRouter.post('/admins/:id/reset-password', adminSensitiveLimiter, requireMainAdmin, (req: Request, res: Response) => {
  const targetId = parsePositiveIntId(req.params.id);
  if (!targetId) {
    return res.status(400).json({ error: 'Invalid administrator ID.' });
  }

  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  const passwordCheck = validatePasswordStrength(newPassword);
  if (!passwordCheck.valid) {
    return res.status(400).json({ error: passwordCheck.message });
  }

  const target = db
    .prepare(`SELECT id, email, full_name, role, is_main_admin FROM users WHERE id = ?`)
    .get(targetId) as
    | { id: number; email: string; full_name: string; role: string; is_main_admin: number }
    | undefined;

  if (!target) {
    return res.status(404).json({ error: 'Administrator account not found.' });
  }
  if (target.role !== 'admin') {
    return res.status(400).json({ error: 'Password resets here only apply to administrator accounts.' });
  }

  const targetIsMain =
    Boolean(target.is_main_admin) ||
    target.email.trim().toLowerCase() === SINGLE_ADMIN_EMAIL ||
    target.id === req.authUser!.id;
  if (targetIsMain) {
    return res.status(403).json({ error: 'The Main Administrator password cannot be reset from this panel.' });
  }

  const passwordHash = hashPassword(newPassword);
  db.transaction(() => {
    db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(passwordHash, targetId);
    db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(targetId);
    db.prepare(`UPDATE verification_tokens SET used_at = datetime('now') WHERE user_id = ? AND used_at IS NULL`).run(
      targetId
    );
  })();

  recordActivityLog({
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    actorRole: 'admin',
    eventType: 'admin_password_reset',
    summary: `Main Administrator reset password for delegated admin: ${target.email}`,
    details: `${target.full_name} (#${targetId}) — active sessions revoked`,
  });

  return res.json({
    message: `Password updated for ${target.email}. All previous sessions for this administrator were signed out.`,
  });
});

adminRouter.delete('/admins/:id', adminSensitiveLimiter, requireMainAdmin, (req: Request, res: Response) => {
  const targetId = parsePositiveIntId(req.params.id);
  if (!targetId) {
    return res.status(400).json({ error: 'Invalid administrator ID.' });
  }

  const target = db
    .prepare(`SELECT id, email, full_name, role, is_main_admin FROM users WHERE id = ?`)
    .get(targetId) as
    | { id: number; email: string; full_name: string; role: string; is_main_admin: number }
    | undefined;

  if (!target) {
    return res.status(404).json({ error: 'Administrator account not found.' });
  }
  if (target.role !== 'admin') {
    return res.status(400).json({ error: 'Target account is not an administrator.' });
  }

  const targetIsMain =
    Boolean(target.is_main_admin) ||
    target.email.trim().toLowerCase() === SINGLE_ADMIN_EMAIL ||
    target.id === req.authUser!.id;
  if (targetIsMain) {
    return res.status(403).json({ error: 'The Main Administrator account cannot be removed or revoked.' });
  }

  db.transaction(() => {
    db.prepare(`UPDATE users SET role = 'buyer', is_main_admin = 0 WHERE id = ?`).run(targetId);
    db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(targetId);
    db.prepare(`UPDATE verification_tokens SET used_at = datetime('now') WHERE user_id = ? AND used_at IS NULL`).run(
      targetId
    );
  })();

  recordActivityLog({
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    actorRole: 'admin',
    eventType: 'admin_access_revoked',
    summary: `Main Administrator revoked admin privileges for ${target.email}`,
    details: `${target.full_name} (#${targetId})`,
  });

  return res.json({
    message: `Administrator privileges revoked for ${target.email}.`,
  });
});

adminRouter.post('/account/password', adminSensitiveLimiter, requireMainAdmin, (req: Request, res: Response) => {
  const me = db
    .prepare(`SELECT id, email, password_hash FROM users WHERE id = ?`)
    .get(req.authUser!.id) as { id: number; email: string; password_hash: string } | undefined;

  if (!me) {
    return res.status(404).json({ error: 'Main Administrator account not found.' });
  }

  const hasExistingPassword = Boolean(me.password_hash && me.password_hash.trim().length > 0);
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  if (hasExistingPassword) {
    if (!currentPassword || !verifyPassword(currentPassword, me.password_hash)) {
      return res.status(400).json({ error: 'Your current Main Administrator password is incorrect.' });
    }
  }

  const passwordCheck = validatePasswordStrength(newPassword);
  if (!passwordCheck.valid) {
    return res.status(400).json({ error: passwordCheck.message });
  }

  const nextHash = hashPassword(newPassword);
  const activeSessionId = req.sessionId || '';

  db.transaction(() => {
    db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(nextHash, me.id);
    db.prepare(`DELETE FROM sessions WHERE user_id = ? AND id != ?`).run(me.id, activeSessionId);
    db.prepare(`UPDATE verification_tokens SET used_at = datetime('now') WHERE user_id = ? AND used_at IS NULL`).run(
      me.id
    );
  })();

  recordActivityLog({
    actorUserId: me.id,
    actorEmail: me.email,
    actorRole: 'admin',
    eventType: 'main_admin_password_updated',
    summary: hasExistingPassword
      ? 'Main Administrator changed account password'
      : 'Main Administrator set account password',
    details: 'Other active sessions signed out',
  });

  return res.json({
    message: hasExistingPassword
      ? 'Main Administrator password updated. Other active sessions were signed out.'
      : 'Main Administrator password set. You can now sign in using your email and password as well as Google.',
    mainAdminHasPassword: true,
  });
});

adminRouter.get('/products', (_req: Request, res: Response) => {
  return res.json({ products: buildAdminProductsData() });
});

adminRouter.post('/products/scan-duplicates', (req: Request, res: Response) => {
  const autoRemove = req.body?.autoRemove !== false;
  const result = scanAndCleanDuplicates({
    autoRemove,
    adminUserId: req.authUser!.id,
    adminEmail: req.authUser!.email,
  });
  logAdminAction(req, {
    category: 'products',
    actionType: 'product_duplicate_scan',
    targetType: 'catalog',
    summary: `Ran duplicate product scan (${result.duplicatesFound} found, ${result.removedCount} removed)`,
    details: `Auto-remove: ${autoRemove ? 'Yes' : 'No'}`,
  });
  return res.json({
    message:
      result.duplicatesFound === 0
        ? 'No duplicate seller listings were detected.'
        : autoRemove
          ? `Detected and removed ${result.removedCount} duplicate listing(s) while preserving original seller products.`
          : `Detected ${result.duplicatesFound} duplicate listing(s).`,
    ...result,
  });
});

adminRouter.patch('/products/:id/moderate', async (req: Request, res: Response) => {
  const admin = req.authUser!;
  const id = parsePositiveIntId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid product ID.' });

  const product = db
    .prepare(
      `SELECT p.id, p.title, p.seller_id, p.moderated_reason, p.moderation_status,
              u.email AS seller_email, u.full_name AS seller_name, sp.business_name
       FROM products p
       JOIN users u ON u.id = p.seller_id
       JOIN seller_profiles sp ON sp.user_id = p.seller_id
       WHERE p.id = ?`
    )
    .get(id) as Record<string, any> | undefined;

  if (!product) return res.status(404).json({ error: 'Product not found.' });

  const clearModeration = Boolean(req.body?.clearModeration);
  const rawAction = sanitizeText(req.body?.action, 40).toLowerCase();
  const action = clearModeration ? 'restore' : rawAction || 'hide';
  const moderatedReason = sanitizeText(req.body?.moderatedReason, 300);

  if (!['restore', 'request_takedown', 'mark_prohibited', 'remove_duplicate', 'hide'].includes(action)) {
    return res.status(400).json({ error: 'Invalid moderation action.' });
  }

  const baseUrl = getAppBaseUrl(req);

  if (action === 'restore') {
    db.prepare(
      `UPDATE products
       SET moderated_reason = NULL,
           moderation_status = 'Approved',
           prohibited_flags_json = '[]',
           duplicate_of_product_id = NULL,
           moderation_action_by = ?,
           moderation_updated_at = datetime('now'),
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(admin.id, id);

    createNotification({
      userId: Number(product.seller_id),
      title: 'Product Listing Restored',
      message: `Your product "${product.title}" has been restored by an AIDOOMART administrator.`,
      link: '/seller-dashboard?tab=products',
      type: 'product_moderation',
    });

    recordActivityLog({
      actorUserId: admin.id,
      actorEmail: admin.email,
      actorRole: 'admin',
      eventType: 'admin_product_restore',
      summary: `Restored product "${product.title}" (#${id}) for ${product.business_name}`,
      details: 'Moderation notice cleared.',
    });

    logAdminAction(req, {
      category: 'products',
      actionType: 'product_restore',
      targetType: 'product',
      targetId: id,
      summary: `Restored product "${product.title}" (${product.business_name})`,
    });

    return res.json({ message: 'Product moderation cleared and listing restored.', moderationStatus: 'Approved' });
  }

  if ((action === 'request_takedown' || action === 'mark_prohibited') && moderatedReason.length < 4) {
    return res.status(400).json({
      error: 'Please enter a clear reason (at least 4 characters) to send to the seller.',
    });
  }

  const nextStatus =
    action === 'request_takedown'
      ? 'Takedown Requested'
      : action === 'mark_prohibited'
        ? 'Removed - Prohibited'
        : action === 'remove_duplicate'
          ? 'Removed - Duplicate'
          : 'Hidden';

  const finalReason =
    moderatedReason ||
    (action === 'remove_duplicate'
      ? 'Removed as a duplicate seller listing.'
      : 'Removed by administrator moderation.');

  const unpublish = action === 'mark_prohibited' || action === 'remove_duplicate';

  db.prepare(
    `UPDATE products
     SET moderated_reason = ?,
         moderation_status = ?,
         published = CASE WHEN ? = 1 THEN 0 ELSE published END,
         moderation_action_by = ?,
         moderation_updated_at = datetime('now'),
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(finalReason, nextStatus, unpublish ? 1 : 0, admin.id, id);

  const notifTitle =
    action === 'request_takedown'
      ? 'Takedown Requested for Your Product'
      : action === 'mark_prohibited'
        ? 'Product Removed — Prohibited Item'
        : action === 'remove_duplicate'
          ? 'Duplicate Product Listing Removed'
          : 'Product Hidden by Administrator';

  const notifBody =
    action === 'request_takedown'
      ? `Administrator asked you to take down "${product.title}". Reason: ${finalReason}. Your product is hidden from buyers until removed or resolved.`
      : `"${product.title}" is now marked "${nextStatus}". Reason: ${finalReason}.`;

  createNotification({
    userId: Number(product.seller_id),
    title: notifTitle,
    message: notifBody,
    link: '/seller-dashboard?tab=products',
    type: 'product_moderation',
  });

  recordActivityLog({
    actorUserId: admin.id,
    actorEmail: admin.email,
    actorRole: 'admin',
    eventType: `admin_product_${action}`,
    summary: `Set product "${product.title}" (#${id}) to ${nextStatus}`,
    details: `${product.business_name} — ${finalReason}`,
  });

  logAdminAction(req, {
    category: 'products',
    actionType: `product_${action}`,
    targetType: 'product',
    targetId: id,
    summary: `Set product "${product.title}" to ${nextStatus} (${product.business_name})`,
    details: finalReason,
  });

  const emailSubject =
    action === 'request_takedown'
      ? `AIDOOMART Action Required: Please Take Down "${product.title}"`
      : `AIDOOMART Product Moderation Notice — "${product.title}"`;

  const emailRes = await sendTransactionalEmail({
    toEmail: product.seller_email,
    toName: product.business_name || product.seller_name,
    subject: emailSubject,
    eventType: `product_${action}`,
    headline: notifTitle,
    bodyHtml: `
      <p>Hello ${escapeHtml(product.seller_name || product.business_name)},</p>
      <p>An AIDOOMART administrator has reviewed your listing <strong>${escapeHtml(product.title)}</strong> on <strong>${escapeHtml(product.business_name)}</strong>.</p>
      <p><strong>Status:</strong> ${escapeHtml(nextStatus)}<br/>
         <strong>Administrator Reason:</strong> ${escapeHtml(finalReason)}</p>
      <p>${
        action === 'request_takedown'
          ? 'Please open your Seller Dashboard and delete or revise this listing immediately. It is hidden from buyers in the meantime.'
          : 'This listing has been unpublished and hidden from AIDOOMART shoppers.'
      }</p>
    `,
    ctaLabel: 'Open Your Product Listings',
    ctaUrl: `${baseUrl}/seller-dashboard?tab=products`,
  }).catch(() => ({ delivered: false, status: 'failed' as const }));

  return res.json({
    message:
      action === 'request_takedown'
        ? 'Takedown request sent to seller and listing hidden from buyers.'
        : `Product marked as ${nextStatus} and hidden from shoppers.`,
    moderationStatus: nextStatus,
    moderatedReason: finalReason,
    emailDelivered: emailRes.delivered,
  });
});

adminRouter.delete('/products/:id', (req: Request, res: Response) => {
  const admin = req.authUser!;
  const id = parsePositiveIntId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid product ID.' });

  const product = db
    .prepare(
      `SELECT p.id, p.title, p.seller_id, sp.business_name
       FROM products p
       JOIN seller_profiles sp ON sp.user_id = p.seller_id
       WHERE p.id = ?`
    )
    .get(id) as Record<string, any> | undefined;

  if (!product) return res.status(404).json({ error: 'Product not found.' });

  const hasOrders = db.prepare(`SELECT id FROM order_items WHERE product_id = ? LIMIT 1`).get(id);
  const reason =
    sanitizeText(req.body?.reason, 300) ||
    'Removed permanently from AIDOOMART marketplace by administrator.';

  if (hasOrders) {
    db.prepare(
      `UPDATE products
       SET published = 0,
           moderation_status = 'Removed - Prohibited',
           moderated_reason = ?,
           moderation_action_by = ?,
           moderation_updated_at = datetime('now'),
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(reason, admin.id, id);
  } else {
    db.prepare(`DELETE FROM products WHERE id = ?`).run(id);
  }

  createNotification({
    userId: Number(product.seller_id),
    title: 'Product Listing Removed by Administrator',
    message: `Your listing "${product.title}" was removed by an administrator. Reason: ${reason}`,
    link: '/seller-dashboard?tab=products',
    type: 'product_moderation',
  });

  recordActivityLog({
    actorUserId: admin.id,
    actorEmail: admin.email,
    actorRole: 'admin',
    eventType: 'admin_product_delete',
    summary: `Removed product "${product.title}" (#${id}) for ${product.business_name}`,
    details: hasOrders ? `Archived (has order history): ${reason}` : `Deleted permanently: ${reason}`,
  });

  logAdminAction(req, {
    category: 'products',
    actionType: 'product_delete',
    targetType: 'product',
    targetId: id,
    summary: `Removed product "${product.title}" (${product.business_name})`,
    details: hasOrders ? `Archived (has order history): ${reason}` : `Deleted permanently: ${reason}`,
  });

  return res.json({
    message: hasOrders
      ? 'Product had order history, so it was unpublished and permanently locked from public view.'
      : 'Product deleted permanently.',
    archivedInsteadOfDeleted: Boolean(hasOrders),
  });
});

adminRouter.get('/categories', (_req: Request, res: Response) => {
  const categories = db.prepare(`SELECT * FROM categories ORDER BY id ASC`).all();
  return res.json({ categories });
});

adminRouter.post('/categories', (req: Request, res: Response) => {
  const name = sanitizeText(req.body?.name, 80);
  const description = sanitizeText(req.body?.description, 300);
  if (!name) return res.status(400).json({ error: 'Category name is required.' });
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  try {
    db.prepare(`INSERT INTO categories (name, slug, description, active) VALUES (?, ?, ?, 1)`).run(
      name,
      slug,
      description
    );
    logAdminAction(req, {
      category: 'categories',
      actionType: 'category_created',
      targetType: 'category',
      targetId: slug,
      summary: `Created marketplace category "${name}"`,
    });
    return res.status(201).json({ message: 'Category added.' });
  } catch {
    return res.status(409).json({ error: 'Category already exists.' });
  }
});

adminRouter.patch('/categories/:id', (req: Request, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid category ID.' });
  const active = req.body?.active ? 1 : 0;
  const upd = db.prepare(`UPDATE categories SET active = ? WHERE id = ?`).run(active, id);
  if (upd.changes === 0) return res.status(404).json({ error: 'Category not found.' });
  logAdminAction(req, {
    category: 'categories',
    actionType: 'category_toggled',
    targetType: 'category',
    targetId: id,
    summary: `${active ? 'Enabled' : 'Disabled'} marketplace category #${id}`,
  });
  return res.json({ message: 'Category updated.' });
});

adminRouter.get('/promotions', (_req: Request, res: Response) => {
  const promotions = db
    .prepare(
      `SELECT pr.*, sp.business_name AS sellerBusinessName, p.title AS productTitle
       FROM seller_promotions pr
       JOIN seller_profiles sp ON sp.user_id = pr.seller_id
       LEFT JOIN products p ON p.id = pr.product_id
       ORDER BY pr.created_at DESC
       LIMIT 200`
    )
    .all();
  return res.json({ promotions });
});

adminRouter.patch('/promotions/:id/review', (req: Request, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid promotion ID.' });
  const status = sanitizeText(req.body?.status, 30);
  const adminNote = sanitizeText(req.body?.adminNote, 400);
  if (!['Published', 'Rejected', 'Unpublished'].includes(status)) {
    return res.status(400).json({ error: 'Invalid promotion status.' });
  }
  const upd = db
    .prepare(
      `UPDATE seller_promotions SET status = ?, admin_note = ?, updated_at = datetime('now') WHERE id = ?`
    )
    .run(status, adminNote || null, id);
  if (upd.changes === 0) return res.status(404).json({ error: 'Promotion not found.' });
  logAdminAction(req, {
    category: 'promotions',
    actionType: 'homepage_promotion_review',
    targetType: 'seller_promotion',
    targetId: id,
    summary: `Set seller homepage promotion #${id} to ${status}`,
    details: adminNote,
  });
  return res.json({ message: `Promotion updated to ${status}.` });
});

adminRouter.get('/orders', (req: Request, res: Response) => {
  const ref = sanitizeText(req.query.ref, 60);
  let sql = `
    SELECT o.id, o.order_reference AS orderReference, o.buyer_name AS buyerName, o.buyer_email AS buyerEmail,
           o.total_amount AS totalAmount, o.order_status AS orderStatus, o.fulfillment_method AS fulfillmentMethod,
           o.courier_name AS courierName, o.waybill_number AS waybillNumber,
           o.created_at AS createdAt, sp.business_name AS sellerBusinessName,
           p.status AS paymentStatus, p.payment_gateway AS paymentGateway,
           p.paystack_reference AS paystackReference, p.platform_fee_amount AS platformFeeAmount,
           p.seller_payout_amount AS sellerPayoutAmount,
           p.amount_reported AS amountReported, p.amount_confirmed AS amountConfirmed,
           p.transaction_reference AS transactionReference,
           p.escrow_status AS escrowStatus, p.escrow_released_at AS escrowReleasedAt
    FROM orders o
    JOIN seller_profiles sp ON sp.user_id = o.seller_id
    LEFT JOIN payments p ON p.order_id = o.id
  `;
  const params: any[] = [];
  if (ref) {
    sql += ` WHERE o.order_reference LIKE ?`;
    params.push(`%${ref}%`);
  }
  sql += ` ORDER BY o.created_at DESC LIMIT 100`;
  const orders = db.prepare(sql).all(...params);
  return res.json({ orders });
});

adminRouter.get('/refunds', (_req: Request, res: Response) => {
  return res.json({ refunds: buildRefundsData() });
});

adminRouter.post('/refunds/:refundId/decide', async (req: Request, res: Response) => {
  const admin = req.authUser!;
  const refundId = parsePositiveIntId(req.params.refundId);
  if (!refundId) {
    return res.status(400).json({ error: 'Invalid refund request ID.' });
  }

  const decision = sanitizeText(req.body?.decision, 30);
  const adminDecisionNote = sanitizeText(req.body?.adminDecisionNote, 800);
  const manualRefundReference = sanitizeText(req.body?.manualRefundReference, 100);

  if (!['mark_review', 'approve', 'reject', 'complete_manual'].includes(decision)) {
    return res.status(400).json({ error: 'Invalid admin refund decision.' });
  }
  if ((decision === 'approve' || decision === 'reject') && adminDecisionNote.length < 10) {
    return res.status(400).json({
      error: 'Please enter an Administrator decision note (at least 10 characters) for audit records.',
    });
  }

  const row = db
    .prepare(
      `SELECT rr.*, p.payment_gateway, p.paystack_reference, p.amount_confirmed, p.status AS payment_status,
              u_b.email AS buyer_email, u_b.full_name AS buyer_name,
              u_s.email AS seller_email, sp.business_name
       FROM refund_requests rr
       JOIN payments p ON p.id = rr.payment_id
       JOIN users u_b ON u_b.id = rr.buyer_id
       JOIN users u_s ON u_s.id = rr.seller_id
       JOIN seller_profiles sp ON sp.user_id = rr.seller_id
       WHERE rr.id = ?`
    )
    .get(refundId) as Record<string, any> | undefined;

  if (!row) {
    return res.status(404).json({ error: 'Refund request not found.' });
  }
  if (['Refunded', 'Cancelled', 'Admin Rejected'].includes(row.stage)) {
    return res.status(400).json({
      error: `This refund request is already finalized at stage "${row.stage}".`,
    });
  }

  const baseUrl = getAppBaseUrl(req);

  if (decision === 'mark_review') {
    db.transaction(() => {
      db.prepare(
        `UPDATE refund_requests SET stage = 'Under Admin Review', admin_decision_note = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(adminDecisionNote || 'Escalated to Administrator review.', refundId);
      db.prepare(
        `INSERT INTO refund_events (refund_request_id, stage, actor_user_id, actor_role, note)
         VALUES (?, 'Under Admin Review', ?, 'admin', ?)`
      ).run(refundId, admin.id, adminDecisionNote || 'Administrator opened review.');
    })();
    logAdminAction(req, {
      category: 'refunds',
      actionType: 'refund_mark_review',
      targetType: 'refund_request',
      targetId: refundId,
      summary: `Opened admin review on refund for ${row.order_reference}`,
      details: adminDecisionNote,
    });
    return res.json({ message: 'Refund moved to Under Admin Review.', stage: 'Under Admin Review' });
  }

  if (decision === 'reject') {
    const restoredPaymentStatus =
      row.amount_confirmed !== null && Number(row.amount_confirmed) > 0
        ? 'Payment Confirmed'
        : 'Payment Reported — Awaiting Seller Verification';

    db.transaction(() => {
      db.prepare(
        `UPDATE refund_requests
         SET stage = 'Admin Rejected', admin_decision_note = ?, admin_decided_by = ?, admin_decided_at = datetime('now'),
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(adminDecisionNote, admin.id, refundId);

      db.prepare(
        `INSERT INTO refund_events (refund_request_id, stage, actor_user_id, actor_role, note)
         VALUES (?, 'Admin Rejected', ?, 'admin', ?)`
      ).run(refundId, admin.id, adminDecisionNote);

      const orderState = db
        .prepare(`SELECT order_status FROM orders WHERE id = ?`)
        .get(row.order_id) as { order_status: string } | undefined;
      const restoredEscrowStatus =
        orderState?.order_status === 'Completed'
          ? 'Released on Delivery PIN'
          : row.amount_confirmed !== null && Number(row.amount_confirmed) > 0
            ? 'Held Pending Handover PIN'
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
         VALUES (?, 'Admin Rejected Refund Claim', ?, ?, ?)`
      ).run(row.payment_id, restoredPaymentStatus, admin.id, adminDecisionNote);

      createNotification({
        userId: row.buyer_id,
        title: `Refund Claim Closed: ${row.order_reference}`,
        message: `Administrator reviewed and declined your refund request for ${row.order_reference}: ${adminDecisionNote}`,
        link: `/buyer-dashboard/orders/${row.order_id}`,
        type: 'refund_rejected',
      });

      createNotification({
        userId: row.seller_id,
        title: `Refund Claim Rejected by Admin: ${row.order_reference}`,
        message: `Admin rejected the refund claim on ${row.order_reference}. Payment status restored.`,
        link: `/seller-dashboard?tab=orders`,
        type: 'refund_rejected',
      });

      recordActivityLog({
        actorUserId: admin.id,
        actorEmail: admin.email,
        actorRole: 'admin',
        eventType: 'admin_refund_rejected',
        summary: `Admin rejected refund for ${row.order_reference} (GHS ${Number(row.amount_requested).toFixed(2)})`,
        details: adminDecisionNote,
      });
    })();

    await sendTransactionalEmail({
      toEmail: row.buyer_email,
      toName: row.buyer_name,
      subject: `Refund Review Update for Order ${row.order_reference}`,
      eventType: 'buyer_refund_rejected',
      headline: `Refund Claim Declined: ${row.order_reference}`,
      bodyHtml: `
        <p>Hello ${escapeHtml(row.buyer_name)},</p>
        <p>An AIDOOMART Administrator completed review of your refund claim for order <strong>${escapeHtml(
          row.order_reference
        )}</strong>.</p>
        <p><strong>Outcome:</strong> Declined</p>
        <p><strong>Administrator Reasoning:</strong> ${escapeHtml(adminDecisionNote)}</p>
      `,
      ctaLabel: 'View Order Details',
      ctaUrl: `${baseUrl}/buyer-dashboard/orders/${row.order_id}`,
    }).catch(() => {});

    logAdminAction(req, {
      category: 'refunds',
      actionType: 'refund_rejected',
      targetType: 'refund_request',
      targetId: refundId,
      summary: `Rejected refund claim for ${row.order_reference} (GHS ${Number(row.amount_requested).toFixed(2)})`,
      details: adminDecisionNote,
    });
    return res.json({ message: 'Refund claim rejected and payment status restored.', stage: 'Admin Rejected' });
  }

  // Approve (or complete_manual)
  if (row.payment_gateway === 'paystack' && row.paystack_reference) {
    if (!isPaystackConfigured()) {
      return res.status(503).json({
        error: 'Online payment gateway is not configured on the server to process automatic refunds.',
      });
    }
    try {
      const psRefund = await createRefund({
        transactionReference: row.paystack_reference,
        amountGhs: Number(row.amount_requested),
        customerNote: `AIDOOMART Admin approved refund for ${row.order_reference}`,
        merchantNote: adminDecisionNote,
      });

      const isImmediateProcessed = psRefund.status === 'processed';
      const nextStage = isImmediateProcessed ? 'Refunded' : 'Processing Paystack Refund';
      const nextPaymentStatus = isImmediateProcessed ? 'Refunded' : 'Refund Pending';

      db.transaction(() => {
        db.prepare(
          `UPDATE refund_requests
           SET stage = ?, admin_decision_note = ?, admin_decided_by = ?, admin_decided_at = datetime('now'),
               paystack_refund_id = ?, paystack_refund_status = ?,
               refunded_at = CASE WHEN ? = 'Refunded' THEN datetime('now') ELSE refunded_at END,
               updated_at = datetime('now')
           WHERE id = ?`
        ).run(
          nextStage,
          adminDecisionNote,
          admin.id,
          String(psRefund.id || ''),
          psRefund.status,
          nextStage,
          refundId
        );

        db.prepare(
          `INSERT INTO refund_events (refund_request_id, stage, actor_user_id, actor_role, note)
           VALUES (?, 'Admin Approved', ?, 'admin', ?)`
        ).run(refundId, admin.id, adminDecisionNote);

        db.prepare(
          `INSERT INTO refund_events (refund_request_id, stage, actor_user_id, actor_role, note)
           VALUES (?, ?, ?, 'system', ?)`
        ).run(
          refundId,
          nextStage,
          admin.id,
          `Online refund executed (ID: ${psRefund.id || 'pending'}, Status: ${psRefund.status}).`
        );

        db.prepare(
          `UPDATE payments
           SET status = ?,
               escrow_status = CASE WHEN ? = 'Refunded' THEN 'Refunded' ELSE 'Disputed / Frozen' END,
               paystack_refund_id = ?,
               verified_by_id = ?,
               verified_at = datetime('now'),
               updated_at = datetime('now')
           WHERE id = ?`
        ).run(nextPaymentStatus, nextPaymentStatus, String(psRefund.id || ''), admin.id, row.payment_id);

        db.prepare(
          `INSERT INTO payment_history (payment_id, action, status, actor_user_id, notes)
           VALUES (?, 'Admin Approved Online Refund', ?, ?, ?)`
        ).run(row.payment_id, nextPaymentStatus, admin.id, `${adminDecisionNote} (Gateway: ${psRefund.status})`);

        createNotification({
          userId: row.buyer_id,
          title: `Refund ${isImmediateProcessed ? 'Completed' : 'Approved'}: ${row.order_reference}`,
          message: `Administrator approved your online refund of GHS ${Number(row.amount_requested).toFixed(2)}.`,
          link: `/buyer-dashboard/orders/${row.order_id}`,
          type: 'refund_update',
        });

        createNotification({
          userId: row.seller_id,
          title: `Admin Approved Refund: ${row.order_reference}`,
          message: `Administrator approved refund of GHS ${Number(row.amount_requested).toFixed(2)}: ${adminDecisionNote}`,
          link: `/seller-dashboard?tab=orders`,
          type: 'refund_update',
        });

        recordActivityLog({
          actorUserId: admin.id,
          actorEmail: admin.email,
          actorRole: 'admin',
          eventType: 'admin_refund_approved_online',
          summary: `Admin executed online refund for ${row.order_reference} (GHS ${Number(row.amount_requested).toFixed(2)})`,
          details: `Status: ${psRefund.status} | ${adminDecisionNote}`,
        });
      })();

      await sendTransactionalEmail({
        toEmail: row.buyer_email,
        toName: row.buyer_name,
        subject: `Refund Approved by Administrator — ${row.order_reference}`,
        eventType: 'buyer_admin_refund_approved',
        headline: `Refund Approved: ${row.order_reference}`,
        bodyHtml: `
          <p>Hello ${escapeHtml(row.buyer_name)},</p>
          <p>An AIDOOMART Administrator approved your refund for order <strong>${escapeHtml(
            row.order_reference
          )}</strong> (<strong>GHS ${Number(row.amount_requested).toFixed(2)}</strong>) back to your original payment method.</p>
          <p><strong>Status:</strong> ${escapeHtml(isImmediateProcessed ? 'Refunded' : 'Processing Online Refund')}</p>
          <p><strong>Administrator Note:</strong> ${escapeHtml(adminDecisionNote)}</p>
        `,
        ctaLabel: 'View Order Details',
        ctaUrl: `${baseUrl}/buyer-dashboard/orders/${row.order_id}`,
      }).catch(() => {});

      logAdminAction(req, {
        category: 'refunds',
        actionType: 'refund_approved_online',
        targetType: 'refund_request',
        targetId: refundId,
        summary: `Approved online refund for ${row.order_reference} (GHS ${Number(row.amount_requested).toFixed(2)})`,
        details: `${nextStage} | ${adminDecisionNote}`,
      });
      return res.json({
        message: isImmediateProcessed
          ? 'Refund approved by Admin and settled automatically.'
          : 'Refund approved by Admin and queued for automated settlement.',
        stage: nextStage,
      });
    } catch (err: any) {
      return res.status(502).json({
        error: err?.message || 'Online refund request failed.',
      });
    }
  }

  // Manual order approval / completion
  const hasRef = manualRefundReference.length >= 4;
  const nextStage = decision === 'complete_manual' || hasRef ? 'Refunded' : 'Admin Approved';
  const nextPayStatus = nextStage === 'Refunded' ? 'Refunded' : 'Refund Pending';

  db.transaction(() => {
    db.prepare(
      `UPDATE refund_requests
       SET stage = ?, admin_decision_note = ?, admin_decided_by = ?, admin_decided_at = datetime('now'),
           refunded_at = CASE WHEN ? = 'Refunded' THEN datetime('now') ELSE refunded_at END,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      nextStage,
      [adminDecisionNote, hasRef ? `Return Ref: ${manualRefundReference}` : ''].filter(Boolean).join(' | '),
      admin.id,
      nextStage,
      refundId
    );

    db.prepare(
      `INSERT INTO refund_events (refund_request_id, stage, actor_user_id, actor_role, note)
       VALUES (?, ?, ?, 'admin', ?)`
    ).run(
      refundId,
      nextStage,
      admin.id,
      hasRef ? `${adminDecisionNote} (Transfer Ref: ${manualRefundReference})` : adminDecisionNote
    );

    db.prepare(
      `UPDATE payments
       SET status = ?,
           escrow_status = CASE WHEN ? = 'Refunded' THEN 'Refunded' ELSE 'Disputed / Frozen' END,
           verified_by_id = ?,
           verified_at = datetime('now'),
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(nextPayStatus, nextPayStatus, admin.id, row.payment_id);

    db.prepare(
      `INSERT INTO payment_history (payment_id, action, status, actor_user_id, notes)
       VALUES (?, 'Admin Refund Ruling', ?, ?, ?)`
    ).run(row.payment_id, nextPayStatus, admin.id, adminDecisionNote);

    createNotification({
      userId: row.buyer_id,
      title: `Refund ${nextStage}: ${row.order_reference}`,
      message: `Administrator ruling on ${row.order_reference}: ${nextStage}.`,
      link: `/buyer-dashboard/orders/${row.order_id}`,
      type: 'refund_update',
    });

    createNotification({
      userId: row.seller_id,
      title: `Admin Refund Decision: ${row.order_reference}`,
      message: `Administrator marked refund for ${row.order_reference} as ${nextStage}: ${adminDecisionNote}`,
      link: `/seller-dashboard?tab=orders`,
      type: 'refund_update',
    });
  })();

  logAdminAction(req, {
    category: 'refunds',
    actionType: `refund_${decision}`,
    targetType: 'refund_request',
    targetId: refundId,
    summary: `Refund ruling for ${row.order_reference}: ${nextStage} (GHS ${Number(row.amount_requested).toFixed(2)})`,
    details: adminDecisionNote,
  });

  return res.json({ message: `Refund updated to ${nextStage}.`, stage: nextStage });
});

adminRouter.get('/complaints', (_req: Request, res: Response) => {
  const complaints = db
    .prepare(
      `SELECT c.id, c.order_id AS orderId, o.order_reference AS orderReference,
              c.reporter_id AS reporterId, u.full_name AS reporterName, u.role AS reporterRole,
              sp_rep.business_name AS reporterBusinessName,
              c.target_seller_id AS targetSellerId, sp.business_name AS targetSellerName,
              c.subject, c.message, c.status, c.seller_response AS sellerResponse,
              c.admin_notes AS adminNotes, c.created_at AS createdAt, c.updated_at AS updatedAt
       FROM complaints c
       JOIN users u ON u.id = c.reporter_id
       LEFT JOIN seller_profiles sp_rep ON sp_rep.user_id = c.reporter_id
       LEFT JOIN orders o ON o.id = c.order_id
       LEFT JOIN seller_profiles sp ON sp.user_id = c.target_seller_id
       ORDER BY c.created_at DESC
       LIMIT 200`
    )
    .all();
  return res.json({ complaints });
});

adminRouter.patch('/complaints/:id', (req: Request, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid complaint ID.' });
  const status = sanitizeText(req.body?.status, 30);
  const adminNotes = sanitizeText(req.body?.adminNotes, 1000);
  if (!['Open', 'Under Review', 'Resolved', 'Closed'].includes(status)) {
    return res.status(400).json({ error: 'Invalid complaint status.' });
  }
  const upd = db
    .prepare(
      `UPDATE complaints SET status = ?, admin_notes = ?, updated_at = datetime('now') WHERE id = ?`
    )
    .run(status, adminNotes || null, id);
  if (upd.changes === 0) return res.status(404).json({ error: 'Complaint not found.' });
  logAdminAction(req, {
    category: 'complaints',
    actionType: 'complaint_updated',
    targetType: 'complaint',
    targetId: id,
    summary: `Updated complaint #${id} status to ${status}`,
    details: adminNotes,
  });
  return res.json({ message: 'Complaint record updated.' });
});

adminRouter.get('/content', (_req: Request, res: Response) => {
  const faqs = db
    .prepare(
      `SELECT id, category, question, answer, sort_order AS sortOrder, is_published AS isPublished,
              created_at AS createdAt, updated_at AS updatedAt
       FROM faq_entries
       ORDER BY sort_order ASC, id ASC`
    )
    .all()
    .map((row: any) => ({ ...row, isPublished: Boolean(row.isPublished) }));

  const contactSubmissions = db
    .prepare(
      `SELECT id, name, email, phone, subject, message, status, admin_notes AS adminNotes,
              created_at AS createdAt, updated_at AS updatedAt
       FROM contact_submissions
       ORDER BY CASE status WHEN 'New' THEN 1 WHEN 'In Progress' THEN 2 ELSE 3 END, id DESC
       LIMIT 100`
    )
    .all();

  const reviewsModeration = db
    .prepare(
      `SELECT r.id, r.product_id AS productId, p.title AS productTitle,
              sp.business_name AS sellerBusinessName,
              u.full_name AS buyerName, r.rating, r.comment, r.seller_response AS sellerResponse,
              COALESCE(r.is_public_hidden, 0) AS isPublicHidden,
              COALESCE(r.admin_moderation_note, '') AS adminModerationNote,
              r.created_at AS createdAt,
              (SELECT COUNT(*) FROM review_reports rr WHERE rr.review_id = r.id AND rr.status = 'Open') AS openReportCount,
              (SELECT GROUP_CONCAT(DISTINCT rr.reason) FROM review_reports rr WHERE rr.review_id = r.id AND rr.status = 'Open') AS reportReasons
       FROM reviews r
       JOIN users u ON u.id = r.buyer_id
       JOIN products p ON p.id = r.product_id
       JOIN seller_profiles sp ON sp.user_id = p.seller_id
       ORDER BY openReportCount DESC, r.created_at DESC, r.id DESC
       LIMIT 100`
    )
    .all()
    .map((r: any) => ({
      ...r,
      isPublicHidden: Boolean(r.isPublicHidden),
      openReportCount: Number(r.openReportCount || 0),
      reportReasons: r.reportReasons ? String(r.reportReasons) : '',
    }));

  const customDocs = db
    .prepare(`SELECT slug, title, subtitle, sections_json AS sectionsJson, updated_at AS updatedAt FROM cms_documents`)
    .all() as Array<{ slug: string; title: string; subtitle: string; sectionsJson: string; updatedAt: string }>;
  const customMap = new Map(customDocs.map((d) => [d.slug, d]));

  const policies = Object.values(DEFAULT_POLICIES).map((def) => {
    const custom = customMap.get(def.slug);
    let sections = def.sections;
    if (custom) {
      try {
        const parsed = JSON.parse(custom.sectionsJson || '[]');
        if (Array.isArray(parsed) && parsed.length > 0) sections = parsed;
      } catch {
        sections = def.sections;
      }
    }
    return {
      slug: def.slug,
      title: custom?.title || def.title,
      subtitle: custom?.subtitle || def.subtitle,
      lastUpdated: custom?.updatedAt ? custom.updatedAt.slice(0, 10) : def.lastUpdated,
      isCustomized: Boolean(custom),
      sections,
    };
  });

  const siteInfo = {
    contactName: getPlatformSetting('support_contact_name', 'Michael Aidoo') || 'Michael Aidoo',
    email: getPlatformSetting('support_email', SINGLE_ADMIN_EMAIL) || SINGLE_ADMIN_EMAIL,
    phone: getPlatformSetting('support_phone', '0205283752') || '0205283752',
    whatsappDisplay: getPlatformSetting('support_whatsapp', '+233205283752') || '+233205283752',
    supportHours:
      getPlatformSetting('support_hours', 'Monday – Saturday, 8:00 AM – 6:00 PM GMT') ||
      'Monday – Saturday, 8:00 AM – 6:00 PM GMT',
    operatingRegion:
      getPlatformSetting('operating_region', 'Ghana (Online Multi-Vendor Marketplace)') ||
      'Ghana (Online Multi-Vendor Marketplace)',
    publicGatewayNotice:
      getPlatformSetting(
        'public_gateway_notice',
        'Online Mobile Money (MTN MoMo, Telecel Cash, AT Money) and Card checkout is supported where active payment gateway settlement is enabled.'
      ) || '',
  };

  return res.json({
    faqs,
    contactSubmissions,
    reviewsModeration,
    policies,
    siteInfo,
  });
});

adminRouter.post('/faqs', (req: Request, res: Response) => {
  const category = sanitizeText(req.body?.category, 20).toLowerCase();
  const question = sanitizeText(req.body?.question, 300);
  const answer = sanitizeText(req.body?.answer, 2500);
  const sortOrder = Number.isFinite(Number(req.body?.sortOrder)) ? Math.round(Number(req.body.sortOrder)) : 100;
  const isPublished = req.body?.isPublished === false ? 0 : 1;

  if (!['buyer', 'seller', 'payment'].includes(category)) {
    return res.status(400).json({ error: 'FAQ category must be buyer, seller, or payment.' });
  }
  if (question.length < 5 || answer.length < 10) {
    return res.status(400).json({ error: 'Enter both a clear question (min 5 chars) and answer (min 10 chars).' });
  }

  const ins = db
    .prepare(
      `INSERT INTO faq_entries (category, question, answer, sort_order, is_published)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(category, question, answer, sortOrder, isPublished);

  logAdminAction(req, {
    category: 'content',
    actionType: 'faq_created',
    targetType: 'faq',
    targetId: Number(ins.lastInsertRowid),
    summary: `Added FAQ entry (${category}): "${question}"`,
  });
  return res.status(201).json({ id: Number(ins.lastInsertRowid), message: 'FAQ entry added.' });
});

adminRouter.patch('/faqs/:id', (req: Request, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid FAQ ID.' });

  const existing = db.prepare(`SELECT * FROM faq_entries WHERE id = ?`).get(id) as Record<string, any> | undefined;
  if (!existing) return res.status(404).json({ error: 'FAQ entry not found.' });

  const category = req.body?.category !== undefined ? sanitizeText(req.body.category, 20).toLowerCase() : existing.category;
  const question = req.body?.question !== undefined ? sanitizeText(req.body.question, 300) : existing.question;
  const answer = req.body?.answer !== undefined ? sanitizeText(req.body.answer, 2500) : existing.answer;
  const sortOrder =
    req.body?.sortOrder !== undefined && Number.isFinite(Number(req.body.sortOrder))
      ? Math.round(Number(req.body.sortOrder))
      : Number(existing.sort_order);
  const isPublished =
    typeof req.body?.isPublished === 'boolean' ? (req.body.isPublished ? 1 : 0) : Number(existing.is_published);

  if (!['buyer', 'seller', 'payment'].includes(category)) {
    return res.status(400).json({ error: 'Invalid FAQ category.' });
  }
  if (question.length < 5 || answer.length < 10) {
    return res.status(400).json({ error: 'Question and answer cannot be empty.' });
  }

  db.prepare(
    `UPDATE faq_entries
     SET category = ?, question = ?, answer = ?, sort_order = ?, is_published = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(category, question, answer, sortOrder, isPublished, id);

  logAdminAction(req, {
    category: 'content',
    actionType: 'faq_updated',
    targetType: 'faq',
    targetId: id,
    summary: `Updated FAQ entry #${id} (${category}): "${question}"`,
  });
  return res.json({ message: 'FAQ entry updated.' });
});

adminRouter.delete('/faqs/:id', (req: Request, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid FAQ ID.' });
  const del = db.prepare(`DELETE FROM faq_entries WHERE id = ?`).run(id);
  if (del.changes === 0) return res.status(404).json({ error: 'FAQ entry not found.' });
  logAdminAction(req, {
    category: 'content',
    actionType: 'faq_deleted',
    targetType: 'faq',
    targetId: id,
    summary: `Deleted FAQ entry #${id}`,
  });
  return res.json({ message: 'FAQ entry deleted.' });
});

adminRouter.patch('/contact-submissions/:id', (req: Request, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid contact submission ID.' });
  const status = sanitizeText(req.body?.status, 30);
  const adminNotes = sanitizeText(req.body?.adminNotes, 1000);
  if (!['New', 'In Progress', 'Resolved'].includes(status)) {
    return res.status(400).json({ error: 'Invalid contact submission status.' });
  }

  const upd = db
    .prepare(
      `UPDATE contact_submissions SET status = ?, admin_notes = ?, updated_at = datetime('now') WHERE id = ?`
    )
    .run(status, adminNotes, id);
  if (upd.changes === 0) return res.status(404).json({ error: 'Contact inquiry not found.' });
  logAdminAction(req, {
    category: 'content',
    actionType: 'contact_submission_updated',
    targetType: 'contact_submission',
    targetId: id,
    summary: `Updated contact inquiry #${id} to ${status}`,
    details: adminNotes,
  });
  return res.json({ message: `Inquiry updated to ${status}.` });
});

adminRouter.patch('/reviews/:id/visibility', (req: Request, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid review ID.' });
  const isPublicHidden = req.body?.isPublicHidden ? 1 : 0;
  const note = sanitizeText(req.body?.adminModerationNote, 400);

  const upd = db
    .prepare(`UPDATE reviews SET is_public_hidden = ?, admin_moderation_note = ? WHERE id = ?`)
    .run(isPublicHidden, note, id);
  if (upd.changes === 0) return res.status(404).json({ error: 'Review not found.' });

  db.prepare(`UPDATE review_reports SET status = 'Reviewed' WHERE review_id = ? AND status = 'Open'`).run(id);

  recordActivityLog({
    actorUserId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    actorRole: 'admin',
    eventType: 'admin_review_moderation',
    summary: `${isPublicHidden ? 'Hidden' : 'Restored'} customer review #${id} from public display`,
    details: note || 'Public Customer Feedback moderation',
  });

  logAdminAction(req, {
    category: 'content',
    actionType: 'review_visibility_changed',
    targetType: 'review',
    targetId: id,
    summary: `${isPublicHidden ? 'Hidden' : 'Restored'} customer review #${id}`,
    details: note,
  });

  return res.json({
    message: isPublicHidden ? 'Review hidden from public pages.' : 'Review restored to public pages.',
    isPublicHidden: Boolean(isPublicHidden),
  });
});

adminRouter.put('/site-info', (req: Request, res: Response) => {
  const contactName = sanitizeText(req.body?.contactName, 80);
  const email = sanitizeText(req.body?.email, 160).toLowerCase();
  const phone = sanitizeText(req.body?.phone, 32);
  const whatsappDisplay = sanitizeText(req.body?.whatsappDisplay, 32);
  const supportHours = sanitizeText(req.body?.supportHours, 120);
  const operatingRegion = sanitizeText(req.body?.operatingRegion, 120);
  const publicGatewayNotice = sanitizeText(req.body?.publicGatewayNotice, 400);

  if (contactName.length < 2) {
    return res.status(400).json({ error: 'Support contact name is required.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return res.status(400).json({ error: 'Enter a valid support email address.' });
  }
  if (phone.length < 6) {
    return res.status(400).json({ error: 'Enter a valid support phone number.' });
  }

  setPlatformSettingValue('support_contact_name', contactName);
  setPlatformSettingValue('support_email', email);
  setPlatformSettingValue('support_phone', phone);
  setPlatformSettingValue('support_whatsapp', whatsappDisplay || phone);
  setPlatformSettingValue('support_hours', supportHours);
  setPlatformSettingValue('operating_region', operatingRegion);
  setPlatformSettingValue('public_gateway_notice', publicGatewayNotice);

  logAdminAction(req, {
    category: 'content',
    actionType: 'site_info_updated',
    targetType: 'platform_settings',
    summary: `Updated public support & contact details (${email})`,
  });
  return res.json({ message: 'Public support & contact details updated.' });
});

adminRouter.put('/policies/:slug', (req: Request, res: Response) => {
  const slug = sanitizeText(req.params.slug, 40).toLowerCase();
  const def = DEFAULT_POLICIES[slug];
  if (!def) {
    return res.status(404).json({ error: 'Invalid policy document slug.' });
  }

  const title = sanitizeText(req.body?.title, 120) || def.title;
  const subtitle = sanitizeText(req.body?.subtitle, 300) || def.subtitle;
  const rawSections = Array.isArray(req.body?.sections) ? req.body.sections : [];

  const cleanSections = rawSections
    .slice(0, 40)
    .map((sec: any) => ({
      heading: sanitizeText(sec?.heading, 180),
      paragraphs: Array.isArray(sec?.paragraphs)
        ? sec.paragraphs.map((p: any) => sanitizeText(p, 2000)).filter(Boolean).slice(0, 15)
        : [],
      bullets: Array.isArray(sec?.bullets)
        ? sec.bullets.map((b: any) => sanitizeText(b, 500)).filter(Boolean).slice(0, 20)
        : undefined,
    }))
    .filter((s: any) => s.heading && (s.paragraphs.length > 0 || (s.bullets && s.bullets.length > 0)));

  if (cleanSections.length === 0) {
    return res.status(400).json({ error: 'Policy document must contain at least one section with text.' });
  }

  db.prepare(
    `INSERT INTO cms_documents (slug, title, subtitle, sections_json, updated_by_user_id, updated_at)
     VALUES (?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(slug) DO UPDATE SET
       title = excluded.title,
       subtitle = excluded.subtitle,
       sections_json = excluded.sections_json,
       updated_by_user_id = excluded.updated_by_user_id,
       updated_at = datetime('now')`
  ).run(slug, title, subtitle, JSON.stringify(cleanSections), req.authUser!.id);

  logAdminAction(req, {
    category: 'content',
    actionType: 'policy_updated',
    targetType: 'policy',
    targetId: slug,
    summary: `Updated policy document "${title}"`,
  });
  return res.json({ message: `${title} saved and published.` });
});

adminRouter.delete('/policies/:slug', (req: Request, res: Response) => {
  const slug = sanitizeText(req.params.slug, 40).toLowerCase();
  if (!DEFAULT_POLICIES[slug]) {
    return res.status(404).json({ error: 'Invalid policy document slug.' });
  }
  db.prepare(`DELETE FROM cms_documents WHERE slug = ?`).run(slug);
  logAdminAction(req, {
    category: 'content',
    actionType: 'policy_reset',
    targetType: 'policy',
    targetId: slug,
    summary: `Reset policy document "${slug}" to default wording`,
  });
  return res.json({ message: 'Policy reset to default compliance wording.' });
});

