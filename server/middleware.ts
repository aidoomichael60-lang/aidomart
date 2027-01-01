import type { Request, Response, NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import crypto from 'node:crypto';
import { db, IS_SERVERLESS, SINGLE_ADMIN_EMAIL } from './db.ts';
import { detectFileMagicMime, parseCookies, safeTimingEqual, verifySessionCookie } from './security.ts';

export interface AuthenticatedUser {
  id: number;
  email: string;
  fullName: string;
  phone: string | null;
  role: 'buyer' | 'seller' | 'admin';
  isMainAdmin: boolean;
  emailVerified: boolean;
  login2faEnabled: boolean;
  soundEnabled: boolean;
  accountStatus: 'Active' | 'Restricted' | 'Suspended';
  sessionCreatedAt?: string;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthenticatedUser | null;
      sessionId?: string | null;
      csrfToken?: string | null;
      rawBody?: Buffer;
    }
  }
}

const UPLOAD_ROOT = IS_SERVERLESS
  ? path.join('/tmp', 'uploads')
  : path.join(process.cwd(), 'uploads');

export const PUBLIC_UPLOAD_DIR = path.join(UPLOAD_ROOT, 'public');
export const PRIVATE_UPLOAD_DIR = path.join(UPLOAD_ROOT, 'private');

fs.mkdirSync(PUBLIC_UPLOAD_DIR, { recursive: true });
fs.mkdirSync(PRIVATE_UPLOAD_DIR, { recursive: true });

const ALLOWED_IMAGE_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);

export const ALLOWED_DOC_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/pjpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
  'application/pdf': '.pdf',
};

export const publicImageUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      fs.mkdirSync(PUBLIC_UPLOAD_DIR, { recursive: true });
      cb(null, PUBLIC_UPLOAD_DIR);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '') || '.jpg';
      const safeExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif'].includes(ext) ? ext : '.jpg';
      cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${safeExt}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024, files: 6 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_IMAGE_MIME.has(file.mimetype.toLowerCase())) {
      return cb(new Error('Only JPG, PNG, WebP, or GIF images are permitted.'));
    }
    cb(null, true);
  },
});

export const privateDocUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      fs.mkdirSync(PRIVATE_UPLOAD_DIR, { recursive: true });
      cb(null, PRIVATE_UPLOAD_DIR);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '') || '.pdf';
      const safeExt = ['.jpg', '.jpeg', '.png', '.webp', '.pdf'].includes(ext) ? ext : '.bin';
      cb(null, `${Date.now()}-${crypto.randomBytes(10).toString('hex')}${safeExt}`);
    },
  }),
  limits: { fileSize: 8 * 1024 * 1024, files: 8 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_DOC_MIME.has(file.mimetype.toLowerCase())) {
      return cb(new Error('Only JPG, PNG, WebP, or PDF documents are permitted.'));
    }
    cb(null, true);
  },
});

const MIME_TO_CANONICAL_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
  'application/pdf': '.pdf',
};

function readFileHeaderBytes(filePath: string, length = 16): Buffer {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(length);
    const bytesRead = fs.readSync(fd, buf, 0, length, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    fs.closeSync(fd);
  }
}

export function maybeMultipart(
  multerMiddleware: (req: Request, res: Response, next: NextFunction) => void,
  kind: 'image' | 'document' = 'image'
) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ct = (req.headers['content-type'] || '').toLowerCase();
    if (!ct.includes('multipart/form-data')) {
      return next();
    }
    return multerMiddleware(req, res, (err?: any) => {
      if (err) return next(err);

      const uploadedFiles: Express.Multer.File[] = Array.isArray(req.files)
        ? req.files
        : req.file
          ? [req.file]
          : [];

      for (const f of uploadedFiles) {
        let detectedMime: string | null = null;
        try {
          const headerBuf = readFileHeaderBytes(f.path, 16);
          detectedMime = detectFileMagicMime(headerBuf, kind);
        } catch {
          detectedMime = null;
        }
        if (!detectedMime) {
          for (const cleanup of uploadedFiles) {
            try {
              if (cleanup.path && fs.existsSync(cleanup.path)) {
                fs.unlinkSync(cleanup.path);
              }
            } catch {
              // ignore cleanup errors
            }
          }
          return res.status(400).json({
            error:
              kind === 'image'
                ? 'Invalid or corrupted image file signature. Only authentic JPG, PNG, WebP, GIF, or AVIF images are allowed.'
                : 'Invalid or corrupted document file signature. Only authentic JPG, PNG, WebP, or PDF documents are allowed.',
          });
        }
        const canonicalExt = MIME_TO_CANONICAL_EXT[detectedMime];
        if (canonicalExt && f.path) {
          const currentExt = path.extname(f.path).toLowerCase();
          if (currentExt !== canonicalExt && !(canonicalExt === '.jpg' && currentExt === '.jpeg')) {
            const nextPath = f.path.slice(0, f.path.length - currentExt.length) + canonicalExt;
            try {
              fs.renameSync(f.path, nextPath);
              f.path = nextPath;
              f.filename = path.basename(nextPath);
            } catch {
              // keep verified original path if rename fails on virtual filesystem
            }
          }
          f.mimetype = detectedMime;
        }
      }
      return next();
    });
  };
}

