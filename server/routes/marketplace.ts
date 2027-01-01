import { Router } from 'express';
import type { Request, Response } from 'express';
import { db, createNotification, recordActivityLog, SINGLE_ADMIN_EMAIL } from '../db.ts';
import {
  createRateLimiter,
  escapeHtml,
  getClientIp,
  hashToken,
  parsePositiveIntId,
  safeTimingEqual,
  sanitizeText,
} from '../security.ts';
import {
  attachActivePromosToProducts,
  evaluateCartPromotions,
  hasActivePromotionsForCart,
  normalizePromoCodesInput,
  parseQuantityTiersJson,
} from '../promoEngine.ts';
import { isPaystackConfigured, isPaystackTestMode, PLATFORM_FEE_PERCENT } from '../paystack.ts';
import { getAppBaseUrl, getPlatformSetting } from '../middleware.ts';
import {
  cacheGetJson,
  cacheGetOrLoad,
  cacheSetSync,
  setPublicCacheHeaders,
} from '../cache.ts';
import { enqueueJob } from '../jobs.ts';
import { CMS_POLICY_SLUGS, DEFAULT_POLICIES } from '../cmsDefaults.ts';
import {
  fetchOsrmDrivingRoute,
  isValidLatLng,
  quantizePublicCoordinate,
  resolveOrderCoordinatesSync,
} from '../geo.ts';

export const marketplaceRouter = Router();

const contactFormLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxAttempts: 5,
  prefix: 'public_contact',
});

const publicLookupLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxAttempts: 40,
  prefix: 'public_lookup',
});

const liveTrackLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxAttempts: 300,
  prefix: 'live_track',
});

const riderLocationLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  maxAttempts: 240,
  prefix: 'rider_gps',
});

const riderPinLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxAttempts: 12,
  prefix: 'rider_pin',
});

const reviewReportLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxAttempts: 12,
  prefix: 'review_report',
});

const VALID_REVIEW_REPORT_REASONS = [
  'Spam or fake review',
  'Abusive or offensive language',
  'Personal or private information',
  'Misleading or inappropriate content',
  'Other',
];

function formatProductRow(row: Record<string, any>) {
  return {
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
  };
}

const PRODUCT_BASE_SELECT = `
  SELECT p.*,
         c.name AS category_name,
         c.slug AS category_slug,
         sp.id AS seller_profile_id,
         sp.business_name,
         sp.description AS seller_description,
         sp.storefront_image,
         sp.verified_badge,
         sp.location_city,
         sp.delivery_pickup_notes,
         sp.phone AS seller_phone,
         (SELECT AVG(r.rating) FROM reviews r WHERE r.product_id = p.id AND COALESCE(r.is_public_hidden, 0) = 0) AS rating_avg,
         (SELECT COUNT(*) FROM reviews r WHERE r.product_id = p.id AND COALESCE(r.is_public_hidden, 0) = 0) AS review_count
  FROM products p
  JOIN categories c ON c.id = p.category_id
  JOIN seller_profiles sp ON sp.user_id = p.seller_id
  JOIN users u ON u.id = p.seller_id
  WHERE p.published = 1
    AND p.moderated_reason IS NULL
    AND c.active = 1
    AND sp.application_status = 'Approved'
    AND u.account_status = 'Active'
`;

marketplaceRouter.get('/home', async (req: Request, res: Response) => {
  const isAnon = !req.authUser;
  const buildHomePayload = () => {
    const categories = db
      .prepare(
        `SELECT c.*,
                (SELECT COUNT(*)
                 FROM products p
                 JOIN seller_profiles sp ON sp.user_id = p.seller_id
                 JOIN users u ON u.id = p.seller_id
                 WHERE p.category_id = c.id
                   AND p.published = 1
                   AND p.moderated_reason IS NULL
                   AND sp.application_status = 'Approved'
                   AND u.account_status = 'Active') AS productCount
         FROM categories c
         WHERE c.active = 1
         ORDER BY c.id ASC`
      )
      .all();

    const featuredProducts = attachActivePromosToProducts(
      (
        db.prepare(`${PRODUCT_BASE_SELECT} ORDER BY p.created_at DESC LIMIT 12`).all() as Record<string, any>[]
      ).map(formatProductRow),
      req.authUser?.id ?? null
    );

    const approvedSellers = db
      .prepare(
        `SELECT sp.id, sp.user_id AS userId, sp.business_name AS businessName,
                sp.description, sp.categories_json AS categoriesJson,
                sp.storefront_image AS storefrontImage,
                sp.verified_badge AS verifiedBadge, sp.location_city AS locationCity,
                (SELECT COUNT(*) FROM products p WHERE p.seller_id = sp.user_id AND p.published = 1 AND p.moderated_reason IS NULL) AS productCount
         FROM seller_profiles sp
         JOIN users u ON u.id = sp.user_id
         WHERE sp.application_status = 'Approved' AND u.account_status = 'Active'
         ORDER BY sp.verified_badge DESC, sp.updated_at DESC, sp.created_at DESC
         LIMIT 12`
      )
      .all()
      .map((s: any) => ({
        id: s.id,
        userId: s.userId,
        businessName: s.businessName,
        description: s.description,
        categories: JSON.parse(s.categoriesJson || '[]'),
        storefrontImage: s.storefrontImage,
        verifiedBadge: Boolean(s.verifiedBadge),
        locationCity: s.locationCity,
        productCount: Number(s.productCount || 0),
      }));

    const rawPromotions = db
      .prepare(
        `SELECT pr.*, sp.business_name AS sellerBusinessName, p.title AS productTitle, p.price AS productPrice
         FROM seller_promotions pr
         JOIN seller_profiles sp ON sp.user_id = pr.seller_id
         LEFT JOIN products p ON p.id = pr.product_id
         WHERE pr.status = 'Published'
           AND sp.application_status = 'Approved'
           AND (pr.expires_at IS NULL OR pr.expires_at > datetime('now'))
         ORDER BY pr.created_at DESC
         LIMIT 6`
      )
      .all() as Record<string, any>[];

    const promoEnriched = attachActivePromosToProducts(
      rawPromotions.map((pr) => ({
        id: Number(pr.product_id || 0),
        sellerId: Number(pr.seller_id),
        price: Number(pr.productPrice || 100),
        _rawPromo: pr,
      })),
      req.authUser?.id ?? null
    );

    const promotions = promoEnriched.map((item) => ({
      ...item._rawPromo,
      discountPercent: item.activePromo?.discountPercent ?? null,
      promoCode: null,
      isAutomaticPromo: Boolean(item.activePromo?.isAutomatic),
    }));

    return {
      categories,
      featuredProducts,
      approvedSellers,
      promotions,
    };
  };

  const cacheKey = 'marketplace:home:anon';
  if (isAnon) {
    const { data, hit } = await cacheGetOrLoad(cacheKey, 30, buildHomePayload);
    setPublicCacheHeaders(res, 30, 120);
    res.setHeader('X-Cache', hit ? 'HIT' : 'MISS');
    return res.json(data);
  }
  return res.json(buildHomePayload());
});

marketplaceRouter.get('/categories', async (_req: Request, res: Response) => {
  const cacheKey = 'marketplace:categories';
  const { data, hit } = await cacheGetOrLoad(cacheKey, 60, () => {
    const categories = db
      .prepare(
        `SELECT c.*,
                (SELECT COUNT(*)
                 FROM products p
                 JOIN seller_profiles sp ON sp.user_id = p.seller_id
                 WHERE p.category_id = c.id
                   AND p.published = 1
                   AND p.moderated_reason IS NULL
                   AND sp.application_status = 'Approved') AS productCount
         FROM categories c
         WHERE c.active = 1
         ORDER BY c.id ASC`
      )
      .all();
    return { categories };
  });
  setPublicCacheHeaders(res, 60, 180);
  res.setHeader('X-Cache', hit ? 'HIT' : 'MISS');
  return res.json(data);
});

const SEARCH_STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'by',
  'for',
  'from',
  'in',
  'of',
  'on',
  'or',
  'the',
  'to',
  'with',
]);

