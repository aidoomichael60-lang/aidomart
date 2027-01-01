import { db } from './db.ts';
import { sanitizeText } from './security.ts';

export type PromoEffectiveStatus = 'Scheduled' | 'Active' | 'Expired' | 'Deactivated';

export function computePromotionStatus(row: {
  starts_at: string;
  expires_at: string;
  manually_ended: number;
}): PromoEffectiveStatus {
  if (row.manually_ended) return 'Deactivated';
  const now = Date.now();
  const starts = new Date(row.starts_at).getTime();
  const expires = new Date(row.expires_at).getTime();
  if (Number.isFinite(starts) && now < starts) return 'Scheduled';
  if (Number.isFinite(expires) && now >= expires) return 'Expired';
  return 'Active';
}

export interface QuantityTier {
  minQty: number;
  discountPercent: number;
}

export function sanitizeQuantityTiersInput(raw: unknown): QuantityTier[] {
  if (!Array.isArray(raw)) return [];
  const map = new Map<number, number>();
  for (const entry of raw) {
    const minQty = Math.floor(Number((entry as any)?.minQty));
    const discountPercent = Number(Number((entry as any)?.discountPercent).toFixed(2));
    if (
      Number.isInteger(minQty) &&
      minQty >= 2 &&
      minQty <= 500 &&
      Number.isFinite(discountPercent) &&
      discountPercent >= 1 &&
      discountPercent <= 80
    ) {
      map.set(minQty, discountPercent);
    }
  }
  return Array.from(map.entries())
    .sort((a, b) => a[0] - b[0])
    .slice(0, 3)
    .map(([minQty, discountPercent]) => ({ minQty, discountPercent }));
}

export function parseQuantityTiersJson(rawJson: unknown): QuantityTier[] {
  try {
    return sanitizeQuantityTiersInput(JSON.parse(String(rawJson || '[]')));
  } catch {
    return [];
  }
}

export interface CartItemInput {
  productId: number;
  quantity: number;
  selectedVariation?: string;
}

export interface EvaluatedCartItem {
  productId: number;
  sellerId: number;
  sellerEmail: string;
  sellerBusinessName: string;
  title: string;
  image: string | null;
  selectedVariation: string;
  quantity: number;
  unitPrice: number;
  originalLineTotal: number;
  promoCodeId: number | null;
  appliedPromoCode: string | null;
  appliedPromoTitle: string | null;
  discountSource: 'promo' | 'auto_sale' | 'platform_campaign' | 'quantity_tier' | null;
  discountPercent: number;
  discountAmount: number;
  finalLineTotal: number;
}

export interface AppliedPromoSummary {
  promoCodeId: number;
  code: string;
  title: string;
  campaignType: string;
  discountPercent: number;
  firstTimeOnly: boolean;
  isAutomatic: boolean;
  discountSource?: 'promo' | 'auto_sale' | 'platform_campaign';
  appliesTo: 'all' | 'selected';
  sellerId: number;
  sellerBusinessName: string;
  affectedProductIds: number[];
  totalDiscount: number;
  minOrderAmount?: number;
  maxDiscountAmount?: number;
}

export interface CartPromoEvaluation {
  items: EvaluatedCartItem[];
  appliedPromos: AppliedPromoSummary[];
  subtotalAmount: number;
  totalDiscountAmount: number;
  finalTotalAmount: number;
}

export function normalizePromoCodesInput(rawCodes: unknown, singleCode?: unknown): string[] {
  const list: string[] = [];
  if (Array.isArray(rawCodes)) {
    for (const c of rawCodes) {
      const cleaned = sanitizeText(c, 40).toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (cleaned && !list.includes(cleaned)) {
        list.push(cleaned);
      }
    }
  }
  if (singleCode !== undefined) {
    const cleaned = sanitizeText(singleCode, 40).toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (cleaned && !list.includes(cleaned)) {
      list.push(cleaned);
    }
  }
  return list.slice(0, 10);
}

interface BuyerPromoStats {
  buyerId: number;
  role: string;
  accountAgeDays: number;
  priorPlatformOrders: number;
  priorSellerOrderIds: Set<number>;
  priorPromoRedemptionIds: Set<number>;
}

function parseSqlTimestampMs(raw: string | null | undefined): number {
  if (!raw) return NaN;
  const s = String(raw).trim();
  if (!s) return NaN;
  const normalized = s.includes('T') ? s : `${s.replace(' ', 'T')}Z`;
  return Date.parse(normalized);
}

