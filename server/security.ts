import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Request, Response, NextFunction } from 'express';

let cachedFallbackSecret: string | null = null;

function resolveLocalPersistentSecret(): string {
  if (cachedFallbackSecret) return cachedFallbackSecret;
  const secretFile = path.join(os.tmpdir(), 'aidomart-dev-session.secret');
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf8').trim();
      if (existing.length >= 32) {
        cachedFallbackSecret = existing;
        return cachedFallbackSecret;
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    cachedFallbackSecret = generated;
    return cachedFallbackSecret;
  } catch {
    cachedFallbackSecret = crypto.randomBytes(32).toString('hex');
    return cachedFallbackSecret;
  }
}

export function getSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  if (process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_CLIENT_SECRET.length >= 16) {
    return crypto
      .createHmac('sha256', process.env.GOOGLE_CLIENT_SECRET)
      .update('aidoomart:session-key-v1')
      .digest('hex');
  }
  return resolveLocalPersistentSecret();
}

export function safeTimingEqual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const digestA = crypto.createHash('sha256').update(a).digest();
  const digestB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

export function parsePositiveIntId(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^\d{1,12}$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function isSafeUploadFilename(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,160}$/.test(raw) && !raw.includes('..');
}

export function isSafePublicUploadPath(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  if (!raw.startsWith('/uploads/public/')) return false;
  const filename = raw.slice('/uploads/public/'.length);
  return isSafeUploadFilename(filename);
}

export function detectFileMagicMime(
  buf: Buffer,
  kind: 'image' | 'document'
):
  | 'image/jpeg'
  | 'image/png'
  | 'image/gif'
  | 'image/webp'
  | 'image/avif'
  | 'application/pdf'
  | null {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return null;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }

  // GIF: GIF87a / GIF89a
  if (buf.length >= 6) {
    const hdr6 = buf.subarray(0, 6).toString('ascii');
    if (hdr6 === 'GIF87a' || hdr6 === 'GIF89a') {
      return 'image/gif';
    }
  }

  // WEBP: RIFF....WEBP
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  // AVIF: ....ftypavif / ....ftypavis
  if (kind === 'image' && buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii');
    if (brand === 'avif' || brand === 'avis') {
      return 'image/avif';
    }
  }

  // PDF (documents only): %PDF-
  if (kind === 'document' && buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }

  return null;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derived = crypto.scryptSync(password, salt, 64);
    if (keyBuf.length !== derived.length) return false;
    return crypto.timingSafeEqual(keyBuf, derived);
  } catch {
    return false;
  }
}

export function validatePasswordStrength(password: string): { valid: boolean; message?: string } {
  if (typeof password !== 'string' || password.length < 8) {
    return { valid: false, message: 'Password must be at least 8 characters long.' };
  }
  if (!/[A-Z]/.test(password)) {
    return { valid: false, message: 'Password must include at least one uppercase letter.' };
  }
  if (!/[a-z]/.test(password)) {
    return { valid: false, message: 'Password must include at least one lowercase letter.' };
  }
  if (!/[0-9]/.test(password)) {
    return { valid: false, message: 'Password must include at least one number.' };
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return { valid: false, message: 'Password must include at least one special character.' };
  }
  return { valid: true };
}