const KEYWORD_CATEGORY_HINTS: Array<{ keywords: string[]; slugs: string[] }> = [
  {
    keywords: [
      'iphone',
      'ipad',
      'samsung',
      'galaxy',
      'pixel',
      'tecno',
      'infinix',
      'redmi',
      'xiaomi',
      'huawei',
      'nokia',
      'oppo',
      'vivo',
      'oneplus',
      'smartphone',
      'phone',
      'tablet',
      'charger',
      'powerbank',
      'earbud',
      'airpod',
      'headphone',
      'speaker',
      'bluetooth',
      'tv',
      'camera',
      'console',
      'playstation',
      'xbox',
    ],
    slugs: ['phones-tablets', 'electronics'],
  },
  {
    keywords: ['laptop', 'macbook', 'notebook', 'dell', 'hp', 'lenovo', 'asus', 'acer', 'monitor', 'keyboard', 'mouse', 'desktop', 'computer', 'pc', 'ssd'],
    slugs: ['computers-laptops', 'electronics'],
  },
  {
    keywords: ['watch', 'smartwatch', 'rolex', 'casio', 'seiko', 'omega', 'chronograph', 'timepiece', 'wrist'],
    slugs: ['watches'],
  },
  {
    keywords: ['sneaker', 'trainer', 'jordan', 'nike', 'adidas', 'yeezy', 'puma', 'converse', 'vans', 'runner', 'kicks'],
    slugs: ['sneakers', 'shoes'],
  },
  {
    keywords: ['shoe', 'loafer', 'sandal', 'boot', 'heel', 'slipper', 'slide', 'footwear', 'oxford'],
    slugs: ['shoes', 'sneakers'],
  },
  {
    keywords: ['shirt', 'tshirt', 'tee', 'polo', 'hoodie', 'sweater', 'jacket', 'coat', 'blazer', 'suit', 'dress', 'skirt', 'jean', 'trouser', 'pant', 'short', 'top', 'cloth', 'apparel', 'outfit', 'wear'],
    slugs: ['clothing'],
  },
  {
    keywords: ['bag', 'backpack', 'handbag', 'tote', 'purse', 'clutch', 'suitcase', 'luggage', 'wallet', 'belt', 'eyewear', 'sunglass', 'glasses', 'cap', 'hat'],
    slugs: ['bags-luggage', 'accessories'],
  },
  {
    keywords: ['ring', 'necklace', 'bracelet', 'earring', 'chain', 'pendant', 'anklet', 'gold', 'silver', 'jewelry', 'jewellery'],
    slugs: ['jewelry', 'accessories'],
  },
  {
    keywords: ['perfume', 'cologne', 'fragrance', 'skincare', 'cream', 'lotion', 'serum', 'makeup', 'lipstick', 'foundation', 'cosmetic', 'wig', 'hair'],
    slugs: ['beauty-cosmetics', 'health-wellness'],
  },
  {
    keywords: ['blender', 'kettle', 'microwave', 'cooker', 'pot', 'pan', 'kitchen', 'bedding', 'sheet', 'pillow', 'lamp', 'decor', 'sofa', 'chair', 'table', 'desk', 'furniture'],
    slugs: ['home-kitchen', 'furniture'],
  },
  {
    keywords: ['gym', 'dumbbell', 'yoga', 'bicycle', 'bike', 'fitness', 'sport', 'jersey', 'football', 'vitamin', 'supplement', 'wellness'],
    slugs: ['sports-outdoors', 'health-wellness'],
  },
];

function extractSearchTerms(rawQuery: string): string[] {
  const parts = rawQuery
    .toLowerCase()
    .split(/[\s,+/|]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const unique: string[] = [];
  for (const part of parts) {
    if (!unique.includes(part)) {
      unique.push(part);
    }
    if (unique.length >= 6) break;
  }
  return unique;
}

function buildStemmedTermVariants(term: string): string[] {
  const variants = [term];
  if (term.length > 4 && term.endsWith('ies')) {
    variants.push(`${term.slice(0, -3)}y`);
  } else if (term.length > 4 && term.endsWith('es')) {
    variants.push(term.slice(0, -2));
  } else if (term.length > 3 && term.endsWith('s')) {
    variants.push(term.slice(0, -1));
  }
  return variants;
}

function findRelevantAlternatives(
  rawQuery: string,
  categoryFilter: string,
  sellerId: number | null,
  maxSuggestions: number
): { suggestions: ReturnType<typeof formatProductRow>[]; suggestionBasis: 'related_terms' | 'related_category' | null } {
  const rawTerms = extractSearchTerms(rawQuery);
  const meaningfulTerms = rawTerms.filter((t) => t.length >= 2 && !SEARCH_STOP_WORDS.has(t));
  const candidateRows: Array<{ row: Record<string, any>; score: number }> = [];
  const usedIds = new Set<number>();

  // Tier 1: Genuine published inventory matching at least one meaningful search term (or stemmed variant)
  if (meaningfulTerms.length > 0) {
    const tokenVariants = Array.from(new Set(meaningfulTerms.flatMap(buildStemmedTermVariants)));
    const likeClauses: string[] = [];
    const likeParams: any[] = [];
    for (const token of tokenVariants) {
      const pattern = `%${token}%`;
      likeClauses.push(
        `(LOWER(p.title) LIKE ? OR LOWER(p.description) LIKE ? OR LOWER(c.name) LIKE ? OR LOWER(p.variations_json) LIKE ? OR LOWER(p.colors_json) LIKE ? OR LOWER(p.sizes_json) LIKE ?)`
      );
      likeParams.push(pattern, pattern, pattern, pattern, pattern, pattern);
    }

    let tier1Sql = `${PRODUCT_BASE_SELECT} AND p.stock > 0`;
    const tier1Params: any[] = [];
    if (sellerId && Number.isFinite(sellerId)) {
      tier1Sql += ` AND p.seller_id = ?`;
      tier1Params.push(sellerId);
    }
    tier1Sql += ` AND (${likeClauses.join(' OR ')}) ORDER BY p.created_at DESC LIMIT 40`;
    const matchedRows = db.prepare(tier1Sql).all(...tier1Params, ...likeParams) as Record<string, any>[];

    for (const row of matchedRows) {
      const titleLower = String(row.title || '').toLowerCase();
      const descLower = String(row.description || '').toLowerCase();
      const catLower = String(row.category_name || '').toLowerCase();
      const extraLower = `${row.variations_json || ''} ${row.colors_json || ''} ${row.sizes_json || ''}`.toLowerCase();

      let score = 0;
      for (const token of tokenVariants) {
        if (titleLower.includes(token)) score += 10;
        if (catLower.includes(token)) score += 5;
        if (descLower.includes(token) || extraLower.includes(token)) score += 3;
      }
      if (categoryFilter && row.category_slug === categoryFilter) {
        score += 4;
      }
      if (score > 0) {
        candidateRows.push({ row, score });
      }
    }

    candidateRows.sort((a, b) => b.score - a.score || Number(b.row.id) - Number(a.row.id));
  }

  const suggestions: ReturnType<typeof formatProductRow>[] = [];
  for (const item of candidateRows.slice(0, maxSuggestions)) {
    usedIds.add(Number(item.row.id));
    suggestions.push(formatProductRow(item.row));
  }

  const hasTier1 = suggestions.length > 0;

  // Tier 2: Fill remaining slots from genuinely relevant categories only (no unrelated filler)
  if (suggestions.length < maxSuggestions) {
    const matchedSlugs = new Set<string>();
    if (categoryFilter) {
      matchedSlugs.add(categoryFilter);
    }

    const qLower = rawQuery.toLowerCase();
    for (const hint of KEYWORD_CATEGORY_HINTS) {
      if (
        hint.keywords.some(
          (kw) => qLower.includes(kw) || meaningfulTerms.some((t) => kw.includes(t) && t.length >= 3)
        )
      ) {
        for (const slug of hint.slugs) {
          matchedSlugs.add(slug);
        }
      }
    }

    if (meaningfulTerms.length > 0) {
      const activeCats = db
        .prepare(`SELECT slug, name, description FROM categories WHERE active = 1`)
        .all() as Array<{ slug: string; name: string; description: string }>;
      for (const cat of activeCats) {
        const hay = `${cat.name} ${cat.description}`.toLowerCase();
        if (meaningfulTerms.some((t) => hay.includes(t))) {
          matchedSlugs.add(cat.slug);
        }
      }
    }

    if (matchedSlugs.size > 0) {
      const slugList = Array.from(matchedSlugs);
      const placeholders = slugList.map(() => '?').join(',');
      let tier2Sql = `${PRODUCT_BASE_SELECT} AND p.stock > 0 AND c.slug IN (${placeholders})`;
      const tier2Params: any[] = [...slugList];
      if (sellerId && Number.isFinite(sellerId)) {
        tier2Sql += ` AND p.seller_id = ?`;
        tier2Params.push(sellerId);
      }
      tier2Sql += ` ORDER BY p.created_at DESC LIMIT 24`;

      const catRows = db.prepare(tier2Sql).all(...tier2Params) as Record<string, any>[];
      for (const row of catRows) {
        if (suggestions.length >= maxSuggestions) break;
        const id = Number(row.id);
        if (!usedIds.has(id)) {
          usedIds.add(id);
          suggestions.push(formatProductRow(row));
        }
      }
    }
  }

  return {
    suggestions,
    suggestionBasis: suggestions.length === 0 ? null : hasTier1 ? 'related_terms' : 'related_category',
  };
}

marketplaceRouter.get('/products', async (req: Request, res: Response) => {
  const q = sanitizeText(req.query.q, 120);
  const category = sanitizeText(req.query.category, 80);
  const sellerId = req.query.sellerId ? Number(req.query.sellerId) : null;
  const sort = sanitizeText(req.query.sort, 30);
  const rawLimit = req.query.limit ? Number(req.query.limit) : 48;
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 60) : 48;
  const rawPage = req.query.page ? Number(req.query.page) : 1;
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.min(Math.floor(rawPage), 500) : 1;
  const offset = (page - 1) * limit;

  const isAnon = !req.authUser;
  const cacheKey = `marketplace:products:${category || 'all'}:${sellerId || 'all'}:${sort || 'new'}:${limit}:${page}:${q.toLowerCase()}`;
  if (isAnon) {
    const cached = await cacheGetJson<Record<string, any>>(cacheKey);
    if (cached) {
      setPublicCacheHeaders(res, 15, 45);
      res.setHeader('X-Cache', 'HIT');
      return res.json(cached);
    }
  }

  const params: any[] = [];
  let sql = `${PRODUCT_BASE_SELECT}`;

  if (category) {
    sql += ` AND c.slug = ?`;
    params.push(category);
  }
  if (sellerId && Number.isFinite(sellerId)) {
    sql += ` AND p.seller_id = ?`;
    params.push(sellerId);
  }

  const searchTerms = q ? extractSearchTerms(q).slice(0, 5) : [];
  if (searchTerms.length > 0) {
    for (const term of searchTerms) {
      sql += ` AND (LOWER(p.title) LIKE ? OR LOWER(p.description) LIKE ? OR LOWER(sp.business_name) LIKE ? OR LOWER(c.name) LIKE ? OR LOWER(p.sizes_json) LIKE ? OR LOWER(p.colors_json) LIKE ? OR LOWER(p.variations_json) LIKE ? OR LOWER(sp.location_city) LIKE ?)`;
      const pattern = `%${term}%`;
      params.push(pattern, pattern, pattern, pattern, pattern, pattern, pattern, pattern);
    }
  }

  if (sort === 'price_asc') {
    sql += ` ORDER BY p.price ASC`;
  } else if (sort === 'price_desc') {
    sql += ` ORDER BY p.price DESC`;
  } else if (q && searchTerms.length > 0) {
    const titleAllTermsSql = searchTerms.map(() => `LOWER(p.title) LIKE ?`).join(' AND ');
    sql += ` ORDER BY CASE WHEN LOWER(p.title) LIKE ? THEN 0 WHEN (${titleAllTermsSql}) THEN 1 ELSE 2 END, CASE WHEN p.stock > 0 THEN 0 ELSE 1 END, p.created_at DESC`;
    params.push(`%${q.toLowerCase()}%`, ...searchTerms.map((t) => `%${t}%`));
  } else {
    sql += ` ORDER BY p.created_at DESC`;
  }

  // Fetch limit + 1 rows so we know if another page exists without a slow COUNT(*) scan on every request
  sql += ` LIMIT ? OFFSET ?`;
  params.push(limit + 1, offset);

  const fetchedRows = db.prepare(sql).all(...params) as Record<string, any>[];
  const hasMore = fetchedRows.length > limit;
  const rows = hasMore ? fetchedRows.slice(0, limit) : fetchedRows;
  const products = attachActivePromosToProducts(rows.map(formatProductRow), req.authUser?.id ?? null);

  if (q && page === 1 && products.length === 0) {
    const altLimit = Math.min(limit, 8);
    const { suggestions, suggestionBasis } = findRelevantAlternatives(q, category, sellerId, altLimit);
    const emptyPayload = {
      products,
      page,
      limit,
      hasMore: false,
      suggestions: attachActivePromosToProducts(suggestions, req.authUser?.id ?? null),
      suggestionBasis,
    };
    if (isAnon) {
      cacheSetSync(cacheKey, emptyPayload, 15);
      setPublicCacheHeaders(res, 15, 45);
      res.setHeader('X-Cache', 'MISS');
    }
    return res.json(emptyPayload);
  }

  const payload = { products, page, limit, hasMore, suggestions: [], suggestionBasis: null };
  if (isAnon) {
    cacheSetSync(cacheKey, payload, 15);
    setPublicCacheHeaders(res, 15, 45);
    res.setHeader('X-Cache', 'MISS');
  }
  return res.json(payload);
});

