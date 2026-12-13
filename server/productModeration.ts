import { db, createNotification, recordActivityLog } from './db.ts';

export const DEFAULT_PROHIBITED_KEYWORDS = [
  'firearm',
  'handgun',
  'rifle',
  'ammunition',
  'explosive',
  'dynamite',
  'grenade',
  'tramadol',
  'codeine',
  'cocaine',
  'heroin',
  'methamphetamine',
  'cannabis',
  'marijuana',
  'counterfeit currency',
  'fake currency',
  'card skimmer',
  'skimming device',
  'stolen property',
  'stolen phone',
  'ivory',
  'endangered wildlife',
  'cyanide',
  'rat poison',
  'spyware',
  'keylogger',
];

export type ProhibitedAutoAction = 'block' | 'flag';

export interface ModerationSettings {
  prohibitedKeywords: string[];
  prohibitedKeywordsText: string;
  prohibitedAutoAction: ProhibitedAutoAction;
  autoRemoveDuplicates: boolean;
}

export function parseKeywordsList(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of String(raw || '').split(/[\n,]+/)) {
    const cleaned = part.trim().toLowerCase().replace(/\s+/g, ' ');
    if (cleaned.length >= 2 && !seen.has(cleaned)) {
      seen.add(cleaned);
      out.push(cleaned);
    }
  }
  return out;
}

function getRawSetting(key: string): string | null {
  const row = db
    .prepare(`SELECT value FROM platform_settings WHERE key = ?`)
    .get(key) as { value: string } | undefined;
  return row ? row.value : null;
}

