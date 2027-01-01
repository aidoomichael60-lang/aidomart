import { db, createNotification } from './db.ts';
import { sendAdminAlertEmail, sendTransactionalEmail } from './email.ts';

export type BackgroundJobType = 'send_email' | 'send_admin_alert_email' | 'promo_wishlist_notify';

export interface SendEmailJobPayload {
  toEmail: string;
  toName: string;
  subject: string;
  eventType: string;
  headline: string;
  bodyHtml: string;
  ctaLabel?: string;
  ctaUrl?: string;
  dedupKey?: string;
}

export interface SendAdminAlertJobPayload {
  subject: string;
  eventType: string;
  headline: string;
  bodyHtml: string;
  ctaLabel?: string;
  ctaUrl?: string;
  dedupKey?: string;
}

export interface PromoWishlistNotifyJobPayload {
  sellerId: number;
  title: string;
  isAutomatic: boolean;
  discountPercent: number;
  appliesTo: 'all' | 'selected';
  selectedProductIds?: number[];
}

const IS_SERVERLESS = Boolean(process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME);

let workerTimer: ReturnType<typeof setInterval> | null = null;
let draining = false;

export function enqueueJob(params: {
  type: BackgroundJobType;
  payload: SendEmailJobPayload | SendAdminAlertJobPayload | PromoWishlistNotifyJobPayload;
  dedupKey?: string | null;
  delaySeconds?: number;
  maxAttempts?: number;
}): number | null {
  const dedupKey = params.dedupKey ? params.dedupKey.slice(0, 180) : null;
  if (dedupKey) {
    const existing = db
      .prepare(
        `SELECT id FROM background_jobs WHERE dedup_key = ? AND status IN ('pending', 'processing') LIMIT 1`
      )
      .get(dedupKey) as { id: number } | undefined;
    if (existing) return existing.id;
  }

  const delayMs = Math.max(0, Math.floor((params.delaySeconds || 0) * 1000));
  const runAt = new Date(Date.now() + delayMs).toISOString();
  const maxAttempts = Math.max(1, Math.min(5, Math.floor(params.maxAttempts ?? 3)));

  const res = db
    .prepare(
      `INSERT INTO background_jobs (job_type, payload_json, dedup_key, status, attempts, max_attempts, run_at)
       VALUES (?, ?, ?, 'pending', 0, ?, ?)`
    )
    .run(params.type, JSON.stringify(params.payload), dedupKey, maxAttempts, runAt);

  const jobId = Number(res.lastInsertRowid);

  // Trigger non-blocking immediate pickup on long-running Node servers
  if (!IS_SERVERLESS && delayMs === 0) {
    setImmediate(() => {
      void processDueJobs({ maxJobs: 10, timeBudgetMs: 8000 });
    });
  }

  return jobId;
}

async function executeJob(jobType: string, payloadJson: string): Promise<void> {
  const payload = JSON.parse(payloadJson || '{}');

  if (jobType === 'send_email') {
    const p = payload as SendEmailJobPayload;
    const res = await sendTransactionalEmail({
      toEmail: p.toEmail,
      toName: p.toName,
      subject: p.subject,
      eventType: p.eventType,
      headline: p.headline,
      bodyHtml: p.bodyHtml,
      ctaLabel: p.ctaLabel,
      ctaUrl: p.ctaUrl,
      dedupKey: p.dedupKey,
    });
    if (!res.delivered && res.status === 'failed') {
      throw new Error(res.error || 'Email delivery failed');
    }
    return;
  }

  if (jobType === 'send_admin_alert_email') {
    const p = payload as SendAdminAlertJobPayload;
    await sendAdminAlertEmail({
      subject: p.subject,
      eventType: p.eventType,
      headline: p.headline,
      bodyHtml: p.bodyHtml,
      ctaLabel: p.ctaLabel,
      ctaUrl: p.ctaUrl,
      dedupKey: p.dedupKey,
    });
    return;
  }

  if (jobType === 'promo_wishlist_notify') {
    const p = payload as PromoWishlistNotifyJobPayload;
    const rows = db
      .prepare(
        `SELECT wi.buyer_id, wi.product_id, p.title
         FROM wishlist_items wi
         JOIN products p ON p.id = wi.product_id
         WHERE p.seller_id = ? AND p.published = 1 AND p.moderated_reason IS NULL`
      )
      .all(Number(p.sellerId)) as Array<{ buyer_id: number; product_id: number; title: string }>;

    const targetSet =
      p.appliesTo === 'selected' && Array.isArray(p.selectedProductIds)
        ? new Set(p.selectedProductIds.map(Number))
        : null;

    const byBuyer = new Map<number, Array<{ productId: number; title: string }>>();
    for (const r of rows) {
      if (targetSet && !targetSet.has(Number(r.product_id))) continue;
      const list = byBuyer.get(r.buyer_id) || [];
      list.push({ productId: Number(r.product_id), title: String(r.title) });
      byBuyer.set(r.buyer_id, list);
    }

    db.transaction(() => {
      for (const [buyerId, items] of byBuyer.entries()) {
        const first = items[0];
        const extraCount =
          items.length > 1
            ? ` and ${items.length - 1} other saved item${items.length > 2 ? 's' : ''}`
            : '';
        createNotification({
          userId: buyerId,
          title: p.isAutomatic ? `Sale Live: ${p.discountPercent}% OFF!` : 'Exclusive Offer Available',
          message: p.isAutomatic
            ? `Your saved item "${first.title}"${extraCount} is now ${p.discountPercent}% off (${p.title}) — auto-applied at checkout, no code needed!`
            : `A private ${p.discountPercent}% discount is live for "${first.title}"${extraCount}. Check the seller's updates for your code.`,
          link: `/product/${first.productId}`,
          type: 'promo_alert',
        });
      }
    })();
    return;
  }

  throw new Error(`Unknown background job type: ${jobType}`);
}