marketplaceRouter.post('/cart-check', (req: Request, res: Response) => {
  const rawIds = Array.isArray(req.body?.productIds) ? req.body.productIds : [];
  const uniqueIds: number[] = Array.from(
    new Set<number>(rawIds.map((v: any) => Number(v)).filter((n: number) => Number.isFinite(n) && n > 0))
  ).slice(0, 100);

  if (uniqueIds.length === 0) {
    return res.json({ items: [] });
  }

  const placeholders = uniqueIds.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT p.id, p.title, p.price, p.stock, p.published, p.moderated_reason, p.images_json,
              c.active AS category_active,
              sp.application_status AS seller_status,
              u.account_status AS seller_account_status
       FROM products p
       JOIN categories c ON c.id = p.category_id
       JOIN seller_profiles sp ON sp.user_id = p.seller_id
       JOIN users u ON u.id = p.seller_id
       WHERE p.id IN (${placeholders})`
    )
    .all(...uniqueIds) as Record<string, any>[];

  const rowMap = new Map<number, Record<string, any>>();
  for (const r of rows) {
    rowMap.set(Number(r.id), r);
  }

  const items = uniqueIds.map((id) => {
    const r = rowMap.get(id);
    if (!r) {
      return {
        id,
        exists: false,
        available: false,
        published: false,
        stock: 0,
        price: 0,
        title: '',
        image: '',
        reason: 'This item has been removed and is no longer available.',
      };
    }

    const sellerActive =
      r.seller_status === 'Approved' &&
      r.seller_account_status === 'Active' &&
      Boolean(r.category_active);
    const isPublished = Boolean(r.published) && !r.moderated_reason;
    const stock = Math.max(0, Number(r.stock || 0));
    const available = sellerActive && isPublished && stock > 0;
    const images = JSON.parse(r.images_json || '[]') as string[];

    let reason = '';
    if (!sellerActive || !isPublished) {
      reason = 'This item is no longer available for purchase.';
    } else if (stock <= 0) {
      reason = 'Sold out — this item is no longer available.';
    }

    return {
      id,
      exists: true,
      available,
      published: isPublished,
      stock,
      price: Number(r.price),
      title: r.title,
      image: images[0] || '',
      reason,
    };
  });

  return res.json({ items });
});

marketplaceRouter.get('/products/:id', (req: Request, res: Response) => {
  const id = parsePositiveIntId(req.params.id);
  if (!id) {
    return res.status(400).json({ error: 'Invalid product ID.' });
  }

  const row = db.prepare(`${PRODUCT_BASE_SELECT} AND p.id = ?`).get(id) as Record<string, any> | undefined;
  if (!row) {
    return res.status(404).json({ error: 'Product not found or currently unavailable.' });
  }

  const reviews = db
    .prepare(
      `SELECT r.id, r.product_id AS productId, r.order_id AS orderId, r.buyer_id AS buyerId,
              u.full_name AS buyerName, r.rating, r.comment, r.seller_response AS sellerResponse, r.created_at AS createdAt
       FROM reviews r
       JOIN users u ON u.id = r.buyer_id
       WHERE r.product_id = ?
         AND COALESCE(r.is_public_hidden, 0) = 0
       ORDER BY r.created_at DESC
       LIMIT 100`
    )
    .all(id);

  let eligibleOrderId: number | null = null;
  if (req.authUser && req.authUser.role === 'buyer') {
    const eligible = db
      .prepare(
        `SELECT o.id
         FROM orders o
         JOIN order_items oi ON oi.order_id = o.id
         LEFT JOIN reviews r ON r.order_id = o.id AND r.product_id = oi.product_id AND r.buyer_id = o.buyer_id
         WHERE o.buyer_id = ?
           AND oi.product_id = ?
           AND o.order_status = 'Completed'
           AND r.id IS NULL
         ORDER BY o.created_at DESC
         LIMIT 1`
      )
      .get(req.authUser.id, id) as { id: number } | undefined;
    eligibleOrderId = eligible?.id ?? null;
  }

  const [enrichedProduct] = attachActivePromosToProducts([formatProductRow(row)], req.authUser?.id ?? null);

  return res.json({
    product: enrichedProduct,
    reviews,
    eligibleOrderId,
  });
});

marketplaceRouter.get('/sellers', async (req: Request, res: Response) => {
  const q = sanitizeText(req.query.q, 120);
  const categoryFilter = sanitizeText(req.query.category, 80);
  const cacheKey = `marketplace:sellers:${categoryFilter.toLowerCase() || 'all'}:${q.toLowerCase()}`;
  const cached = await cacheGetJson<{ sellers: any[] }>(cacheKey);
  if (cached) {
    setPublicCacheHeaders(res, 30, 60);
    res.setHeader('X-Cache', 'HIT');
    return res.json(cached);
  }

  let sql = `
    SELECT sp.id, sp.user_id AS userId, sp.business_name AS businessName,
           sp.description, sp.categories_json AS categoriesJson,
           sp.location_city AS locationCity, sp.storefront_image AS storefrontImage,
           sp.business_photos_json AS businessPhotosJson,
           sp.verified_badge AS verifiedBadge, sp.phone,
           sp.momo_enabled AS momoEnabled, sp.bank_enabled AS bankEnabled,
           sp.paystack_subaccount_code AS paystackSubaccountCode,
           sp.agreement_accepted AS agreementAccepted,
           (SELECT COUNT(*)
            FROM products p
            WHERE p.seller_id = sp.user_id
              AND p.published = 1
              AND p.moderated_reason IS NULL) AS productCount
    FROM seller_profiles sp
    JOIN users u ON u.id = sp.user_id
    WHERE sp.application_status = 'Approved' AND u.account_status = 'Active'
  `;
  const params: any[] = [];
  if (q) {
    sql += ` AND (sp.business_name LIKE ? OR sp.description LIKE ? OR sp.location_city LIKE ? OR sp.categories_json LIKE ?)`;
    const pattern = `%${q}%`;
    params.push(pattern, pattern, pattern, pattern);
  }
  if (categoryFilter) {
    sql += ` AND LOWER(sp.categories_json) LIKE ?`;
    params.push(`%${categoryFilter.toLowerCase()}%`);
  }
  sql += ` ORDER BY sp.verified_badge DESC, productCount DESC, sp.updated_at DESC`;

  const previewStmt = db.prepare(
    `SELECT id, title, price, images_json AS imagesJson
     FROM products
     WHERE seller_id = ? AND published = 1 AND moderated_reason IS NULL
     ORDER BY created_at DESC
     LIMIT 3`
  );

  const sellers = (db.prepare(sql).all(...params) as Record<string, any>[]).map((s) => {
    const previewProducts = (previewStmt.all(s.userId) as Record<string, any>[]).map((p) => {
      const imgs = JSON.parse(p.imagesJson || '[]') as string[];
      return {
        id: p.id,
        title: p.title,
        price: Number(p.price),
        image: imgs[0] || '',
      };
    });
    return {
      id: s.id,
      userId: s.userId,
      businessName: s.businessName,
      description: s.description,
      categories: JSON.parse(s.categoriesJson || '[]'),
      locationCity: s.locationCity,
      storefrontImage: s.storefrontImage,
      businessPhotos: JSON.parse(s.businessPhotosJson || '[]'),
      verifiedBadge: Boolean(s.verifiedBadge),
      phone: s.phone,
      momoEnabled: Boolean(s.momoEnabled),
      bankEnabled: Boolean(s.bankEnabled),
      paystackEnabled: Boolean(isPaystackConfigured() && s.paystackSubaccountCode && s.agreementAccepted),
      productCount: Number(s.productCount || 0),
      previewProducts,
    };
  });

  const payload = { sellers };
  cacheSetSync(cacheKey, payload, 30);
  setPublicCacheHeaders(res, 30, 60);
  res.setHeader('X-Cache', 'MISS');
  return res.json(payload);
});

marketplaceRouter.get('/sellers/:sellerUserId', (req: Request, res: Response) => {
  const sellerUserId = parsePositiveIntId(req.params.sellerUserId);
  if (!sellerUserId) {
    return res.status(400).json({ error: 'Invalid seller ID.' });
  }

  const sp = db
    .prepare(
      `SELECT sp.id, sp.user_id, sp.business_name, sp.email, sp.phone, sp.description,
              sp.categories_json, sp.location_city, sp.delivery_pickup_notes,
              sp.storefront_image, sp.business_photos_json, sp.verified_badge,
              sp.physical_inspection_conducted, sp.physical_inspection_date,
              sp.momo_enabled, sp.bank_enabled, sp.paystack_subaccount_code, sp.agreement_accepted, sp.created_at
       FROM seller_profiles sp
       JOIN users u ON u.id = sp.user_id
       WHERE sp.user_id = ? AND sp.application_status = 'Approved' AND u.account_status = 'Active'`
    )
    .get(sellerUserId) as Record<string, any> | undefined;

  if (!sp) {
    return res.status(404).json({ error: 'Seller storefront not found or not currently active.' });
  }

  const products = attachActivePromosToProducts(
    (
      db.prepare(`${PRODUCT_BASE_SELECT} AND p.seller_id = ? ORDER BY p.created_at DESC`).all(sellerUserId) as Record<
        string,
        any
      >[]
    ).map(formatProductRow),
    req.authUser?.id ?? null
  );

  const orderStats = db
    .prepare(
      `SELECT
         COUNT(*) AS totalOrders,
         SUM(CASE WHEN order_status = 'Completed' THEN 1 ELSE 0 END) AS completedOrders,
         SUM(CASE WHEN order_status != 'Cancelled' THEN 1 ELSE 0 END) AS nonCancelledOrders,
         SUM(CASE WHEN order_status = 'Completed' AND delivery_confirmed_by IN ('seller_pin', 'buyer') THEN 1 ELSE 0 END) AS pinVerifiedOrders
       FROM orders
       WHERE seller_id = ?`
    )
    .get(sellerUserId) as Record<string, any> | undefined;

  const openRefundDisputes = (
    db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM refund_requests
         WHERE seller_id = ? AND stage NOT IN ('Refunded', 'Admin Rejected', 'Cancelled')`
      )
      .get(sellerUserId) as { cnt: number }
  ).cnt;

  const openComplaints = (
    db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM complaints
         WHERE target_seller_id = ? AND status NOT IN ('Resolved', 'Closed')`
      )
      .get(sellerUserId) as { cnt: number }
  ).cnt;

  const ratingStats = db
    .prepare(
      `SELECT AVG(r.rating) AS avgRating, COUNT(*) AS reviewCount
       FROM reviews r
       JOIN products p ON p.id = r.product_id
       WHERE p.seller_id = ? AND COALESCE(r.is_public_hidden, 0) = 0`
    )
    .get(sellerUserId) as { avgRating: number | null; reviewCount: number } | undefined;

  const completedOrdersCount = Number(orderStats?.completedOrders || 0);
  const nonCancelledOrdersCount = Number(orderStats?.nonCancelledOrders || 0);
  const deliverySuccessRate =
    nonCancelledOrdersCount > 0
      ? Number(((completedOrdersCount / nonCancelledOrdersCount) * 100).toFixed(0))
      : null;
  const paystackEnabled = Boolean(
    isPaystackConfigured() && sp.paystack_subaccount_code && sp.agreement_accepted
  );

  return res.json({
    seller: {
      id: sp.id,
      userId: sp.user_id,
      businessName: sp.business_name,
      email: sp.email,
      phone: sp.phone,
      description: sp.description,
      categories: JSON.parse(sp.categories_json || '[]'),
      locationCity: sp.location_city,
      deliveryPickupNotes: sp.delivery_pickup_notes,
      storefrontImage: sp.storefront_image,
      businessPhotos: JSON.parse(sp.business_photos_json || '[]'),
      verifiedBadge: Boolean(sp.verified_badge),
      momoEnabled: Boolean(sp.momo_enabled),
      bankEnabled: Boolean(sp.bank_enabled),
      paystackEnabled,
      createdAt: sp.created_at,
      trustMetrics: {
        verifiedBadge: Boolean(sp.verified_badge),
        physicalInspectionConducted: Boolean(sp.physical_inspection_conducted),
        physicalInspectionDate: sp.physical_inspection_date || null,
        paystackEnabled,
        completedOrdersCount,
        pinVerifiedOrdersCount: Number(orderStats?.pinVerifiedOrders || 0),
        deliverySuccessRate,
        unresolvedDisputesCount: Number(openRefundDisputes || 0) + Number(openComplaints || 0),
        avgRating:
          ratingStats?.avgRating !== null && ratingStats?.avgRating !== undefined
            ? Number(Number(ratingStats.avgRating).toFixed(1))
            : null,
        reviewCount: Number(ratingStats?.reviewCount || 0),
        memberSince: sp.created_at,
      },
    },
    products,
  });
});

marketplaceRouter.post('/promo/availability', (req: Request, res: Response) => {
  const rawIds = Array.isArray(req.body?.productIds) ? req.body.productIds : [];
  const productIds = rawIds.map((v: any) => Number(v)).filter((n: number) => Number.isInteger(n) && n > 0);
  const hasAvailablePromo = hasActivePromotionsForCart(productIds, req.authUser?.id ?? null);
  return res.json({ hasAvailablePromo });
});

marketplaceRouter.post('/pricing/evaluate', publicLookupLimiter, (req: Request, res: Response) => {
  const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
  if (rawItems.length === 0) {
    return res.json({
      appliedPromos: [],
      items: [],
      subtotalAmount: 0,
      discountAmount: 0,
      finalTotalAmount: 0,
    });
  }
  const codes = normalizePromoCodesInput(req.body?.codes, req.body?.code);
  try {
    const evaluation = evaluateCartPromotions({
      items: rawItems,
      promoCodes: codes,
      buyerId: req.authUser?.id ?? null,
      requireStock: false,
    });
    return res.json({
      appliedPromos: evaluation.appliedPromos,
      items: evaluation.items.map((it) => ({
        productId: it.productId,
        title: it.title,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        originalLineTotal: it.originalLineTotal,
        appliedPromoCode: it.appliedPromoCode,
        appliedPromoTitle: it.appliedPromoTitle,
        discountSource: it.discountSource,
        discountPercent: it.discountPercent,
        discountAmount: it.discountAmount,
        finalLineTotal: it.finalLineTotal,
      })),
      subtotalAmount: evaluation.subtotalAmount,
      discountAmount: evaluation.totalDiscountAmount,
      finalTotalAmount: evaluation.finalTotalAmount,
    });
  } catch (err: any) {
    return res.status(400).json({
      error: err?.message || 'Could not calculate cart discounts.',
    });
  }
});

marketplaceRouter.post('/promo/validate', publicLookupLimiter, (req: Request, res: Response) => {
  const codes = normalizePromoCodesInput(req.body?.codes, req.body?.code);
  if (codes.length === 0) {
    return res.status(400).json({ error: 'Please enter a promotional code.' });
  }

  const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
  if (rawItems.length === 0) {
    return res.status(400).json({
      error: 'Add products to your cart before applying a promotional code.',
    });
  }

  try {
    const evaluation = evaluateCartPromotions({
      items: rawItems,
      promoCodes: codes,
      buyerId: req.authUser?.id ?? null,
      requireStock: false,
    });

    const primary = evaluation.appliedPromos[evaluation.appliedPromos.length - 1];
    return res.json({
      valid: true,
      code: primary?.code || codes[0],
      discountPercent: primary?.discountPercent || 0,
      appliedPromos: evaluation.appliedPromos,
      items: evaluation.items.map((it) => ({
        productId: it.productId,
        title: it.title,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        originalLineTotal: it.originalLineTotal,
        appliedPromoCode: it.appliedPromoCode,
        appliedPromoTitle: it.appliedPromoTitle,
        discountSource: it.discountSource,
        discountPercent: it.discountPercent,
        discountAmount: it.discountAmount,
        finalLineTotal: it.finalLineTotal,
      })),
      subtotalAmount: evaluation.subtotalAmount,
      discountAmount: evaluation.totalDiscountAmount,
      finalTotalAmount: evaluation.finalTotalAmount,
    });
  } catch (err: any) {
    return res.status(400).json({
      error: err?.message || 'This promotional code is invalid or does not apply to your cart.',
    });
  }
});

marketplaceRouter.get('/track/:reference', liveTrackLimiter, (req: Request, res: Response) => {
  const ref = sanitizeText(req.params.reference, 40).toUpperCase();
  if (!ref) {
    return res.status(400).json({ error: 'Please enter a valid order tracking code.' });
  }

  const order = db
    .prepare(
      `SELECT o.id, o.order_reference, o.buyer_id, o.seller_id, o.fulfillment_method, o.order_status,
              o.delivery_address, o.tracking_stage, o.tracking_location, o.tracking_note,
              o.estimated_delivery, o.courier_contact, o.courier_name, o.waybill_number,
              o.delivery_confirmed_by, o.delivery_confirmed_at,
              o.rider_tracking_active, o.rider_lat, o.rider_lng, o.rider_heading,
              o.rider_speed_kmh, o.rider_updated_at,
              o.pickup_lat, o.pickup_lng, o.dropoff_lat, o.dropoff_lng,
              o.created_at, o.updated_at,
              sp.user_id AS seller_user_id, sp.business_name AS seller_business_name,
              sp.verified_badge AS seller_verified_badge, sp.location_city AS seller_location_city,
              sp.physical_address AS seller_physical_address, sp.phone AS seller_phone,
              p.status AS payment_status
       FROM orders o
       JOIN seller_profiles sp ON sp.user_id = o.seller_id
       LEFT JOIN payments p ON p.order_id = o.id
       WHERE UPPER(o.order_reference) = ?`
    )
    .get(ref) as Record<string, any> | undefined;

  if (!order) {
    return res.status(404).json({
      error: `No order found matching code "${ref}". Check your order reference and try again.`,
    });
  }

  const items = db
    .prepare(
      `SELECT product_title AS productTitle, selected_variation AS selectedVariation,
              quantity, product_image AS productImage
       FROM order_items WHERE order_id = ?`
    )
    .all(order.id);

  const trackingEvents = db
    .prepare(
      `SELECT ote.id, ote.stage, ote.location, ote.note, ote.courier_name AS courierName,
              ote.waybill_number AS waybillNumber, u.role AS actorRole, ote.created_at AS createdAt
       FROM order_tracking_events ote
       JOIN users u ON u.id = ote.actor_user_id
       WHERE ote.order_id = ?
       ORDER BY ote.created_at DESC, ote.id DESC`
    )
    .all(order.id);

  const fallbackCoords = resolveOrderCoordinatesSync(
    order.seller_location_city || order.seller_physical_address || '',
    order.fulfillment_method === 'Pickup'
      ? order.seller_location_city || order.seller_physical_address || ''
      : order.delivery_address || order.tracking_location || ''
  );

  const pickupLat =
    order.pickup_lat !== null && order.pickup_lat !== undefined
      ? Number(order.pickup_lat)
      : fallbackCoords.pickupLat;
  const pickupLng =
    order.pickup_lng !== null && order.pickup_lng !== undefined
      ? Number(order.pickup_lng)
      : fallbackCoords.pickupLng;
  const rawDropoffLat =
    order.dropoff_lat !== null && order.dropoff_lat !== undefined
      ? Number(order.dropoff_lat)
      : fallbackCoords.dropoffLat;
  const rawDropoffLng =
    order.dropoff_lng !== null && order.dropoff_lng !== undefined
      ? Number(order.dropoff_lng)
      : fallbackCoords.dropoffLng;

  const isAuthorizedViewer = Boolean(
    req.authUser &&
      (req.authUser.id === order.buyer_id ||
        req.authUser.id === order.seller_id ||
        req.authUser.role === 'admin')
  );
  const publicDropoff = isAuthorizedViewer
    ? { lat: rawDropoffLat, lng: rawDropoffLng }
    : quantizePublicCoordinate(rawDropoffLat, rawDropoffLng);

  return res.json({
    tracking: {
      orderReference: order.order_reference,
      fulfillmentMethod: order.fulfillment_method,
      orderStatus: order.order_status,
      paymentStatus: order.payment_status || 'Not Reported',
      trackingStage: order.tracking_stage || 'Order Placed',
      trackingLocation: order.tracking_location || '',
      trackingNote: order.tracking_note || '',
      estimatedDelivery: order.estimated_delivery || '',
      courierContact: order.courier_contact || '',
      courierName: order.courier_name || '',
      waybillNumber: order.waybill_number || '',
      deliveryConfirmedBy: order.delivery_confirmed_by || '',
      deliveryConfirmedAt: order.delivery_confirmed_at || null,
      riderTrackingActive: Boolean(order.rider_tracking_active),
      riderLat:
        order.rider_lat !== null && order.rider_lat !== undefined ? Number(order.rider_lat) : null,
      riderLng:
        order.rider_lng !== null && order.rider_lng !== undefined ? Number(order.rider_lng) : null,
      riderHeading:
        order.rider_heading !== null && order.rider_heading !== undefined
          ? Number(order.rider_heading)
          : null,
      riderSpeedKmh:
        order.rider_speed_kmh !== null && order.rider_speed_kmh !== undefined
          ? Number(order.rider_speed_kmh)
          : null,
      riderUpdatedAt: order.rider_updated_at || null,
      pickupLat,
      pickupLng,
      dropoffLat: publicDropoff.lat,
      dropoffLng: publicDropoff.lng,
      createdAt: order.created_at,
      updatedAt: order.updated_at,
      seller: {
        userId: order.seller_user_id,
        businessName: order.seller_business_name,
        verifiedBadge: Boolean(order.seller_verified_badge),
        locationCity: order.seller_location_city || '',
        phone: order.seller_phone || '',
      },
      items,
      trackingEvents,
    },
  });
});

marketplaceRouter.get('/route', liveTrackLimiter, async (req: Request, res: Response) => {
  const fromLat = Number(req.query.fromLat);
  const fromLng = Number(req.query.fromLng);
  const toLat = Number(req.query.toLat);
  const toLng = Number(req.query.toLng);

  if (!isValidLatLng(fromLat, fromLng) || !isValidLatLng(toLat, toLng)) {
    return res.status(400).json({ error: 'Invalid route coordinates.' });
  }

  const route = await fetchOsrmDrivingRoute(fromLat, fromLng, toLat, toLng);
  return res.json({ route });
});

function lookupActiveRiderTrip(rawToken: unknown) {
  const token = sanitizeText(rawToken, 160);
  if (!token || token.length < 16) return null;
  const tokenHash = hashToken(token);
  return db
    .prepare(
      `SELECT o.*, sp.business_name AS seller_business_name, sp.location_city AS seller_location_city,
              sp.phone AS seller_phone
       FROM orders o
       JOIN seller_profiles sp ON sp.user_id = o.seller_id
       WHERE o.rider_token_hash = ?
         AND o.rider_token_hash != ''
         AND o.order_status NOT IN ('Completed', 'Cancelled')`
    )
    .get(tokenHash) as Record<string, any> | undefined;
}

marketplaceRouter.get('/rider-trip', liveTrackLimiter, (req: Request, res: Response) => {
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  const order = lookupActiveRiderTrip(req.query.token);
  if (!order) {
    return res.status(404).json({
      error: 'This rider GPS link is invalid, expired, or has already been completed.',
    });
  }

  const fallbackCoords = resolveOrderCoordinatesSync(
    order.seller_location_city || '',
    order.delivery_address || order.tracking_location || ''
  );
  const buyerFirstName = String(order.buyer_name || 'Customer').trim().split(/\s+/)[0] || 'Customer';

  return res.json({
    trip: {
      orderReference: order.order_reference,
      sellerBusinessName: order.seller_business_name,
      sellerLocationCity: order.seller_location_city || '',
      sellerPhone: order.seller_phone || '',
      fulfillmentMethod: order.fulfillment_method,
      buyerFirstName,
      buyerPhone: order.buyer_phone || '',
      deliveryAddress: order.delivery_address || '',
      deliveryNotes: order.delivery_notes || '',
      orderStatus: order.order_status,
      trackingStage: order.tracking_stage || 'Order Placed',
      courierName: order.courier_name || '',
      waybillNumber: order.waybill_number || '',
      riderTrackingActive: Boolean(order.rider_tracking_active),
      riderLat:
        order.rider_lat !== null && order.rider_lat !== undefined ? Number(order.rider_lat) : null,
      riderLng:
        order.rider_lng !== null && order.rider_lng !== undefined ? Number(order.rider_lng) : null,
      riderHeading:
        order.rider_heading !== null && order.rider_heading !== undefined
          ? Number(order.rider_heading)
          : null,
      riderSpeedKmh:
        order.rider_speed_kmh !== null && order.rider_speed_kmh !== undefined
          ? Number(order.rider_speed_kmh)
          : null,
      riderUpdatedAt: order.rider_updated_at || null,
      pickupLat: order.pickup_lat ?? fallbackCoords.pickupLat,
      pickupLng: order.pickup_lng ?? fallbackCoords.pickupLng,
      dropoffLat: order.dropoff_lat ?? fallbackCoords.dropoffLat,
      dropoffLng: order.dropoff_lng ?? fallbackCoords.dropoffLng,
      hasDeliveryPin: Boolean(order.delivery_pin),
      deliveryConfirmedAt: order.delivery_confirmed_at || null,
    },
  });
});

marketplaceRouter.post('/rider-trip/location', riderLocationLimiter, (req: Request, res: Response) => {
  const order = lookupActiveRiderTrip(req.body?.token);
  if (!order) {
    return res.status(404).json({ error: 'This rider GPS link is invalid or expired.' });
  }
  if (order.order_status === 'Cancelled' || order.order_status === 'Completed') {
    return res.status(409).json({
      error: `This order is already marked ${order.order_status}. Live GPS sharing has ended.`,
    });
  }

  const action = sanitizeText(req.body?.action, 32) || 'update';
  if (!['start', 'update', 'stop', 'mark_delivered'].includes(action)) {
    return res.status(400).json({ error: 'Invalid rider trip action.' });
  }

  if (action === 'stop') {
    db.prepare(
      `UPDATE orders SET rider_tracking_active = 0, updated_at = datetime('now') WHERE id = ?`
    ).run(order.id);
    return res.json({
      ok: true,
      riderTrackingActive: false,
      trackingStage: order.tracking_stage,
      message: 'Live GPS location sharing paused.',
    });
  }

  if (action === 'mark_delivered') {
    const nextStage = 'Delivered (Awaiting Buyer Confirmation)';
    db.transaction(() => {
      db.prepare(
        `UPDATE orders
         SET tracking_stage = ?, rider_tracking_active = 0, updated_at = datetime('now')
         WHERE id = ?`
      ).run(nextStage, order.id);

      db.prepare(
        `INSERT INTO order_tracking_events (order_id, stage, location, note, courier_name, waybill_number, actor_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        order.id,
        nextStage,
        order.delivery_address || order.tracking_location || 'Customer Drop-off',
        'Dispatch rider marked parcel delivered — awaiting buyer receipt confirmation or 6-digit Handover PIN.',
        order.courier_name || 'Dispatch Rider',
        order.waybill_number || '',
        order.seller_id
      );

      createNotification({
        userId: order.buyer_id,
        title: `Confirm Order ${order.order_reference} Received`,
        message: `Your rider marked order ${order.order_reference} delivered. Tap to confirm if received safely.`,
        link: `/buyer-dashboard/orders/${order.id}`,
        type: 'order_update',
      });
    })();

    return res.json({
      ok: true,
      riderTrackingActive: false,
      trackingStage: nextStage,
      message: 'Marked as Delivered (Awaiting Buyer Confirmation). Buyer has been notified.',
    });
  }

  const lat = Number(req.body?.lat);
  const lng = Number(req.body?.lng);
  if (!isValidLatLng(lat, lng)) {
    return res.status(400).json({ error: 'Valid GPS latitude and longitude are required.' });
  }

  const rawHeading = req.body?.heading;
  const heading =
    rawHeading !== undefined && rawHeading !== null && Number.isFinite(Number(rawHeading))
      ? ((Number(rawHeading) % 360) + 360) % 360
      : order.rider_heading ?? 0;

  const rawSpeed = req.body?.speedKmh;
  const speedKmh =
    rawSpeed !== undefined && rawSpeed !== null && Number.isFinite(Number(rawSpeed))
      ? Math.max(0, Math.min(220, Number(Number(rawSpeed).toFixed(1))))
      : 0;

  const rawAcc = req.body?.accuracy;
  const accuracy =
    rawAcc !== undefined && rawAcc !== null && Number.isFinite(Number(rawAcc))
      ? Math.max(0, Math.min(5000, Math.round(Number(rawAcc))))
      : null;

  const shouldPromoteToOutForDelivery =
    action === 'start' &&
    ![
      'Out for Delivery',
      'Dispatched / In Transit',
      'Delivered (Awaiting Buyer Confirmation)',
      'Delivered / Completed',
    ].includes(order.tracking_stage || '');

  const nextStage = shouldPromoteToOutForDelivery
    ? 'Out for Delivery'
    : order.tracking_stage || 'Out for Delivery';

  const nowIso = new Date().toISOString();

  db.transaction(() => {
    db.prepare(
      `UPDATE orders
       SET rider_tracking_active = 1,
           rider_lat = ?,
           rider_lng = ?,
           rider_heading = ?,
           rider_speed_kmh = ?,
           rider_accuracy = ?,
           rider_updated_at = ?,
           tracking_stage = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      Number(lat.toFixed(6)),
      Number(lng.toFixed(6)),
      Number(Number(heading).toFixed(1)),
      speedKmh,
      accuracy,
      nowIso,
      nextStage,
      order.id
    );

    if (shouldPromoteToOutForDelivery) {
      db.prepare(
        `INSERT INTO order_tracking_events (order_id, stage, location, note, courier_name, waybill_number, actor_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        order.id,
        'Out for Delivery',
        'Live Rider GPS Started',
        'Dispatch rider started live GPS tracking on the road.',
        order.courier_name || 'Dispatch Rider',
        order.waybill_number || '',
        order.seller_id
      );

      createNotification({
        userId: order.buyer_id,
        title: `Rider En Route: ${order.order_reference}`,
        message: `Live 3D motorbike tracking is now active for order ${order.order_reference}.`,
        link: `/track-order?code=${order.order_reference}`,
        type: 'tracking_update',
      });
    }
  })();

  return res.json({
    ok: true,
    riderTrackingActive: true,
    trackingStage: nextStage,
    riderLat: Number(lat.toFixed(6)),
    riderLng: Number(lng.toFixed(6)),
    riderHeading: Number(Number(heading).toFixed(1)),
    riderSpeedKmh: speedKmh,
    riderUpdatedAt: nowIso,
  });
});