function getBuyerPromoStats(buyerId: number | null | undefined): BuyerPromoStats | null {
  if (!buyerId || !Number.isInteger(buyerId) || buyerId <= 0) return null;
  const userRow = db
    .prepare(`SELECT id, role, created_at FROM users WHERE id = ?`)
    .get(buyerId) as { id: number; role: string; created_at: string } | undefined;
  if (!userRow) return null;

  const createdMs = parseSqlTimestampMs(userRow.created_at);
  const accountAgeDays = Number.isFinite(createdMs)
    ? Math.max(0, (Date.now() - createdMs) / (1000 * 60 * 60 * 24))
    : 99999;

  const orderCountRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM orders WHERE buyer_id = ? AND order_status != 'Cancelled'`)
    .get(buyerId) as { cnt: number };

  const sellerOrderRows = db
    .prepare(`SELECT DISTINCT seller_id FROM orders WHERE buyer_id = ? AND order_status != 'Cancelled'`)
    .all(buyerId) as Array<{ seller_id: number }>;

  const redemptionRows = db
    .prepare(
      `SELECT DISTINCT pr.promo_code_id
       FROM promo_redemptions pr
       JOIN orders o ON o.id = pr.order_id
       WHERE pr.buyer_id = ? AND o.order_status != 'Cancelled'`
    )
    .all(buyerId) as Array<{ promo_code_id: number }>;

  return {
    buyerId,
    role: String(userRow.role || 'buyer'),
    accountAgeDays,
    priorPlatformOrders: Number(orderCountRow?.cnt || 0),
    priorSellerOrderIds: new Set(sellerOrderRows.map((r) => Number(r.seller_id))),
    priorPromoRedemptionIds: new Set(redemptionRows.map((r) => Number(r.promo_code_id))),
  };
}

export interface PlatformCampaignRow {
  id: number;
  title: string;
  campaign_type: string;
  discount_percent: number;
  audience: 'new_buyers' | 'all_buyers';
  new_account_days: number;
  max_orders_per_buyer: number;
  min_order_amount: number;
  max_discount_amount: number;
  starts_at: string | null;
  expires_at: string | null;
  is_active: number;
}

export function computePlatformCampaignStatus(row: {
  starts_at?: string | null;
  expires_at?: string | null;
  is_active: number;
}): PromoEffectiveStatus {
  if (!row.is_active) return 'Deactivated';
  const now = Date.now();
  const starts = parseSqlTimestampMs(row.starts_at);
  const expires = parseSqlTimestampMs(row.expires_at);
  if (Number.isFinite(starts) && now < starts) return 'Scheduled';
  if (Number.isFinite(expires) && now >= expires) return 'Expired';
  return 'Active';
}

function getEligiblePlatformCampaigns(
  buyerStats: BuyerPromoStats | null,
  cartSubtotal?: number
): PlatformCampaignRow[] {
  const rows = db
    .prepare(
      `SELECT id, title, campaign_type, discount_percent, audience,
              new_account_days, max_orders_per_buyer,
              COALESCE(min_order_amount, 0) AS min_order_amount,
              COALESCE(max_discount_amount, 0) AS max_discount_amount,
              starts_at, expires_at, is_active
       FROM platform_campaigns
       WHERE is_active = 1 AND discount_percent > 0
       ORDER BY discount_percent DESC, id DESC`
    )
    .all() as PlatformCampaignRow[];

  return rows.filter((c) => {
    if (computePlatformCampaignStatus(c) !== 'Active') return false;
    if (c.audience === 'new_buyers') {
      if (!buyerStats || buyerStats.role !== 'buyer') return false;
      const maxDays = Number(c.new_account_days ?? 30);
      if (maxDays > 0 && buyerStats.accountAgeDays > maxDays) return false;
      const maxOrders = Number(c.max_orders_per_buyer ?? 1);
      if (maxOrders > 0 && buyerStats.priorPlatformOrders >= maxOrders) return false;
    }
    const minSpend = Number(c.min_order_amount || 0);
    if (cartSubtotal !== undefined && minSpend > 0 && cartSubtotal < minSpend) {
      return false;
    }
    return true;
  });
}

function applyMaxDiscountCap(items: EvaluatedCartItem[], maxCap: number): void {
  if (!Number.isFinite(maxCap) || maxCap <= 0 || items.length === 0) return;
  const totalDiscount = items.reduce((sum, it) => sum + it.discountAmount, 0);
  if (totalDiscount <= maxCap + 0.0001) return;

  const capRounded = Number(maxCap.toFixed(2));
  let allocated = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    let nextDiscount: number;
    if (i === items.length - 1) {
      nextDiscount = Number(Math.max(0, Math.min(it.originalLineTotal, capRounded - allocated)).toFixed(2));
    } else {
      const share = totalDiscount > 0 ? it.discountAmount / totalDiscount : 1 / items.length;
      nextDiscount = Number(Math.max(0, Math.min(it.originalLineTotal, capRounded * share)).toFixed(2));
      allocated = Number((allocated + nextDiscount).toFixed(2));
    }
    it.discountAmount = nextDiscount;
    it.finalLineTotal = Number(Math.max(0, it.originalLineTotal - nextDiscount).toFixed(2));
  }
}

export function evaluateCartPromotions(params: {
  items: CartItemInput[];
  promoCodes: string[];
  buyerId: number | null;
  requireStock?: boolean;
}): CartPromoEvaluation {
  const { items: rawItems, promoCodes, buyerId, requireStock = false } = params;

  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new Error('Your shopping cart is empty.');
  }

  const productTiersByIndex: QuantityTier[][] = [];
  const evaluatedItems: EvaluatedCartItem[] = [];
  for (const entry of rawItems) {
    const productId = Number(entry?.productId);
    const quantity = Number(entry?.quantity);
    const selectedVariation = sanitizeText(entry?.selectedVariation, 160);

    if (!Number.isInteger(productId) || productId <= 0 || !Number.isInteger(quantity) || quantity <= 0 || quantity > 999) {
      throw new Error('Invalid product quantity in cart.');
    }

    const product = db
      .prepare(
        `SELECT p.*, sp.application_status, sp.business_name, u.email AS seller_email, u.account_status AS seller_account_status
         FROM products p
         JOIN seller_profiles sp ON sp.user_id = p.seller_id
         JOIN users u ON u.id = p.seller_id
         WHERE p.id = ?`
      )
      .get(productId) as Record<string, any> | undefined;

    if (!product || !product.published || product.moderated_reason) {
      throw new Error('A selected product is no longer available.');
    }
    if (product.application_status !== 'Approved' || product.seller_account_status !== 'Active') {
      throw new Error(`Seller for "${product.title}" is not currently active.`);
    }
    if (requireStock && Number(product.stock) < quantity) {
      throw new Error(`Insufficient stock for "${product.title}". Available: ${product.stock}.`);
    }

    const unitPrice = Number(product.price);
    const originalLineTotal = Number((unitPrice * quantity).toFixed(2));
    const images = JSON.parse(product.images_json || '[]') as string[];
    productTiersByIndex.push(parseQuantityTiersJson(product.quantity_tiers_json));

    evaluatedItems.push({
      productId: Number(product.id),
      sellerId: Number(product.seller_id),
      sellerEmail: String(product.seller_email),
      sellerBusinessName: String(product.business_name),
      title: String(product.title),
      image: images[0] || null,
      selectedVariation,
      quantity,
      unitPrice,
      originalLineTotal,
      promoCodeId: null,
      appliedPromoCode: null,
      appliedPromoTitle: null,
      discountSource: null,
      discountPercent: 0,
      discountAmount: 0,
      finalLineTotal: originalLineTotal,
    });
  }

  const buyerStats = getBuyerPromoStats(buyerId);
  const cartSubtotalForChecks = Number(
    evaluatedItems.reduce((sum, it) => sum + it.originalLineTotal, 0).toFixed(2)
  );

  const validatedPromos: Array<{
    id: number;
    code: string;
    title: string;
    campaignType: string;
    discountPercent: number;
    sellerId: number;
    sellerBusinessName: string;
    appliesTo: 'all' | 'selected';
    firstTimeOnly: boolean;
    newAccountDays: number;
    minOrderAmount: number;
    maxDiscountAmount: number;
    isAutomatic: boolean;
    allowedProductIds: Set<number>;
    matchingItems: EvaluatedCartItem[];
  }> = [];

  // 1. Validate manually entered private promo codes (never accept internal AUTO-* codes)
  for (const code of promoCodes) {
    const promo = db
      .prepare(
        `SELECT pc.*, sp.business_name AS seller_business_name,
                sp.application_status AS seller_application_status,
                u.account_status AS seller_account_status
         FROM promo_codes pc
         LEFT JOIN seller_profiles sp ON sp.user_id = COALESCE(pc.seller_id, pc.created_by_user_id)
         LEFT JOIN users u ON u.id = COALESCE(pc.seller_id, pc.created_by_user_id)
         WHERE UPPER(pc.code) = ? AND COALESCE(pc.is_automatic, 0) = 0`
      )
      .get(code) as Record<string, any> | undefined;

    if (!promo) {
      throw new Error(`Promotional code "${code}" does not exist.`);
    }

    const effectiveStatus = computePromotionStatus({
      starts_at: promo.starts_at,
      expires_at: promo.expires_at,
      manually_ended: promo.manually_ended,
    });

    if (effectiveStatus === 'Deactivated') {
      throw new Error(`Promotional code "${promo.code}" has been deactivated by the seller.`);
    }
    if (effectiveStatus === 'Scheduled') {
      const startLabel = new Date(promo.starts_at).toLocaleString();
      throw new Error(`Promotional code "${promo.code}" is scheduled to start on ${startLabel} and is not active yet.`);
    }
    if (effectiveStatus === 'Expired') {
      throw new Error(`Promotional code "${promo.code}" has expired.`);
    }

    const promoSellerId = Number(promo.seller_id || promo.created_by_user_id);
    if (!Number.isFinite(promoSellerId) || promoSellerId <= 0) {
      throw new Error(`Promotional code "${promo.code}" is not configured for a valid seller.`);
    }
    if (promo.seller_application_status !== 'Approved' || promo.seller_account_status !== 'Active') {
      throw new Error(`Promotional code "${promo.code}" is not currently active.`);
    }

    const appliesTo = promo.applies_to === 'selected' ? 'selected' : 'all';
    const allowedProductIds = new Set<number>();
    if (appliesTo === 'selected') {
      const targetRows = db
        .prepare(`SELECT product_id FROM promo_code_products WHERE promo_code_id = ?`)
        .all(promo.id) as Array<{ product_id: number }>;
      for (const tr of targetRows) {
        allowedProductIds.add(Number(tr.product_id));
      }
    }

    const matchingItems = evaluatedItems.filter((item) => {
      if (item.sellerId !== promoSellerId) return false;
      if (appliesTo === 'selected' && !allowedProductIds.has(item.productId)) return false;
      return true;
    });

    if (matchingItems.length === 0) {
      throw new Error(
        `Promotional code "${promo.code}" does not apply to the product(s) currently in your cart.`
      );
    }

    const firstTimeOnly = Boolean(promo.first_time_only);
    const newAccountDays = Math.max(0, Number(promo.new_account_days ?? 30));
    const minOrderAmount = Math.max(0, Number(promo.min_order_amount || 0));
    const maxDiscountAmount = Math.max(0, Number(promo.max_discount_amount || 0));

    if (firstTimeOnly) {
      if (!buyerId || !buyerStats) {
        throw new Error(
          `Promotional code "${promo.code}" is for first-time customers only. Please sign in to verify eligibility.`
        );
      }
      if (newAccountDays > 0 && buyerStats.accountAgeDays > newAccountDays) {
        throw new Error(
          `Promotional code "${promo.code}" is only valid within ${newAccountDays} days of account registration.`
        );
      }
      const priorRedemption = db
        .prepare(
          `SELECT pr.id
           FROM promo_redemptions pr
           JOIN orders o ON o.id = pr.order_id
           WHERE pr.promo_code_id = ? AND pr.buyer_id = ? AND o.order_status != 'Cancelled'
           LIMIT 1`
        )
        .get(promo.id, buyerId);
      if (priorRedemption) {
        throw new Error(
          `Promotional code "${promo.code}" is for first-time customers only and has already been used on your account.`
        );
      }

      const priorSellerOrder = db
        .prepare(
          `SELECT id FROM orders
           WHERE buyer_id = ? AND seller_id = ? AND order_status != 'Cancelled'
           LIMIT 1`
        )
        .get(buyerId, promoSellerId);
      if (priorSellerOrder) {
        throw new Error(
          `Promotional code "${promo.code}" is valid only for first-time customers of ${promo.seller_business_name || 'this seller'}.`
        );
      }
    }

    if (minOrderAmount > 0) {
      const matchingSubtotal = matchingItems.reduce((sum, it) => sum + it.originalLineTotal, 0);
      if (matchingSubtotal < minOrderAmount) {
        throw new Error(
          `Promotional code "${promo.code}" requires a minimum spend of GHS ${minOrderAmount.toFixed(2)} on eligible items (currently GHS ${matchingSubtotal.toFixed(2)}).`
        );
      }
    }

    validatedPromos.push({
      id: Number(promo.id),
      code: String(promo.code),
      title: String(promo.title || promo.code),
      campaignType: String(promo.campaign_type || 'General Promotion'),
      discountPercent: Number(promo.discount_percent),
      sellerId: promoSellerId,
      sellerBusinessName: String(promo.seller_business_name || 'Seller Store'),
      appliesTo,
      firstTimeOnly,
      newAccountDays,
      minOrderAmount,
      maxDiscountAmount,
      isAutomatic: false,
      allowedProductIds,
      matchingItems,
    });
  }

  // 2. Load active automatic general sales (no promo code required) for sellers in this cart
  const cartSellerIds = Array.from(new Set(evaluatedItems.map((it) => it.sellerId)));
  const automaticPromos: typeof validatedPromos = [];
  if (cartSellerIds.length > 0) {
    const sellerPlaceholders = cartSellerIds.map(() => '?').join(',');
    const autoRows = db
      .prepare(
        `SELECT pc.*, sp.business_name AS seller_business_name
         FROM promo_codes pc
         JOIN seller_profiles sp ON sp.user_id = COALESCE(pc.seller_id, pc.created_by_user_id)
         JOIN users u ON u.id = COALESCE(pc.seller_id, pc.created_by_user_id)
         WHERE COALESCE(pc.seller_id, pc.created_by_user_id) IN (${sellerPlaceholders})
           AND COALESCE(pc.is_automatic, 0) = 1
           AND pc.manually_ended = 0
           AND pc.discount_percent > 0
           AND sp.application_status = 'Approved'
           AND u.account_status = 'Active'`
      )
      .all(...cartSellerIds) as Record<string, any>[];

    for (const promo of autoRows) {
      const effectiveStatus = computePromotionStatus({
        starts_at: promo.starts_at,
        expires_at: promo.expires_at,
        manually_ended: promo.manually_ended,
      });
      if (effectiveStatus !== 'Active') continue;

      const promoSellerId = Number(promo.seller_id || promo.created_by_user_id);
      const appliesTo: 'all' | 'selected' = promo.applies_to === 'selected' ? 'selected' : 'all';
      const allowedProductIds = new Set<number>();
      if (appliesTo === 'selected') {
        const targetRows = db
          .prepare(`SELECT product_id FROM promo_code_products WHERE promo_code_id = ?`)
          .all(promo.id) as Array<{ product_id: number }>;
        for (const tr of targetRows) {
          allowedProductIds.add(Number(tr.product_id));
        }
      }

      const matchingItems = evaluatedItems.filter((item) => {
        if (item.sellerId !== promoSellerId) return false;
        if (appliesTo === 'selected' && !allowedProductIds.has(item.productId)) return false;
        return true;
      });
      if (matchingItems.length === 0) continue;

      const firstTimeOnly = Boolean(promo.first_time_only);
      const newAccountDays = Math.max(0, Number(promo.new_account_days ?? 30));
      const minOrderAmount = Math.max(0, Number(promo.min_order_amount || 0));
      const maxDiscountAmount = Math.max(0, Number(promo.max_discount_amount || 0));

      if (firstTimeOnly) {
        if (!buyerId || !buyerStats || buyerStats.role !== 'buyer') continue;
        if (newAccountDays > 0 && buyerStats.accountAgeDays > newAccountDays) continue;
        const priorRedemption = db
          .prepare(
            `SELECT pr.id
             FROM promo_redemptions pr
             JOIN orders o ON o.id = pr.order_id
             WHERE pr.promo_code_id = ? AND pr.buyer_id = ? AND o.order_status != 'Cancelled'
             LIMIT 1`
          )
          .get(promo.id, buyerId);
        if (priorRedemption) continue;

        const priorSellerOrder = db
          .prepare(
            `SELECT id FROM orders
             WHERE buyer_id = ? AND seller_id = ? AND order_status != 'Cancelled'
             LIMIT 1`
          )
          .get(buyerId, promoSellerId);
        if (priorSellerOrder) continue;
      }

      if (minOrderAmount > 0) {
        const matchingSubtotal = matchingItems.reduce((sum, it) => sum + it.originalLineTotal, 0);
        if (matchingSubtotal < minOrderAmount) continue;
      }

      automaticPromos.push({
        id: Number(promo.id),
        code: '',
        title: String(promo.title || 'General Sale'),
        campaignType: String(promo.campaign_type || 'General Promotion'),
        discountPercent: Number(promo.discount_percent),
        sellerId: promoSellerId,
        sellerBusinessName: String(promo.seller_business_name || 'Seller Store'),
        appliesTo,
        firstTimeOnly,
        newAccountDays,
        minOrderAmount,
        maxDiscountAmount,
        isAutomatic: true,
        allowedProductIds,
        matchingItems,
      });
    }
  }

  // 3. Load active eligible platform-wide campaigns (admin newcomer welcome & occasion sales)
  const eligiblePlatformCampaigns = getEligiblePlatformCampaigns(buyerStats, cartSubtotalForChecks);

  const allCandidatePromos = [...validatedPromos, ...automaticPromos];

  // Assign at most ONE discount per line item (best single private code OR seller auto sale OR platform campaign OR bulk quantity tier, never stacked)
  for (let idx = 0; idx < evaluatedItems.length; idx++) {
    const item = evaluatedItems[idx];
    const tiers = productTiersByIndex[idx] || [];

    let bestPromo: (typeof validatedPromos)[number] | null = null;
    for (const vp of allCandidatePromos) {
      if (item.sellerId !== vp.sellerId) continue;
      if (vp.appliesTo === 'selected' && !vp.allowedProductIds.has(item.productId)) continue;
      if (
        !bestPromo ||
        vp.discountPercent > bestPromo.discountPercent ||
        (vp.discountPercent === bestPromo.discountPercent && !vp.isAutomatic && bestPromo.isAutomatic)
      ) {
        bestPromo = vp;
      }
    }

    const bestPlatform = eligiblePlatformCampaigns[0] || null;
    let bestTier: QuantityTier | null = null;
    for (const t of tiers) {
      if (item.quantity >= t.minQty) {
        if (!bestTier || t.discountPercent > bestTier.discountPercent || (t.discountPercent === bestTier.discountPercent && t.minQty > bestTier.minQty)) {
          bestTier = t;
        }
      }
    }

    const promoPct = bestPromo ? bestPromo.discountPercent : 0;
    const platformPct = bestPlatform ? Number(bestPlatform.discount_percent) : 0;
    const tierPct = bestTier ? bestTier.discountPercent : 0;

    if (promoPct > 0 && promoPct >= platformPct && promoPct >= tierPct && bestPromo) {
      const discountAmount = Number(((item.originalLineTotal * promoPct) / 100).toFixed(2));
      item.promoCodeId = bestPromo.id;
      item.appliedPromoCode = bestPromo.isAutomatic ? 'GENERAL SALE' : bestPromo.code;
      item.appliedPromoTitle = bestPromo.title;
      item.discountSource = bestPromo.isAutomatic ? 'auto_sale' : 'promo';
      item.discountPercent = promoPct;
      item.discountAmount = discountAmount;
      item.finalLineTotal = Number(Math.max(0, item.originalLineTotal - discountAmount).toFixed(2));
    } else if (platformPct > 0 && platformPct >= tierPct && bestPlatform) {
      const discountAmount = Number(((item.originalLineTotal * platformPct) / 100).toFixed(2));
      item.promoCodeId = null;
      item.appliedPromoCode = bestPlatform.audience === 'new_buyers' ? 'WELCOME SALE' : 'SITE SALE';
      item.appliedPromoTitle = bestPlatform.title;
      item.discountSource = 'platform_campaign';
      item.discountPercent = platformPct;
      item.discountAmount = discountAmount;
      item.finalLineTotal = Number(Math.max(0, item.originalLineTotal - discountAmount).toFixed(2));
    } else if (tierPct > 0 && bestTier) {
      const discountAmount = Number(((item.originalLineTotal * tierPct) / 100).toFixed(2));
      item.promoCodeId = null;
      item.appliedPromoCode = `BULK-${bestTier.minQty}+`;
      item.appliedPromoTitle = `Bulk Qty Discount (${bestTier.minQty}+ units)`;
      item.discountSource = 'quantity_tier';
      item.discountPercent = tierPct;
      item.discountAmount = discountAmount;
      item.finalLineTotal = Number(Math.max(0, item.originalLineTotal - discountAmount).toFixed(2));
    }
  }

  // Verify every manually entered promo code actually applied to at least one item
  const appliedMap = new Map<number, AppliedPromoSummary>();
  for (const vp of validatedPromos) {
    const affected = evaluatedItems.filter((it) => it.promoCodeId === vp.id && it.discountSource === 'promo');
    if (affected.length === 0) {
      throw new Error(
        `Promotional code "${vp.code}" could not be applied because its eligible product(s) already receive an equal or higher discount.`
      );
    }
    if (vp.maxDiscountAmount > 0) {
      applyMaxDiscountCap(affected, vp.maxDiscountAmount);
    }
    appliedMap.set(vp.id, {
      promoCodeId: vp.id,
      code: vp.code,
      title: vp.title,
      campaignType: vp.campaignType,
      discountPercent: vp.discountPercent,
      firstTimeOnly: vp.firstTimeOnly,
      isAutomatic: false,
      discountSource: 'promo',
      appliesTo: vp.appliesTo,
      sellerId: vp.sellerId,
      sellerBusinessName: vp.sellerBusinessName,
      affectedProductIds: Array.from(new Set(affected.map((a) => a.productId))),
      totalDiscount: Number(affected.reduce((sum, a) => sum + a.discountAmount, 0).toFixed(2)),
      minOrderAmount: vp.minOrderAmount || undefined,
      maxDiscountAmount: vp.maxDiscountAmount || undefined,
    });
  }

  // Include automatic general sales that actually applied to at least one item (no code exposed)
  for (const ap of automaticPromos) {
    const affected = evaluatedItems.filter((it) => it.promoCodeId === ap.id && it.discountSource === 'auto_sale');
    if (affected.length === 0) continue;
    if (ap.maxDiscountAmount > 0) {
      applyMaxDiscountCap(affected, ap.maxDiscountAmount);
    }
    appliedMap.set(ap.id, {
      promoCodeId: ap.id,
      code: '',
      title: ap.title,
      campaignType: ap.campaignType,
      discountPercent: ap.discountPercent,
      firstTimeOnly: ap.firstTimeOnly,
      isAutomatic: true,
      discountSource: 'auto_sale',
      appliesTo: ap.appliesTo,
      sellerId: ap.sellerId,
      sellerBusinessName: ap.sellerBusinessName,
      affectedProductIds: Array.from(new Set(affected.map((a) => a.productId))),
      totalDiscount: Number(affected.reduce((sum, a) => sum + a.discountAmount, 0).toFixed(2)),
      minOrderAmount: ap.minOrderAmount || undefined,
      maxDiscountAmount: ap.maxDiscountAmount || undefined,
    });
  }

  // Include active admin platform campaign summary if it won on at least one line item
  const platformAffected = evaluatedItems.filter(
    (it) => it.discountSource === 'platform_campaign' && it.discountAmount > 0
  );
  if (platformAffected.length > 0 && eligiblePlatformCampaigns[0]) {
    const bestPlatform = eligiblePlatformCampaigns[0];
    const platformCap = Number(bestPlatform.max_discount_amount || 0);
    if (platformCap > 0) {
      applyMaxDiscountCap(platformAffected, platformCap);
    }
    appliedMap.set(-Number(bestPlatform.id), {
      promoCodeId: -Number(bestPlatform.id),
      code: '',
      title: bestPlatform.title,
      campaignType: bestPlatform.campaign_type,
      discountPercent: Number(bestPlatform.discount_percent),
      firstTimeOnly: bestPlatform.audience === 'new_buyers',
      isAutomatic: true,
      discountSource: 'platform_campaign',
      appliesTo: 'all',
      sellerId: 0,
      sellerBusinessName: 'AIDOOMART',
      affectedProductIds: Array.from(new Set(platformAffected.map((a) => a.productId))),
      totalDiscount: Number(platformAffected.reduce((sum, a) => sum + a.discountAmount, 0).toFixed(2)),
      minOrderAmount: Number(bestPlatform.min_order_amount || 0) || undefined,
      maxDiscountAmount: platformCap || undefined,
    });
  }

  const subtotalAmount = Number(evaluatedItems.reduce((sum, i) => sum + i.originalLineTotal, 0).toFixed(2));
  const totalDiscountAmount = Number(evaluatedItems.reduce((sum, i) => sum + i.discountAmount, 0).toFixed(2));
  const finalTotalAmount = Number(Math.max(0, subtotalAmount - totalDiscountAmount).toFixed(2));

  return {
    items: evaluatedItems,
    appliedPromos: Array.from(appliedMap.values()),
    subtotalAmount,
    totalDiscountAmount,
    finalTotalAmount,
  };
}

export function hasActivePromotionsForCart(productIds: number[], buyerId: number | null = null): boolean {
  const uniqueIds = Array.from(
    new Set(productIds.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))
  ).slice(0, 100);

  if (uniqueIds.length === 0) {
    return false;
  }

  const placeholders = uniqueIds.map(() => '?').join(',');
  const cartProducts = db
    .prepare(
      `SELECT p.id, p.seller_id
       FROM products p
       JOIN seller_profiles sp ON sp.user_id = p.seller_id
       JOIN users u ON u.id = p.seller_id
       WHERE p.id IN (${placeholders})
         AND p.published = 1
         AND p.moderated_reason IS NULL
         AND sp.application_status = 'Approved'
         AND u.account_status = 'Active'`
    )
    .all(...uniqueIds) as Array<{ id: number; seller_id: number }>;

  if (cartProducts.length === 0) {
    return false;
  }

  const sellerProductMap = new Map<number, Set<number>>();
  for (const row of cartProducts) {
    const sid = Number(row.seller_id);
    const set = sellerProductMap.get(sid) || new Set<number>();
    set.add(Number(row.id));
    sellerProductMap.set(sid, set);
  }

  const sellerIds = Array.from(sellerProductMap.keys());
  const sellerPlaceholders = sellerIds.map(() => '?').join(',');
  const promos = db
    .prepare(
      `SELECT pc.id, pc.starts_at, pc.expires_at, pc.manually_ended,
              pc.applies_to, pc.first_time_only, COALESCE(pc.new_account_days, 30) AS new_account_days,
              COALESCE(pc.seller_id, pc.created_by_user_id) AS promo_seller_id
       FROM promo_codes pc
       WHERE COALESCE(pc.seller_id, pc.created_by_user_id) IN (${sellerPlaceholders})
         AND pc.manually_ended = 0
         AND COALESCE(pc.is_automatic, 0) = 0`
    )
    .all(...sellerIds) as Array<{
    id: number;
    starts_at: string;
    expires_at: string;
    manually_ended: number;
    applies_to: string;
    first_time_only: number;
    new_account_days: number;
    promo_seller_id: number;
  }>;

  if (promos.length === 0) {
    return false;
  }

  const targetedProductStmt = db.prepare(
    `SELECT product_id FROM promo_code_products WHERE promo_code_id = ?`
  );
  const priorRedemptionStmt = db.prepare(
    `SELECT pr.id
     FROM promo_redemptions pr
     JOIN orders o ON o.id = pr.order_id
     WHERE pr.promo_code_id = ? AND pr.buyer_id = ? AND o.order_status != 'Cancelled'
     LIMIT 1`
  );
  const priorSellerOrderStmt = db.prepare(
    `SELECT id FROM orders
     WHERE buyer_id = ? AND seller_id = ? AND order_status != 'Cancelled'
     LIMIT 1`
  );

  for (const promo of promos) {
    if (
      computePromotionStatus({
        starts_at: promo.starts_at,
        expires_at: promo.expires_at,
        manually_ended: promo.manually_ended,
      }) !== 'Active'
    ) {
      continue;
    }

    const promoSellerId = Number(promo.promo_seller_id);
    const cartSellerProducts = sellerProductMap.get(promoSellerId);
    if (!cartSellerProducts || cartSellerProducts.size === 0) {
      continue;
    }

    if (promo.applies_to === 'selected') {
      const targetRows = targetedProductStmt.all(promo.id) as Array<{ product_id: number }>;
      const hasMatchingProduct = targetRows.some((tr) => cartSellerProducts.has(Number(tr.product_id)));
      if (!hasMatchingProduct) {
        continue;
      }
    }

    if (promo.first_time_only && buyerId) {
      const stats = getBuyerPromoStats(buyerId);
      const maxDays = Math.max(0, Number(promo.new_account_days ?? 30));
      if (maxDays > 0 && stats && stats.accountAgeDays > maxDays) {
        continue;
      }
      if (priorRedemptionStmt.get(promo.id, buyerId) || priorSellerOrderStmt.get(buyerId, promoSellerId)) {
        continue;
      }
    }

    return true;
  }

  return false;
}

export interface ActiveProductPromo {
  id: number;
  title: string;
  campaignType: string;
  discountPercent: number;
  discountedPrice: number;
  firstTimeOnly: boolean;
  appliesTo: 'all' | 'selected';
  expiresAt: string;
  isAutomatic: boolean;
  minOrderAmount?: number;
  maxDiscountAmount?: number;
}

export function attachActivePromosToProducts<
  T extends { id: number; sellerId: number; price: number }
>(products: T[], buyerId: number | null = null): Array<T & { activePromo: ActiveProductPromo | null }> {
  if (!Array.isArray(products) || products.length === 0) {
    return [];
  }

  const buyerStats = getBuyerPromoStats(buyerId);
  const eligiblePlatformCampaigns = getEligiblePlatformCampaigns(buyerStats);
  const bestPlatform = eligiblePlatformCampaigns[0] || null;

  const sellerIds = Array.from(
    new Set(products.map((p) => Number(p.sellerId)).filter((id) => Number.isInteger(id) && id > 0))
  );

  // Strictly expose ONLY public automatic general sales (is_automatic = 1) — never private promo codes!
  // Also silently hide first_time_only sales from guests and returning buyers.
  const activePromos = sellerIds.length
    ? (
        db
          .prepare(
            `SELECT pc.id, pc.title, pc.campaign_type, pc.discount_percent, pc.applies_to,
                    pc.first_time_only, COALESCE(pc.new_account_days, 30) AS new_account_days,
                    COALESCE(pc.min_order_amount, 0) AS min_order_amount,
                    COALESCE(pc.max_discount_amount, 0) AS max_discount_amount,
                    pc.starts_at, pc.expires_at, pc.manually_ended,
                    COALESCE(pc.seller_id, pc.created_by_user_id) AS promo_seller_id
             FROM promo_codes pc
             JOIN seller_profiles sp ON sp.user_id = COALESCE(pc.seller_id, pc.created_by_user_id)
             JOIN users u ON u.id = COALESCE(pc.seller_id, pc.created_by_user_id)
             WHERE COALESCE(pc.seller_id, pc.created_by_user_id) IN (${sellerIds.map(() => '?').join(',')})
               AND COALESCE(pc.is_automatic, 0) = 1
               AND pc.manually_ended = 0
               AND pc.discount_percent > 0
               AND sp.application_status = 'Approved'
               AND u.account_status = 'Active'
             ORDER BY pc.discount_percent DESC, pc.first_time_only ASC, pc.id DESC`
          )
          .all(...sellerIds) as Array<{
          id: number;
          title: string;
          campaign_type: string;
          discount_percent: number;
          applies_to: string;
          first_time_only: number;
          new_account_days: number;
          min_order_amount: number;
          max_discount_amount: number;
          starts_at: string;
          expires_at: string;
          manually_ended: number;
          promo_seller_id: number;
        }>
      ).filter((row) => {
        if (
          computePromotionStatus({
            starts_at: row.starts_at,
            expires_at: row.expires_at,
            manually_ended: row.manually_ended,
          }) !== 'Active'
        ) {
          return false;
        }
        if (row.first_time_only) {
          if (!buyerStats || buyerStats.role !== 'buyer') return false;
          const maxDays = Math.max(0, Number(row.new_account_days ?? 30));
          if (maxDays > 0 && buyerStats.accountAgeDays > maxDays) return false;
          if (buyerStats.priorPromoRedemptionIds.has(Number(row.id))) return false;
          if (buyerStats.priorSellerOrderIds.has(Number(row.promo_seller_id))) return false;
        }
        return true;
      })
    : [];

  if (activePromos.length === 0 && !bestPlatform) {
    return products.map((p) => ({ ...p, activePromo: null }));
  }

  const selectedPromoIds = activePromos
    .filter((p) => p.applies_to === 'selected')
    .map((p) => Number(p.id));

  const targetProductsByPromoId = new Map<number, Set<number>>();
  if (selectedPromoIds.length > 0) {
    const promoPlaceholders = selectedPromoIds.map(() => '?').join(',');
    const targetRows = db
      .prepare(
        `SELECT promo_code_id, product_id
         FROM promo_code_products
         WHERE promo_code_id IN (${promoPlaceholders})`
      )
      .all(...selectedPromoIds) as Array<{ promo_code_id: number; product_id: number }>;

    for (const tr of targetRows) {
      const pid = Number(tr.promo_code_id);
      const set = targetProductsByPromoId.get(pid) || new Set<number>();
      set.add(Number(tr.product_id));
      targetProductsByPromoId.set(pid, set);
    }
  }

  const promosBySeller = new Map<number, typeof activePromos>();
  for (const promo of activePromos) {
    const sid = Number(promo.promo_seller_id);
    const list = promosBySeller.get(sid) || [];
    list.push(promo);
    promosBySeller.set(sid, list);
  }

  return products.map((product) => {
    const sellerPromos = promosBySeller.get(Number(product.sellerId)) || [];
    let bestSellerPromo: (typeof activePromos)[number] | null = null;

    for (const promo of sellerPromos) {
      if (promo.applies_to === 'selected') {
        const targets = targetProductsByPromoId.get(Number(promo.id));
        if (!targets || !targets.has(Number(product.id))) {
          continue;
        }
      }
      bestSellerPromo = promo;
      break;
    }

    const sellerPct = bestSellerPromo ? Number(bestSellerPromo.discount_percent) : 0;
    const platformPct = bestPlatform ? Number(bestPlatform.discount_percent) : 0;

    if (sellerPct > 0 && sellerPct >= platformPct && bestSellerPromo) {
      const discountedPrice = Number(
        Math.max(0, Number(product.price) * (1 - sellerPct / 100)).toFixed(2)
      );
      return {
        ...product,
        activePromo: {
          id: Number(bestSellerPromo.id),
          title: String(bestSellerPromo.title || 'Special Sale'),
          campaignType: String(bestSellerPromo.campaign_type || 'General Promotion'),
          discountPercent: sellerPct,
          discountedPrice,
          firstTimeOnly: Boolean(bestSellerPromo.first_time_only),
          appliesTo: bestSellerPromo.applies_to === 'selected' ? 'selected' : 'all',
          expiresAt: bestSellerPromo.expires_at,
          isAutomatic: true,
          minOrderAmount: Number(bestSellerPromo.min_order_amount || 0) || undefined,
          maxDiscountAmount: Number(bestSellerPromo.max_discount_amount || 0) || undefined,
        },
      };
    }

    if (platformPct > 0 && bestPlatform) {
      const discountedPrice = Number(
        Math.max(0, Number(product.price) * (1 - platformPct / 100)).toFixed(2)
      );
      return {
        ...product,
        activePromo: {
          id: -Number(bestPlatform.id),
          title: String(bestPlatform.title || 'Special Sale'),
          campaignType: String(bestPlatform.campaign_type || 'Site Sale'),
          discountPercent: platformPct,
          discountedPrice,
          firstTimeOnly: bestPlatform.audience === 'new_buyers',
          appliesTo: 'all',
          expiresAt: bestPlatform.expires_at || '',
          isAutomatic: true,
          minOrderAmount: Number(bestPlatform.min_order_amount || 0) || undefined,
          maxDiscountAmount: Number(bestPlatform.max_discount_amount || 0) || undefined,
        },
      };
    }

    return { ...product, activePromo: null };
  });
}