export async function processDueJobs(options?: {
  maxJobs?: number;
  timeBudgetMs?: number;
}): Promise<{ processed: number; failed: number }> {
  if (draining) return { processed: 0, failed: 0 };
  draining = true;

  const maxJobs = Math.max(1, Math.min(50, options?.maxJobs ?? 10));
  const timeBudgetMs = Math.max(500, Math.min(15000, options?.timeBudgetMs ?? 5000));
  const startedAt = Date.now();
  let processed = 0;
  let failed = 0;

  try {
    // Reclaim any job stuck in 'processing' for >5 minutes (e.g., after a crash)
    const staleThreshold = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    db.prepare(
      `UPDATE background_jobs
       SET status = 'pending', updated_at = datetime('now')
       WHERE status = 'processing' AND updated_at < ?`
    ).run(staleThreshold);

    // Prune completed jobs older than 7 days to keep SQLite compact
    db.prepare(
      `DELETE FROM background_jobs
       WHERE status = 'completed' AND completed_at IS NOT NULL AND completed_at < datetime('now', '-7 days')`
    ).run();

    for (let i = 0; i < maxJobs; i += 1) {
      if (Date.now() - startedAt > timeBudgetMs) break;

      const nowIso = new Date().toISOString();
      const job = db
        .prepare(
          `SELECT id, job_type, payload_json, attempts, max_attempts
           FROM background_jobs
           WHERE status = 'pending' AND run_at <= ?
           ORDER BY run_at ASC, id ASC
           LIMIT 1`
        )
        .get(nowIso) as
        | { id: number; job_type: string; payload_json: string; attempts: number; max_attempts: number }
        | undefined;

      if (!job) break;

      const claim = db
        .prepare(
          `UPDATE background_jobs
           SET status = 'processing', attempts = attempts + 1, updated_at = datetime('now')
           WHERE id = ? AND status = 'pending'`
        )
        .run(job.id);

      if (claim.changes === 0) continue;

      const nextAttempts = Number(job.attempts) + 1;
      try {
        await executeJob(job.job_type, job.payload_json);
        db.prepare(
          `UPDATE background_jobs
           SET status = 'completed', last_error = NULL, completed_at = datetime('now'), updated_at = datetime('now')
           WHERE id = ?`
        ).run(job.id);
        processed += 1;
      } catch (err: any) {
        const errMsg = String(err?.message || err || 'Unknown job error').slice(0, 500);
        if (nextAttempts >= Number(job.max_attempts)) {
          db.prepare(
            `UPDATE background_jobs
             SET status = 'failed', last_error = ?, updated_at = datetime('now')
             WHERE id = ?`
          ).run(errMsg, job.id);
          failed += 1;
        } else {
          // Exponential backoff: 10s, 30s, 90s
          const backoffSec = 10 * Math.pow(3, nextAttempts - 1);
          const nextRunAt = new Date(Date.now() + backoffSec * 1000).toISOString();
          db.prepare(
            `UPDATE background_jobs
             SET status = 'pending', run_at = ?, last_error = ?, updated_at = datetime('now')
             WHERE id = ?`
          ).run(nextRunAt, errMsg, job.id);
        }
      }
    }
  } catch (err) {
    console.warn('Background job runner warning:', err);
  } finally {
    draining = false;
  }

  return { processed, failed };
}

export function startBackgroundWorker(): void {
  if (IS_SERVERLESS || workerTimer) return;
  workerTimer = setInterval(() => {
    void processDueJobs({ maxJobs: 10, timeBudgetMs: 6000 });
  }, 2000);
  if (typeof workerTimer.unref === 'function') {
    workerTimer.unref();
  }
  setImmediate(() => {
    void processDueJobs({ maxJobs: 10, timeBudgetMs: 6000 });
  });
}

export function stopBackgroundWorker(): void {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
}

export function getJobQueueStats() {
  try {
    const row = db
      .prepare(
        `SELECT
           SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
           SUM(CASE WHEN status = 'processing' THEN 1 ELSE 0 END) AS processing,
           SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed,
           SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed
         FROM background_jobs`
      )
      .get() as Record<string, number | null>;
    return {
      pending: Number(row?.pending || 0),
      processing: Number(row?.processing || 0),
      completed: Number(row?.completed || 0),
      failed: Number(row?.failed || 0),
      workerMode: IS_SERVERLESS ? 'inline-drain' : 'interval-worker',
    };
  } catch {
    return {
      pending: 0,
      processing: 0,
      completed: 0,
      failed: 0,
      workerMode: IS_SERVERLESS ? 'inline-drain' : 'interval-worker',
    };
  }
}