marketplaceRouter.post('/rider-trip/verify-pin', riderPinLimiter, (req: Request, res: Response) => {
  const order = lookupActiveRiderTrip(req.body?.token);
  if (!order) {
    return res.status(404).json({ error: 'This rider GPS link is invalid or expired.' });
  }
  if (order.order_status === 'Cancelled' || order.order_status === 'Completed') {
    return res.status(409).json({
      error: `This order is already marked ${order.order_status}.`,
    });
  }

  const pin = sanitizeText(req.body?.deliveryPin, 20);
  if (!order.delivery_pin) {
    return res.status(400).json({
      error: 'A 6-digit Buyer Delivery PIN has not been generated for this order yet.',
    });
  }
  if (!pin || !safeTimingEqual(pin, String(order.delivery_pin))) {
    return res.status(400).json({
      error: 'Incorrect 6-digit Buyer Handover PIN. Please check with the buyer and try again.',
    });
  }

  const confirmedAt = new Date().toISOString();
  db.transaction(() => {
    db.prepare(
      `UPDATE orders
       SET order_status = 'Completed',
           tracking_stage = 'Delivered / Completed',
           delivery_confirmed_by = 'seller_pin',
           delivery_confirmed_at = ?,
           rider_tracking_active = 0,
           rider_token_hash = '',
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(confirmedAt, order.id);

    db.prepare(
      `INSERT INTO order_tracking_events (order_id, stage, location, note, courier_name, waybill_number, actor_user_id)
       VALUES (?, 'Delivered / Completed', ?, ?, ?, ?, ?)`
    ).run(
      order.id,
      order.delivery_address || order.tracking_location || 'Customer Drop-off',
      'Handover verified on-site with buyer 6-digit Delivery PIN by dispatch rider.',
      order.courier_name || 'Dispatch Rider',
      order.waybill_number || '',
      order.seller_id
    );

    const payRow = db
      .prepare(`SELECT id, status, gateway_verified, escrow_status FROM payments WHERE order_id = ?`)
      .get(order.id) as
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
             escrow_release_trigger = 'rider_pin',
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(payRow.id);

      db.prepare(
        `INSERT INTO payment_history (payment_id, action, status, actor_user_id, notes)
         VALUES (?, 'Escrow Released on Delivery Handover', ?, ?, 'Funds released upon rider 6-digit Buyer Handover PIN verification.')`
      ).run(payRow.id, payRow.status, order.seller_id);
    }

    createNotification({
      userId: order.buyer_id,
      title: `Order Delivered: ${order.order_reference}`,
      message: `Your order ${order.order_reference} handover was confirmed with your 6-digit PIN.`,
      link: `/buyer-dashboard/orders/${order.id}`,
      type: 'order_completed',
    });

    createNotification({
      userId: order.seller_id,
      title: `Rider Completed Delivery: ${order.order_reference}`,
      message: `Dispatch rider verified buyer PIN and completed order ${order.order_reference}. Escrow protection has been released.`,
      link: `/seller-dashboard?tab=payments`,
      type: 'order_completed',
    });
  })();

  return res.json({
    ok: true,
    orderStatus: 'Completed',
    trackingStage: 'Delivered / Completed',
    message: 'Buyer Handover PIN verified! Order marked Completed and live GPS tracking ended.',
  });
});

function formatPublicReviewerName(rawName: unknown): string {
  const cleaned = String(rawName || '').trim();
  if (!cleaned) return 'Verified Buyer';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 24);
  }
  const first = parts[0].slice(0, 24);
  const lastInitial = parts[parts.length - 1][0]?.toUpperCase() || '';
  return lastInitial ? `${first} ${lastInitial}.` : first;
}

function buildPublicSiteInfo() {
  const contactName = getPlatformSetting('support_contact_name', 'Michael Aidoo') || 'Michael Aidoo';
  const email = getPlatformSetting('support_email', SINGLE_ADMIN_EMAIL) || SINGLE_ADMIN_EMAIL;
  const phone = getPlatformSetting('support_phone', '0205283752') || '0205283752';
  const whatsappDisplay = getPlatformSetting('support_whatsapp', '+233205283752') || '+233205283752';
  const supportHours =
    getPlatformSetting('support_hours', 'Monday – Saturday, 8:00 AM – 6:00 PM GMT') ||
    'Monday – Saturday, 8:00 AM – 6:00 PM GMT';
  const operatingRegion =
    getPlatformSetting('operating_region', 'Ghana (Online Multi-Vendor Marketplace)') ||
    'Ghana (Online Multi-Vendor Marketplace)';
  const publicGatewayNotice =
    getPlatformSetting(
      'public_gateway_notice',
      'Online Mobile Money (MTN MoMo, Telecel Cash, AT Money) and Card checkout is supported where active payment gateway settlement is enabled.'
    ) || '';

  const digits = whatsappDisplay.replace(/[^0-9]/g, '');
  const whatsappUrl = digits
    ? `https://wa.me/${digits}?text=${encodeURIComponent('Hello AIDOOMART, I would like assistance with the marketplace.')}`
    : '';

  const stats = db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM seller_profiles sp JOIN users u ON u.id = sp.user_id WHERE sp.application_status = 'Approved' AND u.account_status = 'Active') AS approvedSellers,
        (SELECT COUNT(*) FROM products p JOIN seller_profiles sp ON sp.user_id = p.seller_id JOIN users u ON u.id = p.seller_id WHERE p.published = 1 AND p.moderated_reason IS NULL AND sp.application_status = 'Approved' AND u.account_status = 'Active') AS publishedProducts,
        (SELECT COUNT(*) FROM reviews r WHERE COALESCE(r.is_public_hidden, 0) = 0) AS publicReviews`
    )
    .get() as { approvedSellers: number; publishedProducts: number; publicReviews: number };

  return {
    marketplaceName: 'AIDOOMART',
    liveUrl: 'https://shopaidoomart.netlify.app',
    commissionPercent: PLATFORM_FEE_PERCENT,
    paystackConfigured: isPaystackConfigured(),
    paystackLive: isPaystackConfigured() && !isPaystackTestMode(),
    support: {
      adminTitle: 'AIDOOMART Customer Support',
      contactName,
      email,
      phone,
      whatsappDisplay,
      whatsappUrl,
      supportHours,
      operatingRegion,
      publicGatewayNotice,
    },
    stats: {
      approvedSellers: Number(stats?.approvedSellers || 0),
      publishedProducts: Number(stats?.publishedProducts || 0),
      publicReviews: Number(stats?.publicReviews || 0),
    },
  };
}

marketplaceRouter.get('/site-info', async (_req: Request, res: Response) => {
  const cacheKey = 'marketplace:site-info';
  const cached = await cacheGetJson<Record<string, any>>(cacheKey);
  if (cached) {
    setPublicCacheHeaders(res, 60, 120);
    res.setHeader('X-Cache', 'HIT');
    return res.json(cached);
  }
  const payload = buildPublicSiteInfo();
  cacheSetSync(cacheKey, payload, 60);
  setPublicCacheHeaders(res, 60, 120);
  res.setHeader('X-Cache', 'MISS');
  return res.json(payload);
});

marketplaceRouter.get('/faqs', async (req: Request, res: Response) => {
  const category = sanitizeText(req.query.category, 20).toLowerCase();
  const safeCat = category && ['buyer', 'seller', 'payment'].includes(category) ? category : 'all';
  const cacheKey = `marketplace:faqs:${safeCat}`;
  const cached = await cacheGetJson<Record<string, any>>(cacheKey);
  if (cached) {
    setPublicCacheHeaders(res, 60, 120);
    res.setHeader('X-Cache', 'HIT');
    return res.json(cached);
  }
  let sql = `SELECT id, category, question, answer, sort_order AS sortOrder, updated_at AS updatedAt
             FROM faq_entries
             WHERE is_published = 1`;
  const params: any[] = [];
  if (safeCat !== 'all') {
    sql += ` AND category = ?`;
    params.push(safeCat);
  }
  sql += ` ORDER BY sort_order ASC, id ASC`;
  const faqs = db.prepare(sql).all(...params);
  const payload = { faqs, commissionPercent: PLATFORM_FEE_PERCENT };
  cacheSetSync(cacheKey, payload, 60);
  setPublicCacheHeaders(res, 60, 120);
  res.setHeader('X-Cache', 'MISS');
  return res.json(payload);
});

marketplaceRouter.get('/feedback', async (_req: Request, res: Response) => {
  const cacheKey = 'marketplace:feedback';
  const cached = await cacheGetJson<Record<string, any>>(cacheKey);
  if (cached) {
    setPublicCacheHeaders(res, 30, 60);
    res.setHeader('X-Cache', 'HIT');
    return res.json(cached);
  }
  const rows = db
    .prepare(
      `SELECT r.id, r.product_id AS productId, r.rating, r.comment,
              r.seller_response AS sellerResponse, r.created_at AS createdAt,
              u_b.full_name AS buyerFullName,
              p.title AS productTitle, p.images_json AS productImagesJson,
              sp.user_id AS sellerUserId, sp.business_name AS sellerBusinessName,
              sp.verified_badge AS sellerVerifiedBadge
       FROM reviews r
       JOIN users u_b ON u_b.id = r.buyer_id
       JOIN products p ON p.id = r.product_id
       JOIN seller_profiles sp ON sp.user_id = p.seller_id
       JOIN users u_s ON u_s.id = p.seller_id
       WHERE COALESCE(r.is_public_hidden, 0) = 0
         AND p.published = 1
         AND p.moderated_reason IS NULL
         AND sp.application_status = 'Approved'
         AND u_s.account_status = 'Active'
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT 60`
    )
    .all() as Array<Record<string, any>>;

  const agg = db
    .prepare(
      `SELECT COUNT(*) AS totalReviews, AVG(r.rating) AS avgRating
       FROM reviews r
       JOIN products p ON p.id = r.product_id
       JOIN seller_profiles sp ON sp.user_id = p.seller_id
       JOIN users u_s ON u_s.id = p.seller_id
       WHERE COALESCE(r.is_public_hidden, 0) = 0
         AND p.published = 1
         AND p.moderated_reason IS NULL
         AND sp.application_status = 'Approved'
         AND u_s.account_status = 'Active'`
    )
    .get() as { totalReviews: number; avgRating: number | null };

  const reviews = rows.map((row) => {
    let productImage = '';
    try {
      const imgs = JSON.parse(row.productImagesJson || '[]') as string[];
      productImage = imgs[0] || '';
    } catch {
      productImage = '';
    }
    return {
      id: Number(row.id),
      productId: Number(row.productId),
      productTitle: String(row.productTitle || ''),
      productImage,
      sellerUserId: Number(row.sellerUserId),
      sellerBusinessName: String(row.sellerBusinessName || ''),
      sellerVerified: Boolean(row.sellerVerifiedBadge),
      buyerDisplayName: formatPublicReviewerName(row.buyerFullName),
      rating: Number(row.rating),
      comment: String(row.comment || ''),
      sellerResponse: row.sellerResponse ? String(row.sellerResponse) : null,
      createdAt: String(row.createdAt || ''),
    };
  });

  const feedbackPayload = {
    totalReviews: Number(agg?.totalReviews || 0),
    averageRating:
      agg?.avgRating !== null && agg?.avgRating !== undefined
        ? Number(Number(agg.avgRating).toFixed(1))
        : null,
    reviews,
  };
  cacheSetSync('marketplace:feedback', feedbackPayload, 30);
  setPublicCacheHeaders(res, 30, 60);
  res.setHeader('X-Cache', 'MISS');
  return res.json(feedbackPayload);
});

marketplaceRouter.post('/reviews/:id/report', reviewReportLimiter, (req: Request, res: Response) => {
  const reviewId = parsePositiveIntId(req.params.id);
  if (!reviewId) {
    return res.status(400).json({ error: 'Invalid review ID.' });
  }

  const rawReason = sanitizeText(req.body?.reason, 100);
  const reason = VALID_REVIEW_REPORT_REASONS.includes(rawReason) ? rawReason : 'Misleading or inappropriate content';
  const details = sanitizeText(req.body?.details, 500);

  const reviewRow = db
    .prepare(
      `SELECT r.id, r.product_id, p.title AS product_title
       FROM reviews r
       JOIN products p ON p.id = r.product_id
       WHERE r.id = ? AND COALESCE(r.is_public_hidden, 0) = 0`
    )
    .get(reviewId) as { id: number; product_id: number; product_title: string } | undefined;
  if (!reviewRow) {
    return res.status(404).json({ error: 'Review not found or already removed.' });
  }

  const reporterIp = getClientIp(req);
  const reporterKey = req.authUser
    ? `u:${req.authUser.id}`
    : `ip:${hashToken(reporterIp).slice(0, 24)}`;

  try {
    db.prepare(
      `INSERT INTO review_reports (review_id, reporter_user_id, reporter_key, reason, details)
       VALUES (?, ?, ?, ?, ?)`
    ).run(reviewId, req.authUser?.id ?? null, reporterKey, reason, details);
  } catch (err: any) {
    if (String(err?.message || '').includes('UNIQUE')) {
      return res.json({
        reported: true,
        alreadyReported: true,
        message: 'You have already reported this review. Our moderation team is reviewing it.',
      });
    }
    return res.status(500).json({ error: 'Could not submit report right now. Please try again.' });
  }

  const admins = db
    .prepare(`SELECT id FROM users WHERE role = 'admin' AND account_status = 'Active'`)
    .all() as Array<{ id: number }>;
  for (const admin of admins) {
    createNotification({
      userId: admin.id,
      title: `Review Reported (#${reviewId})`,
      message: `A customer flagged a review on "${reviewRow.product_title}" for: ${reason}.`,
      link: '/myaidoo?tab=content',
      type: 'system',
    });
  }

  recordActivityLog({
    actorUserId: req.authUser?.id ?? null,
    actorEmail: req.authUser?.email ?? 'guest',
    actorRole: req.authUser?.role ?? 'guest',
    eventType: 'review_reported',
    summary: `Reported review #${reviewId} (${reason})`,
    details: details || reviewRow.product_title,
  });

  return res.status(201).json({
    reported: true,
    message: 'Thank you. This review has been flagged for our moderation team.',
  });
});