export function setPlatformSettingValue(key: string, value: string): void {
  db.prepare(
    `INSERT INTO platform_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
  ).run(key, value);
}

export function getModerationSettings(): ModerationSettings {
  const rawKeywords = getRawSetting('prohibited_keywords');
  const keywords =
    rawKeywords !== null ? parseKeywordsList(rawKeywords) : [...DEFAULT_PROHIBITED_KEYWORDS];

  const rawAction = (getRawSetting('prohibited_auto_action') || 'block').trim().toLowerCase();
  const prohibitedAutoAction: ProhibitedAutoAction = rawAction === 'flag' ? 'flag' : 'block';

  const rawAutoDup = (getRawSetting('auto_remove_duplicates') ?? 'true').trim().toLowerCase();
  const autoRemoveDuplicates = rawAutoDup !== 'false' && rawAutoDup !== '0';

  return {
    prohibitedKeywords: keywords,
    prohibitedKeywordsText: keywords.join(', '),
    prohibitedAutoAction,
    autoRemoveDuplicates,
  };
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function scanProhibitedContent(
  title: string,
  description: string,
  categoryName?: string,
  keywordsOverride?: string[]
): string[] {
  const keywords = keywordsOverride ?? getModerationSettings().prohibitedKeywords;
  if (keywords.length === 0) return [];
  const haystack = `${title || ''}\n${description || ''}\n${categoryName || ''}`;
  const matches: string[] = [];

  for (const kw of keywords) {
    const cleaned = kw.trim();
    if (cleaned.length < 2) continue;
    const regex = new RegExp(`\\b${escapeRegExp(cleaned)}\\b`, 'i');
    if (regex.test(haystack)) {
      matches.push(cleaned);
    }
  }

  return Array.from(new Set(matches));
}

export function normalizeProductTitle(title: string): string {
  return String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeTitleWords(title: string): Set<string> {
  const norm = normalizeProductTitle(title);
  if (!norm) return new Set();
  return new Set(norm.split(' ').filter((w) => w.length >= 2));
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function hasOverlappingImages(imagesA: string[], imagesB: string[]): boolean {
  if (!Array.isArray(imagesA) || !Array.isArray(imagesB) || imagesA.length === 0 || imagesB.length === 0) {
    return false;
  }
  const setA = new Set(imagesA.map((s) => String(s || '').trim()).filter(Boolean));
  for (const img of imagesB) {
    const clean = String(img || '').trim();
    if (clean && setA.has(clean)) return true;
  }
  return false;
}

function checkDuplicateMatch(
  candidate: { title: string; categoryId: number; price: number; images: string[] },
  original: { title: string; categoryId: number; price: number; images: string[] }
): string | null {
  const normCand = normalizeProductTitle(candidate.title);
  const normOrig = normalizeProductTitle(original.title);

  if (normCand && normOrig && normCand === normOrig) {
    return 'identical normalized product title';
  }

  const sameCat = Number(candidate.categoryId) === Number(original.categoryId);
  const samePrice = Math.abs(Number(candidate.price) - Number(original.price)) < 0.01;
  if (!sameCat || !samePrice) {
    return null;
  }

  if (hasOverlappingImages(candidate.images, original.images)) {
    return 'same category, price, and overlapping product image';
  }

  const wordsCand = tokenizeTitleWords(candidate.title);
  const wordsOrig = tokenizeTitleWords(original.title);
  if (wordsCand.size >= 2 && wordsOrig.size >= 2 && jaccardSimilarity(wordsCand, wordsOrig) >= 0.85) {
    return 'same category, price, and near-identical title';
  }

  return null;
}

export function findDuplicateProductForSeller(params: {
  sellerId: number;
  title: string;
  categoryId: number;
  price: number;
  images: string[];
  excludeProductId?: number;
}): { originalId: number; originalTitle: string; reason: string } | null {
  const rows = db
    .prepare(
      `SELECT id, category_id, title, price, images_json
       FROM products
       WHERE seller_id = ?
         AND (? IS NULL OR id != ?)
         AND COALESCE(moderation_status, 'Approved') NOT IN ('Removed - Duplicate', 'Removed - Prohibited')
       ORDER BY created_at ASC, id ASC`
    )
    .all(params.sellerId, params.excludeProductId ?? null, params.excludeProductId ?? null) as Array<{
    id: number;
    category_id: number;
    title: string;
    price: number;
    images_json: string;
  }>;

  for (const row of rows) {
    let origImages: string[] = [];
    try {
      origImages = JSON.parse(row.images_json || '[]');
    } catch {
      origImages = [];
    }
    const reason = checkDuplicateMatch(
      {
        title: params.title,
        categoryId: params.categoryId,
        price: params.price,
        images: params.images,
      },
      {
        title: row.title,
        categoryId: Number(row.category_id),
        price: Number(row.price),
        images: origImages,
      }
    );
    if (reason) {
      return {
        originalId: row.id,
        originalTitle: row.title,
        reason,
      };
    }
  }

  return null;
}

export interface LiveCatalogFlag {
  liveProhibitedMatches: string[];
  liveDuplicateOfId: number | null;
  liveDuplicateOfTitle: string | null;
}

export function computeCatalogModerationFlags(
  products: Array<{
    id: number;
    sellerId: number;
    categoryId: number;
    categoryName: string;
    title: string;
    description: string;
    price: number;
    images: string[];
    moderationStatus?: string | null;
    createdAt?: string;
  }>
): Record<number, LiveCatalogFlag> {
  const settings = getModerationSettings();
  const flags: Record<number, LiveCatalogFlag> = {};

  // Group active (non-removed) products by seller sorted oldest-first
  const bySeller = new Map<number, typeof products>();
  for (const p of products) {
    flags[p.id] = {
      liveProhibitedMatches: scanProhibitedContent(
        p.title,
        p.description,
        p.categoryName,
        settings.prohibitedKeywords
      ),
      liveDuplicateOfId: null,
      liveDuplicateOfTitle: null,
    };

    const status = p.moderationStatus || 'Approved';
    if (status === 'Removed - Duplicate' || status === 'Removed - Prohibited') {
      continue;
    }
    const list = bySeller.get(p.sellerId) || [];
    list.push(p);
    bySeller.set(p.sellerId, list);
  }

  for (const list of bySeller.values()) {
    list.sort((a, b) => {
      const timeCmp = String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
      return timeCmp !== 0 ? timeCmp : a.id - b.id;
    });

    const originals: typeof products = [];
    for (const candidate of list) {
      let matchedOrig: (typeof products)[number] | null = null;
      for (const orig of originals) {
        if (
          checkDuplicateMatch(
            {
              title: candidate.title,
              categoryId: candidate.categoryId,
              price: candidate.price,
              images: candidate.images,
            },
            {
              title: orig.title,
              categoryId: orig.categoryId,
              price: orig.price,
              images: orig.images,
            }
          )
        ) {
          matchedOrig = orig;
          break;
        }
      }
      if (matchedOrig) {
        flags[candidate.id].liveDuplicateOfId = matchedOrig.id;
        flags[candidate.id].liveDuplicateOfTitle = matchedOrig.title;
      } else {
        originals.push(candidate);
      }
    }
  }

  return flags;
}

export interface DuplicateCleanupDetail {
  duplicateProductId: number;
  duplicateTitle: string;
  originalProductId: number;
  originalTitle: string;
  sellerId: number;
  sellerBusinessName: string;
  reason: string;
  actionTaken: 'deleted' | 'unpublished_removed' | 'flagged_only';
}

export function scanAndCleanDuplicates(params: {
  autoRemove: boolean;
  adminUserId?: number | null;
  adminEmail?: string | null;
}): {
  duplicatesFound: number;
  removedCount: number;
  details: DuplicateCleanupDetail[];
} {
  const rows = db
    .prepare(
      `SELECT p.id, p.seller_id, p.category_id, p.title, p.price, p.images_json,
              p.moderation_status, p.created_at, sp.business_name AS seller_business_name
       FROM products p
       JOIN seller_profiles sp ON sp.user_id = p.seller_id
       WHERE COALESCE(p.moderation_status, 'Approved') NOT IN ('Removed - Duplicate', 'Removed - Prohibited')
       ORDER BY p.created_at ASC, p.id ASC`
    )
    .all() as Array<Record<string, any>>;

  const bySeller = new Map<number, Array<Record<string, any>>>();
  for (const r of rows) {
    const sid = Number(r.seller_id);
    const list = bySeller.get(sid) || [];
    let parsedImages: string[] = [];
    try {
      parsedImages = JSON.parse(r.images_json || '[]');
    } catch {
      parsedImages = [];
    }
    list.push({ ...r, images: parsedImages });
    bySeller.set(sid, list);
  }

  const details: DuplicateCleanupDetail[] = [];
  let removedCount = 0;

  for (const list of bySeller.values()) {
    const originals: Array<Record<string, any>> = [];
    for (const candidate of list) {
      let matched: { orig: Record<string, any>; reason: string } | null = null;
      for (const orig of originals) {
        const reason = checkDuplicateMatch(
          {
            title: candidate.title,
            categoryId: Number(candidate.category_id),
            price: Number(candidate.price),
            images: candidate.images,
          },
          {
            title: orig.title,
            categoryId: Number(orig.category_id),
            price: Number(orig.price),
            images: orig.images,
          }
        );
        if (reason) {
          matched = { orig, reason };
          break;
        }
      }

      if (!matched) {
        originals.push(candidate);
        continue;
      }

      let actionTaken: DuplicateCleanupDetail['actionTaken'] = 'flagged_only';

      if (params.autoRemove) {
        const hasOrders = db
          .prepare(`SELECT id FROM order_items WHERE product_id = ? LIMIT 1`)
          .get(candidate.id);
        const modMsg = `Automatically removed as a duplicate of listing #${matched.orig.id} ("${matched.orig.title}") — ${matched.reason}.`;

        if (hasOrders) {
          db.prepare(
            `UPDATE products
             SET published = 0,
                 moderation_status = 'Removed - Duplicate',
                 moderated_reason = ?,
                 duplicate_of_product_id = ?,
                 moderation_action_by = ?,
                 moderation_updated_at = datetime('now'),
                 updated_at = datetime('now')
             WHERE id = ?`
          ).run(modMsg, matched.orig.id, params.adminUserId ?? null, candidate.id);
          actionTaken = 'unpublished_removed';
        } else {
          db.prepare(`DELETE FROM products WHERE id = ?`).run(candidate.id);
          actionTaken = 'deleted';
        }

        removedCount += 1;

        createNotification({
          userId: Number(candidate.seller_id),
          title: 'Duplicate Listing Automatically Removed',
          message: `"${candidate.title}" (ID #${candidate.id}) was automatically removed because it duplicates your earlier listing "${matched.orig.title}" (ID #${matched.orig.id}).`,
          link: '/seller-dashboard?tab=products',
          type: 'product_moderation',
        });

        recordActivityLog({
          actorUserId: params.adminUserId ?? null,
          actorEmail: params.adminEmail || 'system',
          actorRole: params.adminUserId ? 'admin' : 'system',
          eventType: 'auto_duplicate_removal',
          summary: `Removed duplicate product "${candidate.title}" (#${candidate.id}) for ${candidate.seller_business_name}`,
          details: `Kept original #${matched.orig.id} ("${matched.orig.title}") — ${matched.reason}`,
        });
      }

      details.push({
        duplicateProductId: Number(candidate.id),
        duplicateTitle: candidate.title,
        originalProductId: Number(matched.orig.id),
        originalTitle: matched.orig.title,
        sellerId: Number(candidate.seller_id),
        sellerBusinessName: candidate.seller_business_name,
        reason: matched.reason,
        actionTaken,
      });
    }
  }

  return {
    duplicatesFound: details.length,
    removedCount,
    details,
  };
}