export function generateRandomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function generateOtpCode(): string {
  const num = crypto.randomInt(100000, 1000000);
  return String(num);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function signSessionCookie(sessionId: string): string {
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(sessionId)
    .digest('hex');
  return `${sessionId}.${sig}`;
}

export function verifySessionCookie(rawValue: string | undefined): string | null {
  if (!rawValue || typeof rawValue !== 'string') return null;
  const idx = rawValue.lastIndexOf('.');
  if (idx <= 0) return null;
  const sessionId = rawValue.slice(0, idx);
  const sig = rawValue.slice(idx + 1);
  if (!/^[0-9a-f]{64}$/i.test(sig)) return null;
  const expected = crypto
    .createHmac('sha256', getSessionSecret())
    .update(sessionId)
    .digest('hex');
  try {
    const a = Buffer.from(sig, 'hex');
    const b = Buffer.from(expected, 'hex');
    if (a.length !== b.length) return null;
    return crypto.timingSafeEqual(a, b) ? sessionId : null;
  } catch {
    return null;
  }
}

export interface OAuthStatePayload {
  provider: 'google';
  role: 'buyer' | 'seller';
  nonce: string;
  exp: number;
}

export function signOAuthState(payload: Omit<OAuthStatePayload, 'nonce' | 'exp'>): string {
  const fullPayload: OAuthStatePayload = {
    provider: payload.provider,
    role: payload.role === 'seller' ? 'seller' : 'buyer',
    nonce: crypto.randomBytes(16).toString('hex'),
    exp: Date.now() + 15 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyOAuthState(rawState: string | undefined): OAuthStatePayload | null {
  if (!rawState || typeof rawState !== 'string') return null;
  const idx = rawState.lastIndexOf('.');
  if (idx <= 0) return null;
  const encoded = rawState.slice(0, idx);
  const sig = rawState.slice(idx + 1);
  const expected = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as OAuthStatePayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) return null;
    if (parsed.provider !== 'google') return null;
    parsed.role = parsed.role === 'seller' ? 'seller' : 'buyer';
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

export function escapeHtml(input: string): string {
  return String(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeText(value: unknown, maxLength = 500): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

interface RateBucket {
  count: number;
  resetAt: number;
}

const MAX_RATE_BUCKETS = 5000;
const SAFE_IP_RE = /^[0-9a-fA-F:.]{3,45}$/;

export function getClientIp(req: Request): string {
  if (process.env.TRUST_CLOUDFLARE === 'true') {
    const cfIp = req.headers['cf-connecting-ip'];
    if (typeof cfIp === 'string') {
      const trimmed = cfIp.trim();
      if (SAFE_IP_RE.test(trimmed)) return trimmed;
    }
  }
  const fallback = req.ip || req.socket.remoteAddress || 'unknown';
  return String(fallback).slice(0, 64);
}

export function createRateLimiter(options: {
  windowMs: number;
  maxAttempts: number;
  prefix: string;
  skipAccountScope?: boolean;
}) {
  const buckets = new Map<string, RateBucket>();

  function pruneBuckets(now: number) {
    if (buckets.size <= 1000) return;
    for (const [k, v] of buckets.entries()) {
      if (v.resetAt <= now) buckets.delete(k);
    }
    if (buckets.size > MAX_RATE_BUCKETS) {
      let toDelete = buckets.size - MAX_RATE_BUCKETS;
      for (const k of buckets.keys()) {
        buckets.delete(k);
        toDelete -= 1;
        if (toDelete <= 0) break;
      }
    }
  }

  function consumeBucket(key: string, max: number, now: number): number | null {
    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      return null;
    }
    if (existing.count >= max) {
      return Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    }
    existing.count += 1;
    return null;
  }

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    pruneBuckets(now);

    const ip = getClientIp(req);

    if (options.skipAccountScope) {
      const wait = consumeBucket(`${options.prefix}:ip:${ip}`, options.maxAttempts, now);
      if (wait !== null) {
        res.setHeader('Retry-After', String(wait));
        return res.status(429).json({
          error: `Too many requests. Please wait ${wait} seconds before trying again.`,
        });
      }
      return next();
    }

    const emailPart =
      typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 120) : '';

    // Enforce both an IP+account limit and an IP-wide limit so rotating target emails cannot bypass throttling
    const ipCap = Math.max(options.maxAttempts * 3, options.maxAttempts + 10);
    const ipWait = consumeBucket(`${options.prefix}:ip:${ip}`, ipCap, now);
    if (ipWait !== null) {
      res.setHeader('Retry-After', String(ipWait));
      return res.status(429).json({
        error: `Too many requests. Please wait ${ipWait} seconds before trying again.`,
      });
    }

    const scopedKey = `${options.prefix}:${ip}:${emailPart}`;
    const scopedWait = consumeBucket(scopedKey, options.maxAttempts, now);
    if (scopedWait !== null) {
      res.setHeader('Retry-After', String(scopedWait));
      return res.status(429).json({
        error: `Too many requests. Please wait ${scopedWait} seconds before trying again.`,
      });
    }

    return next();
  };
}

export function generateOrderReference(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += alphabet[crypto.randomInt(0, alphabet.length)];
  }
  return `AM${suffix}`;
}