marketplaceRouter.get('/policies', async (_req: Request, res: Response) => {
  const cacheKey = 'marketplace:policies:list';
  const cached = await cacheGetJson<Record<string, any>>(cacheKey);
  if (cached) {
    setPublicCacheHeaders(res, 120, 300);
    res.setHeader('X-Cache', 'HIT');
    return res.json(cached);
  }
  const customRows = db
    .prepare(`SELECT slug, title, subtitle, updated_at AS updatedAt FROM cms_documents`)
    .all() as Array<{ slug: string; title: string; subtitle: string; updatedAt: string }>;
  const customMap = new Map(customRows.map((r) => [r.slug, r]));

  const policies = CMS_POLICY_SLUGS.map((slug) => {
    const def = DEFAULT_POLICIES[slug];
    const custom = customMap.get(slug);
    return {
      slug,
      title: custom?.title || def.title,
      subtitle: custom?.subtitle || def.subtitle,
      lastUpdated: custom?.updatedAt ? custom.updatedAt.slice(0, 10) : def.lastUpdated,
      isCustomized: Boolean(custom),
    };
  });

  const payload = { policies };
  cacheSetSync(cacheKey, payload, 120);
  setPublicCacheHeaders(res, 120, 300);
  res.setHeader('X-Cache', 'MISS');
  return res.json(payload);
});