export interface SavedUploadFile {
  filename: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
}

export function saveBase64Files(
  rawFiles: unknown,
  options: {
    kind: 'image' | 'document';
    destDir: string;
    maxFiles: number;
    maxFileBytes: number;
  }
): SavedUploadFile[] {
  if (!Array.isArray(rawFiles) || rawFiles.length === 0) {
    return [];
  }

  const allowedSet = options.kind === 'image' ? ALLOWED_IMAGE_MIME : ALLOWED_DOC_MIME;
  fs.mkdirSync(options.destDir, { recursive: true });

  const saved: SavedUploadFile[] = [];
  for (const item of rawFiles.slice(0, options.maxFiles)) {
    if (!item || typeof item !== 'object') continue;
    const rawDataUrl = typeof (item as any).dataUrl === 'string' ? (item as any).dataUrl : '';
    const rawName = typeof (item as any).name === 'string' ? (item as any).name : 'upload';
    const declaredType = typeof (item as any).type === 'string' ? (item as any).type.toLowerCase() : '';

    let mimeType = declaredType;
    let base64Body = rawDataUrl;
    const dataUrlMatch = /^data:([^;]+);base64,(.+)$/i.exec(rawDataUrl);
    if (dataUrlMatch) {
      mimeType = dataUrlMatch[1].toLowerCase();
      base64Body = dataUrlMatch[2];
    }

    if (!allowedSet.has(mimeType)) {
      const err = new Error(
        options.kind === 'image'
          ? 'Only JPG, PNG, WebP, or GIF images are permitted.'
          : 'Only JPG, PNG, WebP, or PDF documents are permitted.'
      ) as Error & { status?: number };
      err.status = 400;
      throw err;
    }

    const maxEncodedLen = Math.ceil(options.maxFileBytes * 1.4) + 64;
    if (base64Body.length > maxEncodedLen) {
      const err = new Error('Uploaded file is too large. Please upload a smaller image or document.') as Error & {
        status?: number;
      };
      err.status = 400;
      throw err;
    }

    const buf = Buffer.from(base64Body, 'base64');
    if (buf.length === 0) {
      continue;
    }
    if (buf.length > options.maxFileBytes) {
      const err = new Error('Uploaded file is too large. Please upload a smaller image or document.') as Error & {
        status?: number;
      };
      err.status = 400;
      throw err;
    }

    const detectedMime = detectFileMagicMime(buf.subarray(0, 16), options.kind);
    if (!detectedMime || !allowedSet.has(detectedMime)) {
      const err = new Error(
        options.kind === 'image'
          ? 'Invalid or corrupted image signature. Please upload an authentic JPG, PNG, WebP, or GIF image.'
          : 'Invalid or corrupted document signature. Please upload an authentic JPG, PNG, WebP, or PDF document.'
      ) as Error & { status?: number };
      err.status = 400;
      throw err;
    }

    const ext = MIME_TO_EXT[detectedMime] || (options.kind === 'image' ? '.jpg' : '.pdf');
    const filename = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`;
    fs.writeFileSync(path.join(options.destDir, filename), buf);

    saved.push({
      filename,
      originalName: rawName.slice(0, 180) || filename,
      mimeType: detectedMime,
      sizeBytes: buf.length,
    });
  }

  return saved;
}

export function attachSession(req: Request, _res: Response, next: NextFunction) {
  const cookies = parseCookies(req.headers.cookie);
  const rawSession = cookies['aidomart_session'];
  const sessionId = verifySessionCookie(rawSession);

  if (!sessionId) {
    req.authUser = null;
    req.sessionId = null;
    req.csrfToken = null;
    return next();
  }

  const row = db
    .prepare(
      `SELECT s.id AS session_id, s.csrf_token, s.expires_at, s.created_at AS session_created_at,
              u.id, u.email, u.full_name, u.phone, u.role, u.is_main_admin, u.email_verified,
              u.login_2fa_enabled, u.sound_enabled, u.account_status
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.id = ?`
    )
    .get(sessionId) as
    | {
        session_id: string;
        csrf_token: string;
        expires_at: string;
        session_created_at: string;
        id: number;
        email: string;
        full_name: string;
        phone: string | null;
        role: 'buyer' | 'seller' | 'admin';
        is_main_admin: number;
        email_verified: number;
        login_2fa_enabled: number;
        sound_enabled: number;
        account_status: 'Active' | 'Restricted' | 'Suspended';
      }
    | undefined;

  const expiresMs = row?.expires_at ? Date.parse(row.expires_at) : 0;
  if (!row || !Number.isFinite(expiresMs) || expiresMs <= Date.now() || row.account_status === 'Suspended') {
    if (row && (!Number.isFinite(expiresMs) || expiresMs <= Date.now() || row.account_status === 'Suspended')) {
      try {
        db.prepare(`DELETE FROM sessions WHERE id = ?`).run(row.session_id);
      } catch {
        // ignore cleanup error
      }
    }
    req.authUser = null;
    req.sessionId = null;
    req.csrfToken = null;
    return next();
  }

  const normalizedSessionCreatedAt = row.session_created_at
    ? row.session_created_at.includes('T')
      ? row.session_created_at
      : `${row.session_created_at.replace(' ', 'T')}Z`
    : new Date().toISOString();

  const isMainAdmin =
    row.role === 'admin' &&
    (Boolean(row.is_main_admin) || row.email.trim().toLowerCase() === SINGLE_ADMIN_EMAIL);

  req.sessionId = row.session_id;
  req.csrfToken = row.csrf_token;
  req.authUser = {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    phone: row.phone,
    role: row.role,
    isMainAdmin,
    emailVerified: Boolean(row.email_verified),
    login2faEnabled: Boolean(row.login_2fa_enabled),
    soundEnabled: Boolean(row.sound_enabled),
    accountStatus: row.account_status,
    sessionCreatedAt: normalizedSessionCreatedAt,
  };
  return next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.authUser) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }
  if (req.authUser.accountStatus === 'Suspended') {
    return res.status(403).json({ error: 'Your account is currently suspended.' });
  }
  return next();
}

export function requireRole(...roles: Array<'buyer' | 'seller' | 'admin'>) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!roles.includes(req.authUser.role)) {
      return res.status(403).json({ error: 'You do not have permission to access this resource.' });
    }
    return next();
  };
}

export function requireMainAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.authUser) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  if (req.authUser.role !== 'admin' || !req.authUser.isMainAdmin) {
    return res.status(403).json({ error: 'Only the Main Administrator can manage administrator accounts.' });
  }
  return next();
}

const CSRF_EXEMPT_AUTH_PATHS = new Set([
  '/auth/register',
  '/auth/login',
  '/auth/verify-email',
  '/auth/resend-verification',
  '/auth/resend-login-code',
  '/auth/verify-login-code',
  '/auth/forgot-password',
  '/auth/reset-password',
]);

export function requireCsrf(req: Request, res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (CSRF_EXEMPT_AUTH_PATHS.has(req.path)) return next();
  if (req.path.startsWith('/marketplace/rider-trip/')) return next();
  if (!req.authUser || !req.csrfToken) return next();
  const headerToken = req.headers['x-csrf-token'];
  if (typeof headerToken !== 'string' || !safeTimingEqual(headerToken, req.csrfToken)) {
    return res.status(403).json({ error: 'Invalid or missing security token. Please refresh and try again.' });
  }
  return next();
}

const SAFE_HOST_HEADER_RE = /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/;

export function getAppBaseUrl(req: Request): string {
  const envAppUrl = (process.env.APP_URL || '').trim();
  if (
    envAppUrl &&
    envAppUrl !== 'MY_APP_URL' &&
    !(IS_SERVERLESS && /^https?:\/\/localhost(?::\d+)?/i.test(envAppUrl))
  ) {
    return envAppUrl.replace(/\/+$/, '');
  }
  const fwdProto = (req.headers['x-forwarded-proto'] as string) || '';
  const rawProto = (fwdProto.split(',')[0].trim() || req.protocol || 'https').toLowerCase();
  const proto = rawProto === 'http' || rawProto === 'https' ? rawProto : 'https';
  const fwdHost = (req.headers['x-forwarded-host'] as string) || '';
  const rawHost = fwdHost.split(',')[0].trim() || req.get('host') || '';
  const host =
    rawHost && SAFE_HOST_HEADER_RE.test(rawHost) && !rawHost.includes('..') ? rawHost : '';
  if (host && !/\.amazonaws\.com$/i.test(host)) {
    return `${proto}://${host}`;
  }
  if (IS_SERVERLESS && process.env.URL) {
    return process.env.URL.replace(/\/+$/, '');
  }
  return `${proto}://localhost:3000`;
}

export function getPlatformSetting(key: string, fallback: string): string {
  const row = db.prepare(`SELECT value FROM platform_settings WHERE key = ?`).get(key) as
    | { value: string }
    | undefined;
  return row ? row.value : fallback;
}
