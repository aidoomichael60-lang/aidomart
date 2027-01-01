import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { attachSession, PUBLIC_UPLOAD_DIR, requireCsrf } from './middleware.ts';
import { authRouter } from './routes/auth.ts';
import { marketplaceRouter } from './routes/marketplace.ts';
import { buyerRouter } from './routes/buyer.ts';
import { sellerRouter } from './routes/seller.ts';
import { adminRouter } from './routes/admin.ts';
import { promosRouter } from './routes/promos.ts';
import { notificationsRouter } from './routes/notifications.ts';
import { paymentsRouter } from './routes/payments.ts';
import { db, getDbIndexCount } from './db.ts';
import { getCacheBackendName } from './cache.ts';
import { getJobQueueStats } from './jobs.ts';
import { createRateLimiter } from './security.ts';

const globalApiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxAttempts: 240,
  prefix: 'global_api',
  skipAccountScope: true,
});

function normalizeNetlifyPath(rawUrl: string): string {
  const fnPrefix = '/.netlify/functions/api';
  if (!rawUrl.startsWith(fnPrefix)) {
    return rawUrl;
  }
  const rest = rawUrl.slice(fnPrefix.length) || '/';
  if (
    rest === '/api' ||
    rest.startsWith('/api/') ||
    rest.startsWith('/api?') ||
    rest.startsWith('/uploads/') ||
    rest.startsWith('/static/')
  ) {
    return rest;
  }
  if (rest === '/' || rest.startsWith('?')) {
    return `/api${rest}`;
  }
  return `/api${rest.startsWith('/') ? rest : `/${rest}`}`;
}

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Normalize Netlify function paths so routes always resolve under /api/* or /uploads/*
  app.use((req, _res, next) => {
    const normalized = normalizeNetlifyPath(req.url);
    if (normalized !== req.url) {
      req.url = normalized;
    }
    next();
  });

  app.use(
    express.json({
      limit: '10mb',
      verify: (req, _res, buf) => {
        (req as express.Request).rawBody = buf;
      },
    })
  );
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // Security headers
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    const fwdProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    if (req.secure || fwdProto === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Serve existing AIDOMART static assets from ./static, ./public/static, or ./dist/static
  const staticCandidates = [
    path.join(process.cwd(), 'static'),
    path.join(process.cwd(), 'public', 'static'),
    path.join(process.cwd(), 'dist', 'static'),
  ];
  for (const staticDir of staticCandidates) {
    if (fs.existsSync(staticDir)) {
      app.use('/static', express.static(staticDir));
    }
  }

  // Serve ONLY public seller/product images (private verification docs are strictly behind admin auth)
  app.use(
    '/uploads/public',
    express.static(PUBLIC_UPLOAD_DIR, {
      fallthrough: false,
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
        res.setHeader('Cache-Control', 'public, max-age=86400');
      },
    })
  );
  app.use('/uploads/public', (_err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(404).json({ error: 'Uploaded asset not found.' });
  });
  app.use('/uploads', (_req, res) => {
    res.status(404).json({ error: 'Uploaded asset not found.' });
  });

  app.get('/robots.txt', (_req, res) => {
    res.type('text/plain').send('User-agent: *\nAllow: /\nDisallow: /api/\n');
  });

  // Disable caching on all API routes so auth sessions and newly published items are always fresh
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    next();
  });

  // Stateless health/readiness check for load balancers and monitoring
  app.get('/api/health', (_req, res) => {
    let dbOk = false;
    try {
      db.prepare(`SELECT 1 AS ok`).get();
      dbOk = true;
    } catch {
      dbOk = false;
    }
    const queue = getJobQueueStats();
    const isServerless = Boolean(process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME);
    res.status(dbOk ? 200 : 503).json({
      ok: dbOk,
      status: dbOk ? 'healthy' : 'degraded',
      uptimeSec: Math.round(process.uptime()),
      storage: isServerless ? 'sqlite+netlify-blobs' : 'sqlite-local',
      cacheBackend: getCacheBackendName(),
      dbIndexes: dbOk ? getDbIndexCount() : 0,
      queuePending: queue.pending,
    });
  });

  // Global per-IP flood shield (skips health probe, Paystack webhook, and live rider GPS updates)
  app.use('/api', (req, res, next) => {
    const p = req.path;
    if (
      p === '/health' ||
      p === '/payments/paystack/webhook' ||
      p === '/marketplace/rider-trip/location'
    ) {
      return next();
    }
    return globalApiLimiter(req, res, next);
  });

  // Session & CSRF protection on API routes
  app.use('/api', attachSession);
  app.use('/api', requireCsrf);

  app.use('/api/auth', authRouter);
  app.use('/api/marketplace', marketplaceRouter);
  app.use('/api', buyerRouter);
  app.use('/api/seller', sellerRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/promos', promosRouter);
  app.use('/api/notifications', notificationsRouter);
  app.use('/api/payments', paymentsRouter);

  // Explicit JSON 404 for unmatched API endpoints
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // API error handler without leaking internal stack traces
  app.use(
    '/api',
    (
      err: any,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      const msgText = typeof err?.message === 'string' ? err.message : '';
      const isUploadClientErr =
        err?.name === 'MulterError' ||
        err?.type === 'entity.too.large' ||
        err?.code === 'LIMIT_FILE_SIZE' ||
        err?.code === 'LIMIT_FILE_COUNT' ||
        err?.code === 'LIMIT_UNEXPECTED_FILE' ||
        msgText.includes('Only ') ||
        msgText.includes('Multipart') ||
        msgText.includes('Unexpected end of form');
      const status = err?.status || (isUploadClientErr ? 400 : 500);
      const message =
        err?.code === 'LIMIT_FILE_SIZE' || err?.type === 'entity.too.large'
          ? 'Uploaded file is too large. Please upload images under 4 MB each (or fewer at once).'
          : status < 500 && msgText
            ? msgText
            : 'An unexpected server error occurred.';
      if (status >= 500) {
        console.error('Server error:', err);
      }
      res.status(status).json({ error: message });
    }
  );

  return app;
}