marketplaceRouter.get('/policies/:slug', async (req: Request, res: Response) => {
  const slug = sanitizeText(req.params.slug, 40).toLowerCase();
  const def = DEFAULT_POLICIES[slug];
  if (!def) {
    return res.status(404).json({ error: 'Requested policy document was not found.' });
  }
  const cacheKey = `marketplace:policies:${slug}`;
  const cached = await cacheGetJson<Record<string, any>>(cacheKey);
  if (cached) {
    setPublicCacheHeaders(res, 120, 300);
    res.setHeader('X-Cache', 'HIT');
    return res.json(cached);
  }

  const custom = db
    .prepare(`SELECT slug, title, subtitle, sections_json AS sectionsJson, updated_at AS updatedAt FROM cms_documents WHERE slug = ?`)
    .get(slug) as { slug: string; title: string; subtitle: string; sectionsJson: string; updatedAt: string } | undefined;

  if (custom) {
    try {
      const parsedSections = JSON.parse(custom.sectionsJson || '[]');
      if (Array.isArray(parsedSections) && parsedSections.length > 0) {
        return res.json({
          policy: {
            slug,
            title: custom.title || def.title,
            subtitle: custom.subtitle || def.subtitle,
            lastUpdated: custom.updatedAt ? custom.updatedAt.slice(0, 10) : def.lastUpdated,
            isCustomized: true,
            sections: parsedSections,
          },
        });
      }
    } catch {
      // fall through to default policy if JSON is invalid
    }
  }

  const defaultPayload = {
    policy: {
      ...def,
      isCustomized: false,
    },
  };
  cacheSetSync(cacheKey, defaultPayload, 120);
  setPublicCacheHeaders(res, 120, 300);
  res.setHeader('X-Cache', 'MISS');
  return res.json(defaultPayload);
});

marketplaceRouter.post('/contact', contactFormLimiter, async (req: Request, res: Response) => {
  const honeypot = sanitizeText(req.body?.website || req.body?.companyTrap, 100);
  if (honeypot) {
    return res.status(400).json({ error: 'Unable to verify your submission. Please try again.' });
  }

  const name = sanitizeText(req.body?.name, 100);
  const email = sanitizeText(req.body?.email, 160).toLowerCase();
  const phone = sanitizeText(req.body?.phone, 32);
  const subject = sanitizeText(req.body?.subject, 160);
  const message = sanitizeText(req.body?.message, 3000);

  if (name.length < 2) {
    return res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address so we can reply to you.' });
  }
  if (subject.length < 3) {
    return res.status(400).json({ error: 'Please enter a subject (at least 3 characters).' });
  }
  if (message.length < 10) {
    return res.status(400).json({ error: 'Please enter a message of at least 10 characters.' });
  }

  const clientIp = String(req.ip || req.socket?.remoteAddress || '').slice(0, 64);

  const insertRes = db
    .prepare(
      `INSERT INTO contact_submissions (name, email, phone, subject, message, status, ip_address)
       VALUES (?, ?, ?, ?, ?, 'New', ?)`
    )
    .run(name, email, phone, subject, message, clientIp);

  const submissionId = Number(insertRes.lastInsertRowid);

  const adminUser = db
    .prepare(`SELECT id, email FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1`)
    .get() as { id: number; email: string } | undefined;

  if (adminUser) {
    createNotification({
      userId: adminUser.id,
      title: `New Contact Inquiry (#${submissionId})`,
      message: `${name} (${email}): ${subject}`,
      link: '/myaidoo?tab=content',
      type: 'contact_inquiry',
    });
  }

  recordActivityLog({
    actorUserId: req.authUser?.id ?? null,
    actorEmail: email,
    actorRole: req.authUser?.role || 'visitor',
    eventType: 'contact_form_submitted',
    summary: `Contact inquiry submitted: "${subject}"`,
    details: `${name} <${email}>${phone ? ` · ${phone}` : ''}`,
  });

  const supportEmail = getPlatformSetting('support_email', SINGLE_ADMIN_EMAIL) || SINGLE_ADMIN_EMAIL;
  enqueueJob({
    type: 'send_email',
    dedupKey: `contact_form_admin_${submissionId}`,
    payload: {
      toEmail: supportEmail,
      toName: getPlatformSetting('support_contact_name', 'Michael Aidoo') || 'AIDOOMART Support',
      subject: `AIDOOMART Contact Form #${submissionId}: ${subject}`,
      eventType: 'contact_form_admin_alert',
      headline: `New Support Message: ${subject}`,
      bodyHtml: `
        <p>A visitor submitted a message through the AIDOOMART Contact Us page:</p>
        <p><strong>Reference:</strong> #${submissionId}<br/>
           <strong>From:</strong> ${escapeHtml(name)}<br/>
           <strong>Email:</strong> ${escapeHtml(email)}<br/>
           <strong>Phone:</strong> ${escapeHtml(phone || 'Not provided')}</p>
        <p><strong>Message:</strong></p>
        <p style="white-space:pre-line;background:#F8FAFC;padding:12px;border-radius:8px;border:1px solid #E2E8F0;">${escapeHtml(message)}</p>
      `,
      ctaLabel: 'Review in Admin Dashboard',
      ctaUrl: `${getAppBaseUrl(req)}/myaidoo?tab=content`,
    },
  });

  return res.status(201).json({
    ok: true,
    submissionId,
    message:
      'Thank you for contacting AIDOOMART. Your message has been received by our support team and logged under your inquiry reference.',
  });
});

