import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import type { Request } from 'express';

// Configure completely isolated temporary SQLite database and safe test env vars
// BEFORE dynamically importing server/db.ts or server/app.ts.
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aidomart-test-'));
const tempDbPath = path.join(tempDir, 'aidomart-test.db');

process.env.AIDOMART_DB_PATH = tempDbPath;
process.env.SESSION_SECRET = 'test-session-secret-0123456789abcdef';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_isolated_unit_test_key_0000';
process.env.BREVO_API_KEY = '';
process.env.RESEND_API_KEY = '';
process.env.SMTP_HOST = '';
delete process.env.TRUST_CLOUDFLARE;

// Dynamically load app modules after env isolation
const security = await import('../server/security.ts');
const paystack = await import('../server/paystack.ts');
const dbMod = await import('../server/db.ts');
const appMod = await import('../server/app.ts');

function extractSessionCookie(setCookieHeader: string | null): string {
  if (!setCookieHeader) return '';
  const match = setCookieHeader.match(/(aidomart_session=[^;]+)/);
  return match ? match[1] : '';
}

describe('AIDOOMART Five-Pillar Verification Suite', () => {
  let server: Server;
  let baseUrl = '';
  let categoryId = 0;
  let sellerId = 0;
  let productId = 0;
  let adminEmail = '';
  let buyerPassword = 'StrongPassword!123';

  before(async () => {
    dbMod.initDatabase();

    // Disable login email OTP in the isolated test DB so session-based flows can run without external SMTP
    dbMod.db
      .prepare(
        `INSERT INTO platform_settings (key, value) VALUES ('require_login_email_otp', 'false')
         ON CONFLICT(key) DO UPDATE SET value = 'false'`
      )
      .run();

    // Ensure at least one active category exists
    const existingCat = dbMod.db
      .prepare(`SELECT id FROM categories WHERE active = 1 ORDER BY id ASC LIMIT 1`)
      .get() as { id: number } | undefined;
    if (existingCat) {
      categoryId = existingCat.id;
    } else {
      const res = dbMod.db
        .prepare(`INSERT INTO categories (name, slug, active) VALUES ('Electronics', 'electronics', 1)`)
        .run();
      categoryId = Number(res.lastInsertRowid);
    }

    // Seed an approved seller + published product (stock = 5, price = 50 GHS)
    const sellerHash = security.hashPassword('SellerPass!123');
    const sellerRes = dbMod.db
      .prepare(
        `INSERT INTO users (email, password_hash, full_name, phone, role, email_verified, login_2fa_enabled, account_status)
         VALUES ('seller-test@aidomart.local', ?, 'Test Seller', '0240000001', 'seller', 1, 0, 'Active')`
      )
      .run(sellerHash);
    sellerId = Number(sellerRes.lastInsertRowid);

    dbMod.db
      .prepare(
        `INSERT INTO seller_profiles (
          user_id, legal_name, business_name, email, phone, application_status, verified_badge,
          momo_enabled, momo_provider, momo_account_name, momo_number
        ) VALUES (?, 'Test Seller', 'Accra Test Mart', 'seller-test@aidomart.local', '0240000001', 'Approved', 1, 1, 'MTN', 'Test Seller', '0240000001')`
      )
      .run(sellerId);

    const productRes = dbMod.db
      .prepare(
        `INSERT INTO products (seller_id, category_id, title, description, price, stock, published)
         VALUES (?, ?, 'Test Wireless Headphones', 'Clean test product', 50, 5, 1)`
      )
      .run(sellerId, categoryId);
    productId = Number(productRes.lastInsertRowid);

    // Seed an admin account (non-main email so we avoid colliding with any pre-seeded row)
    adminEmail = 'admin-test@aidomart.local';
    dbMod.db
      .prepare(
        `INSERT INTO users (email, password_hash, full_name, phone, role, is_main_admin, email_verified, login_2fa_enabled, account_status)
         VALUES (?, ?, 'Test Admin', '0240000099', 'admin', 0, 1, 0, 'Active')`
      )
      .run(adminEmail, security.hashPassword('AdminPass!123'));

    // Start the real Express app on an ephemeral port (0)
    const app = appMod.createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    dbMod.closeDatabase();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  // =========================================================================
  // 1. UNIT TESTS — Pure logic, math, validation, cryptography & IP safety
  // =========================================================================
  describe('1. Unit Tests', () => {
    it('calculates 10% platform commission & 90% seller share accurately (including rounding & zero)', () => {
      const normal = paystack.calculateCheckoutCharges(100);
      assert.equal(normal.baseAmount, 100);
      assert.equal(normal.totalPayableWithFee, 100);
      assert.equal(normal.processingFeeAmount, 0);
      assert.equal(normal.platformFeeAmount, 10);
      assert.equal(normal.sellerPayoutAmount, 90);

      const odd = paystack.calculateCheckoutCharges(33.33);
      assert.equal(odd.platformFeeAmount, 3.33);
      assert.equal(odd.sellerPayoutAmount, 30);

      const zero = paystack.calculateCheckoutCharges(0);
      assert.equal(zero.totalPayableWithFee, 0);
      assert.equal(zero.platformFeeAmount, 0);
      assert.equal(zero.sellerPayoutAmount, 0);

      const neg = paystack.calculateCheckoutCharges(-25);
      assert.equal(neg.totalPayableWithFee, 0);
      assert.equal(neg.sellerPayoutAmount, 0);
    });

    it('hashes and verifies passwords with scrypt and rejects bad hashes', () => {
      const hashed = security.hashPassword('MySecret!99');
      assert.ok(hashed.includes(':'));
      assert.equal(security.verifyPassword('MySecret!99', hashed), true);
      assert.equal(security.verifyPassword('WrongPass!99', hashed), false);
      assert.equal(security.verifyPassword('MySecret!99', 'corrupted-hash'), false);
    });

    it('enforces strong password rules', () => {
      assert.equal(security.validatePasswordStrength('short1!').valid, false);
      assert.equal(security.validatePasswordStrength('alllower123!').valid, false);
      assert.equal(security.validatePasswordStrength('ALLUPPER123!').valid, false);
      assert.equal(security.validatePasswordStrength('NoNumbers!!').valid, false);
      assert.equal(security.validatePasswordStrength('NoSpecial123').valid, false);
      assert.equal(security.validatePasswordStrength('StrongPass!1').valid, true);
    });

    it('sanitizes text, escapes HTML, and validates positive IDs and upload filenames', () => {
      assert.equal(
        security.escapeHtml(`<script>alert("x")</script>`),
        '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'
      );
      assert.equal(security.sanitizeText('   hello world   ', 5), 'hello');
      assert.equal(security.parsePositiveIntId('42'), 42);
      assert.equal(security.parsePositiveIntId('0'), null);
      assert.equal(security.parsePositiveIntId('-5'), null);
      assert.equal(security.parsePositiveIntId('1; DROP TABLE users'), null);
      assert.equal(security.isSafeUploadFilename('photo-1.jpg'), true);
      assert.equal(security.isSafeUploadFilename('../secret.env'), false);
      assert.equal(security.isSafePublicUploadPath('/uploads/public/item.png'), true);
      assert.equal(security.isSafePublicUploadPath('/uploads/private/id.pdf'), false);
    });

    it('detects file magic bytes and rejects disguised HTML files', () => {
      const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const jpegHeader = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
      const pdfHeader = Buffer.from('%PDF-1.7');
      const fakeImg = Buffer.from('<html><script>alert(1)</script></html>');

      assert.equal(security.detectFileMagicMime(pngHeader, 'image'), 'image/png');
      assert.equal(security.detectFileMagicMime(jpegHeader, 'image'), 'image/jpeg');
      assert.equal(security.detectFileMagicMime(pdfHeader, 'document'), 'application/pdf');
      assert.equal(security.detectFileMagicMime(pdfHeader, 'image'), null);
      assert.equal(security.detectFileMagicMime(fakeImg, 'image'), null);
    });

    it('generates valid order references, 6-digit PINs, OTPs, and signed cookies/OAuth state', () => {
      assert.match(security.generateOrderReference(), /^AM[A-Z0-9]{6}$/);
      assert.match(paystack.generateDeliveryPin(), /^\d{6}$/);
      assert.match(security.generateOtpCode(), /^\d{6}$/);

      const cookie = security.signSessionCookie('sess-abc-123');
      assert.equal(security.verifySessionCookie(cookie), 'sess-abc-123');
      assert.equal(security.verifySessionCookie(`${cookie}x`), null);
      assert.equal(security.verifySessionCookie('forged.token'), null);

      const oauthState = security.signOAuthState({ provider: 'google', role: 'buyer' });
      const verifiedState = security.verifyOAuthState(oauthState);
      assert.equal(verifiedState?.provider, 'google');
      assert.equal(verifiedState?.role, 'buyer');
      assert.equal(security.verifyOAuthState(`${oauthState}tampered`), null);
    });

    it('ignores spoofed CF-Connecting-IP unless TRUST_CLOUDFLARE=true', () => {
      const fakeReq = {
        headers: { 'cf-connecting-ip': '203.0.113.55' },
        ip: '127.0.0.1',
        socket: { remoteAddress: '127.0.0.1' },
      } as unknown as Request;

      delete process.env.TRUST_CLOUDFLARE;
      assert.equal(security.getClientIp(fakeReq), '127.0.0.1');

      process.env.TRUST_CLOUDFLARE = 'true';
      assert.equal(security.getClientIp(fakeReq), '203.0.113.55');

      const badHeaderReq = {
        headers: { 'cf-connecting-ip': 'not-an-ip;drop' },
        ip: '127.0.0.1',
        socket: { remoteAddress: '127.0.0.1' },
      } as unknown as Request;
      assert.equal(security.getClientIp(badHeaderReq), '127.0.0.1');
      delete process.env.TRUST_CLOUDFLARE;
    });

    it('verifies Paystack webhook HMAC-SHA512 signatures strictly', () => {
      const body = Buffer.from(JSON.stringify({ event: 'charge.success', data: { reference: 'TX1' } }));
      const goodSig = crypto
        .createHmac('sha512', process.env.PAYSTACK_SECRET_KEY!)
        .update(body)
        .digest('hex');

      assert.equal(paystack.verifyPaystackWebhookSignature(body, goodSig), true);
      assert.equal(paystack.verifyPaystackWebhookSignature(body, 'deadbeef'), false);
      assert.equal(paystack.verifyPaystackWebhookSignature(undefined, goodSig), false);
    });

    it('coalesces 50 simultaneous cache misses into a single loader call (anti-stampede)', async () => {
      const cacheMod = await import('../server/cache.ts');
      let loaderRuns = 0;
      const results = await Promise.all(
        Array.from({ length: 50 }, () =>
          cacheMod.cacheGetOrLoad('unit:stampede-test', 30, async () => {
            loaderRuns += 1;
            await new Promise((r) => setTimeout(r, 25));
            return { ok: true, run: loaderRuns };
          })
        )
      );
      assert.equal(loaderRuns, 1, '50 concurrent cold requests must trigger only 1 DB load');
      assert.equal(results.every((r) => r.data.run === 1), true);
    });

    it('normalizes Ghana phone numbers and handles mNotify + Arkesel SMS safely', async () => {
      const smsMod = await import('../server/sms.ts');
      assert.equal(smsMod.normalizeGhanaPhoneForSms('024 123 4567'), '233241234567');
      assert.equal(smsMod.normalizeGhanaPhoneForSms('+233201234567'), '233201234567');
      assert.equal(smsMod.normalizeGhanaPhoneForSms('233551234567'), '233551234567');
      assert.equal(smsMod.normalizeGhanaPhoneForSms('123'), null);
      assert.equal(smsMod.normalizeGhanaPhoneForMnotify('+233 24 123 4567'), '0241234567');
      assert.equal(smsMod.normalizeGhanaPhoneForMnotify('+2330241234567'), '0241234567');
      assert.equal(smsMod.normalizeGhanaPhoneForMnotify('0201234567'), '0201234567');

      const origFetch = globalThis.fetch;
      const prevProvider = process.env.SMS_PROVIDER;
      const prevMnotify = process.env.MNOTIFY_API_KEY;
      const prevArkesel = process.env.ARKESEL_API_KEY;
      const prevSender = process.env.MNOTIFY_SENDER_ID;

      try {
        delete process.env.SMS_PROVIDER;
        delete process.env.MNOTIFY_API_KEY;
        delete process.env.ARKESEL_API_KEY;

        assert.equal(smsMod.resolveSmsProvider(), null);
        const unconfigured = await smsMod.sendLoginOtpSms({ phone: '0241234567', otpCode: '123456' });
        assert.equal(unconfigured.delivered, false);
        assert.equal(unconfigured.status, 'not_configured');

        // Configure mNotify and mock fetch to verify request payload & code 2000 handling
        process.env.MNOTIFY_API_KEY = 'secret-test-key-xyz';
        process.env.MNOTIFY_SENDER_ID = 'AIDOO MART!';
        assert.equal(smsMod.resolveSmsProvider(), 'mnotify');

        let seenUrl = '';
        let seenBody: any = null;
        globalThis.fetch = (async (input: any, init?: any) => {
          seenUrl = String(input);
          seenBody = JSON.parse(String(init?.body || '{}'));
          return new Response(
            JSON.stringify({ status: 'success', code: '2000', summary: { total_sent: 1 } }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }) as typeof fetch;

        const sent = await smsMod.sendLoginOtpSms({ phone: '+233241234567', otpCode: '654321' });
        assert.equal(sent.delivered, true);
        assert.equal(sent.status, 'sent');
        assert.equal(sent.provider, 'mnotify');
        assert.ok(seenUrl.startsWith('https://api.mnotify.com/api/sms/quick?key='));
        assert.deepEqual(seenBody.recipient, ['0241234567']);
        assert.equal(seenBody.sender, 'AIDOOMART');
        assert.equal(seenBody.is_schedule, false);
        assert.ok(seenBody.message.includes('654321'));
        assert.ok(seenBody.message.length <= 160, 'Login OTP SMS must fit in 1 SMS credit');

        // Welcome verification SMS must thank the user, include the code, and stay within 1 SMS credit
        const welcomeSent = await smsMod.sendWelcomeVerifySms({ phone: '0241234567', otpCode: '987654' });
        assert.equal(welcomeSent.delivered, true);
        assert.equal(welcomeSent.provider, 'mnotify');
        assert.match(seenBody.message, /Welcome to AIDOOMART/i);
        assert.match(seenBody.message, /Thank you for choosing us/i);
        assert.ok(seenBody.message.includes('987654'));
        assert.ok(seenBody.message.length <= 160, 'Welcome SMS must fit in 1 SMS credit');

        // Network failure must NOT leak the mNotify API key in the error message
        globalThis.fetch = (async () => {
          throw new Error(`fetch failed for ${seenUrl}`);
        }) as typeof fetch;
        const failed = await smsMod.sendLoginOtpSms({ phone: '0241234567', otpCode: '654321' });
        assert.equal(failed.delivered, false);
        assert.equal(failed.status, 'failed');
        assert.equal(failed.error?.includes('secret-test-key-xyz'), false);
      } finally {
        globalThis.fetch = origFetch;
        if (prevProvider === undefined) delete process.env.SMS_PROVIDER;
        else process.env.SMS_PROVIDER = prevProvider;
        if (prevMnotify === undefined) delete process.env.MNOTIFY_API_KEY;
        else process.env.MNOTIFY_API_KEY = prevMnotify;
        if (prevArkesel === undefined) delete process.env.ARKESEL_API_KEY;
        else process.env.ARKESEL_API_KEY = prevArkesel;
        if (prevSender === undefined) delete process.env.MNOTIFY_SENDER_ID;
        else process.env.MNOTIFY_SENDER_ID = prevSender;
      }
    });
  });

  // =========================================================================
  // 2. SMOKE TESTS — Core server, health, headers & public catalog endpoints
  // =========================================================================
  describe('2. Smoke Tests', () => {
    it('serves /api/health with healthy DB and indexes', async () => {
      const res = await fetch(`${baseUrl}/api/health`);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.ok, true);
      assert.equal(data.status, 'healthy');
      assert.ok(data.dbIndexes >= 40, `Expected >=40 indexes, got ${data.dbIndexes}`);
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
      assert.equal(res.headers.get('x-powered-by'), null);
    });

    it('serves marketplace home, categories, products, robots.txt, and clean 404 JSON', async () => {
      for (const ep of [
        '/api/marketplace/home',
        '/api/marketplace/categories',
        '/api/marketplace/products',
      ]) {
        const res = await fetch(`${baseUrl}${ep}`);
        assert.equal(res.status, 200, `${ep} should return 200`);
      }

      const robots = await fetch(`${baseUrl}/robots.txt`);
      assert.equal(robots.status, 200);
      assert.match(await robots.text(), /Disallow:\s*\/api\//);

      const prodRes = await fetch(`${baseUrl}/api/marketplace/products?limit=1&page=1`);
      assert.equal(prodRes.status, 200);
      const prodJson = await prodRes.json();
      assert.equal(prodJson.page, 1);
      assert.equal(prodJson.limit, 1);
      assert.equal(typeof prodJson.hasMore, 'boolean');

      const missing = await fetch(`${baseUrl}/api/does-not-exist`);
      assert.equal(missing.status, 404);
      const missingJson = await missing.json();
      assert.ok(missingJson.error);
    });
  });

  // =========================================================================
  // 3. INTEGRATION & SYSTEM TESTS — Real buyer checkout, dedup, review & delete
  // =========================================================================
  describe('3. Integration & System (E2E) Tests', () => {
    it('completes full buyer flow: register, verify, login, checkout with idempotency dedup, review report, and delete account', async () => {
      const buyerEmail = 'buyer-e2e@aidomart.local';

      // Phone number is required for all new buyer and seller accounts
      const missingPhoneRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: 'buyer',
          fullName: 'No Phone Buyer',
          email: 'nophone@aidomart.local',
          phone: '',
          password: buyerPassword,
        }),
      });
      assert.equal(missingPhoneRes.status, 400, 'Registration without a phone number must be rejected');

      // Register (should not crash even without external SMTP keys configured)
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: 'buyer',
          fullName: 'E2E Buyer',
          email: buyerEmail,
          phone: '0241234567',
          password: buyerPassword,
        }),
      });
      assert.equal(regRes.status, 201);

      // Mark email verified in temp DB (simulating clicking the email verification link)
      dbMod.db
        .prepare(`UPDATE users SET email_verified = 1, login_2fa_enabled = 0 WHERE email = ?`)
        .run(buyerEmail);

      // Login
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: buyerEmail, password: buyerPassword }),
      });
      assert.equal(loginRes.status, 200);
      const loginData = await loginRes.json();
      const cookie = extractSessionCookie(loginRes.headers.get('set-cookie'));
      const csrfToken = loginData.csrfToken as string;
      assert.ok(cookie, 'Session cookie should be issued');
      assert.ok(csrfToken, 'CSRF token should be returned');

      // Check /api/auth/me
      const meRes = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: cookie } });
      assert.equal(meRes.status, 200);
      const meData = await meRes.json();
      assert.equal(meData.user.role, 'buyer');

      // Invalid cart quantity rejected
      const badQtyRes = await fetch(`${baseUrl}/api/orders/checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookie,
          'X-CSRF-Token': csrfToken,
        },
        body: JSON.stringify({
          items: [{ productId, quantity: 0 }],
          fulfillmentMethod: 'Delivery',
          deliveryAddress: 'Osu, Accra',
          buyerPhone: '0241234567',
        }),
      });
      assert.equal(badQtyRes.status, 400);

      // Valid checkout with X-Idempotency-Key
      const idempotencyKey = 'e2e-checkout-key-0001';
      const checkoutBody = JSON.stringify({
        items: [{ productId, quantity: 1 }],
        fulfillmentMethod: 'Delivery',
        deliveryAddress: 'Osu, Accra',
        buyerPhone: '0241234567',
      });
      const co1 = await fetch(`${baseUrl}/api/orders/checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookie,
          'X-CSRF-Token': csrfToken,
          'X-Idempotency-Key': idempotencyKey,
        },
        body: checkoutBody,
      });
      assert.equal(co1.status, 201);
      const co1Data = await co1.json();
      assert.equal(co1Data.orders.length, 1);

      const stockAfterFirst = dbMod.db
        .prepare(`SELECT stock FROM products WHERE id = ?`)
        .get(productId) as { stock: number };
      assert.equal(stockAfterFirst.stock, 4, 'Stock must decrement from 5 to 4');

      // Replay IDENTICAL checkout (simulates double-tap / slow network retry!)
      const co2 = await fetch(`${baseUrl}/api/orders/checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookie,
          'X-CSRF-Token': csrfToken,
          'X-Idempotency-Key': idempotencyKey,
        },
        body: checkoutBody,
      });
      assert.equal(co2.status, 200);
      const co2Data = await co2.json();
      assert.equal(co2Data.deduplicated, true);
      assert.equal(co2Data.orders[0].orderReference, co1Data.orders[0].orderReference);

      const stockAfterReplay = dbMod.db
        .prepare(`SELECT stock FROM products WHERE id = ?`)
        .get(productId) as { stock: number };
      assert.equal(stockAfterReplay.stock, 4, 'Duplicate checkout must NOT decrement stock twice');

      // Active order must block self-service account deletion
      const badDeleteConfirm = await fetch(`${baseUrl}/api/auth/delete-account`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookie,
          'X-CSRF-Token': csrfToken,
        },
        body: JSON.stringify({ confirmText: 'nope' }),
      });
      assert.equal(badDeleteConfirm.status, 400);

      const missingReasonDelete = await fetch(`${baseUrl}/api/auth/delete-account`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookie,
          'X-CSRF-Token': csrfToken,
        },
        body: JSON.stringify({ confirmText: 'DELETE' }),
      });
      assert.equal(missingReasonDelete.status, 400);

      const blockedDelete = await fetch(`${baseUrl}/api/auth/delete-account`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookie,
          'X-CSRF-Token': csrfToken,
        },
        body: JSON.stringify({
          confirmText: 'DELETE',
          reason: 'Delivery was too slow or had issues',
        }),
      });
      assert.equal(blockedDelete.status, 409);

      // Seed a review on the order and test reporting + duplicate prevention
      const orderId = co1Data.orders[0].orderId as number;
      const buyerRow = dbMod.db
        .prepare(`SELECT id FROM users WHERE email = ?`)
        .get(buyerEmail) as { id: number };
      const revRes = dbMod.db
        .prepare(
          `INSERT INTO reviews (product_id, order_id, buyer_id, rating, comment)
           VALUES (?, ?, ?, 5, 'Great quality!')`
        )
        .run(productId, orderId, buyerRow.id);
      const reviewId = Number(revRes.lastInsertRowid);

      const rep1 = await fetch(`${baseUrl}/api/marketplace/reviews/${reviewId}/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Spam or fake review', details: '<script>alert(1)</script>' }),
      });
      assert.equal(rep1.status, 201);

      const rep2 = await fetch(`${baseUrl}/api/marketplace/reviews/${reviewId}/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Spam or fake review' }),
      });
      assert.equal(rep2.status, 200);
      const rep2Data = await rep2.json();
      assert.equal(rep2Data.alreadyReported, true);

      const repMissing = await fetch(`${baseUrl}/api/marketplace/reviews/999999/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Spam or fake review' }),
      });
      assert.equal(repMissing.status, 404);

      // Complete the order, then delete the buyer account cleanly
      dbMod.db.prepare(`UPDATE orders SET order_status = 'Completed' WHERE id = ?`).run(orderId);
      const delOk = await fetch(`${baseUrl}/api/auth/delete-account`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookie,
          'X-CSRF-Token': csrfToken,
        },
        body: JSON.stringify({
          confirmText: 'DELETE',
          reason: 'Delivery was too slow or had issues',
          details: 'Courier arrived late during rain.',
        }),
      });
      assert.equal(delOk.status, 200);

      const feedbackRow = dbMod.db
        .prepare(`SELECT user_role, reason, details FROM account_deletion_feedback ORDER BY id DESC LIMIT 1`)
        .get() as { user_role: string; reason: string; details: string } | undefined;
      assert.ok(feedbackRow);
      assert.equal(feedbackRow.user_role, 'buyer');
      assert.equal(feedbackRow.reason, 'Delivery was too slow or had issues');
      assert.equal(feedbackRow.details, 'Courier arrived late during rain.');

      const deletedRow = dbMod.db
        .prepare(`SELECT email, full_name, phone, account_status FROM users WHERE id = ?`)
        .get(buyerRow.id) as { email: string; full_name: string; phone: string | null; account_status: string };
      assert.match(deletedRow.email, /^deleted-\d+-/);
      assert.equal(deletedRow.full_name, 'Deleted Account');
      assert.equal(deletedRow.phone, null);
      assert.equal(deletedRow.account_status, 'Suspended');

      // Old session cookie must no longer be valid
      const afterMe = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: cookie } });
      const afterMeData = await afterMe.json();
      assert.equal(afterMeData.user, null);
      assert.equal(afterMeData.csrfToken, null);
    });
  });

  // =========================================================================
  // 4. REGRESSION TESTS — Lockout, reset unlock, hidden reviews, cart check
  // =========================================================================
  describe('4. Regression Tests', () => {
    it('locks account after 5 wrong passwords and unlocks cleanly via password reset', async () => {
      const lockEmail = 'lockout-test@aidomart.local';
      const initialPass = 'InitialPass!1';
      const newPass = 'ResetPass!2';
      const userRes = dbMod.db
        .prepare(
          `INSERT INTO users (email, password_hash, full_name, role, email_verified, login_2fa_enabled, account_status)
           VALUES (?, ?, 'Lockout Buyer', 'buyer', 1, 0, 'Active')`
        )
        .run(lockEmail, security.hashPassword(initialPass));
      const userId = Number(userRes.lastInsertRowid);

      // First 4 failures return 401
      for (let i = 0; i < 4; i++) {
        const res = await fetch(`${baseUrl}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: lockEmail, password: 'WrongPassword!9' }),
        });
        assert.equal(res.status, 401, `Attempt ${i + 1} should return 401`);
      }

      // 5th failure triggers 429 lockout with Retry-After
      const fifth = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: lockEmail, password: 'WrongPassword!9' }),
      });
      assert.equal(fifth.status, 429);
      assert.ok(Number(fifth.headers.get('retry-after')) > 0);

      // Even the CORRECT password must be rejected while locked
      const whileLocked = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: lockEmail, password: initialPass }),
      });
      assert.equal(whileLocked.status, 429);

      // Insert a valid password reset token and reset password
      const rawToken = security.generateRandomToken(24);
      dbMod.db
        .prepare(
          `INSERT INTO verification_tokens (user_id, purpose, token_hash, max_attempts, expires_at)
           VALUES (?, 'password_reset', ?, 3, ?)`
        )
        .run(userId, security.hashToken(rawToken), new Date(Date.now() + 15 * 60 * 1000).toISOString());

      const resetRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: lockEmail, token: rawToken, newPassword: newPass }),
      });
      assert.equal(resetRes.status, 200);

      // Account must now be unlocked and accept the new password immediately
      const loginAfterReset = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: lockEmail, password: newPass }),
      });
      assert.equal(loginAfterReset.status, 200);
    });

    it('excludes hidden reviews from product rating & count and flags missing cart items', async () => {
      // Check cart-check with 1 valid product and 1 deleted product
      const ccRes = await fetch(`${baseUrl}/api/marketplace/cart-check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productIds: [productId, 999999] }),
      });
      assert.equal(ccRes.status, 200);
      const ccData = await ccRes.json();
      assert.equal(ccData.items.find((i: any) => i.id === productId)?.available, true);
      assert.equal(ccData.items.find((i: any) => i.id === 999999)?.exists, false);

      // Verify hidden review is excluded from public ratings
      const prodRow = dbMod.db
        .prepare(`SELECT id FROM products WHERE id = ?`)
        .get(productId) as { id: number };
      const orderRow = dbMod.db
        .prepare(`SELECT id, buyer_id FROM orders LIMIT 1`)
        .get() as { id: number; buyer_id: number };
      assert.ok(prodRow && orderRow);

      // Mark the existing 5-star review hidden
      dbMod.db.prepare(`UPDATE reviews SET is_public_hidden = 1 WHERE product_id = ?`).run(productId);
      const pRes = await fetch(`${baseUrl}/api/marketplace/products/${productId}`);
      assert.equal(pRes.status, 200);
      const pData = await pRes.json();
      assert.equal(pData.product.reviewCount, 0);
      assert.equal(pData.product.ratingAvg, null);
    });

    it('prevents admin accounts from self-deleting', async () => {
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: adminEmail, password: 'AdminPass!123' }),
      });
      assert.equal(loginRes.status, 200);
      const data = await loginRes.json();
      const cookie = extractSessionCookie(loginRes.headers.get('set-cookie'));

      const delAdmin = await fetch(`${baseUrl}/api/auth/delete-account`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookie,
          'X-CSRF-Token': data.csrfToken,
        },
        body: JSON.stringify({ confirmText: 'DELETE' }),
      });
      assert.equal(delAdmin.status, 403);
    });
  });

  // =========================================================================
  // 5. SECURITY TESTS — Auth, RBAC, CSRF, SQLi, Forged Webhooks, Flood Shield
  // =========================================================================
  describe('5. Security Tests', () => {
    it('blocks unauthenticated access to protected routes (401)', async () => {
      for (const [method, ep] of [
        ['GET', '/api/admin/scale-status'],
        ['GET', '/api/buyer/orders'],
        ['POST', '/api/auth/delete-account'],
      ] as const) {
        const res = await fetch(`${baseUrl}${ep}`, { method });
        assert.equal(res.status, 401, `${method} ${ep} must return 401 when logged out`);
      }
    });

    it('blocks non-admin from admin endpoints (403) and blocks missing CSRF token (403)', async () => {
      const rbacEmail = 'rbac-buyer@aidomart.local';
      dbMod.db
        .prepare(
          `INSERT INTO users (email, password_hash, full_name, role, email_verified, login_2fa_enabled, account_status)
           VALUES (?, ?, 'RBAC Buyer', 'buyer', 1, 0, 'Active')`
        )
        .run(rbacEmail, security.hashPassword('BuyerPass!1'));

      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: rbacEmail, password: 'BuyerPass!1' }),
      });
      assert.equal(loginRes.status, 200);
      const cookie = extractSessionCookie(loginRes.headers.get('set-cookie'));

      const adminProbe = await fetch(`${baseUrl}/api/admin/scale-status`, {
        headers: { Cookie: cookie },
      });
      assert.equal(adminProbe.status, 403);

      // Mutating call WITHOUT X-CSRF-Token must be blocked
      const csrfProbe = await fetch(`${baseUrl}/api/orders/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ items: [{ productId, quantity: 1 }] }),
      });
      assert.equal(csrfProbe.status, 403);
    });

    it('rejects forged Paystack webhooks and SQL injection attempts cleanly', async () => {
      const badHook = await fetch(`${baseUrl}/api/payments/paystack/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-paystack-signature': '0000forgedsignature0000',
        },
        body: JSON.stringify({ event: 'charge.success', data: { reference: 'FAKE' } }),
      });
      assert.equal(badHook.status, 401);

      const sqliLogin = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: `' OR 1=1 --`, password: 'anything' }),
      });
      assert.equal(sqliLogin.status, 401);

      const sqliProduct = await fetch(`${baseUrl}/api/marketplace/products/1%20OR%201=1`);
      assert.equal(sqliProduct.status, 400);
    });

    it('blocks admin self-registration, IDOR order peeking, upload traversal, and email enumeration', async () => {
      // Privilege escalation: role='admin' on signup must be rejected
      const adminReg = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: 'admin',
          fullName: 'Fake Admin',
          email: 'hacker-admin@aidomart.local',
          phone: '0249999999',
          password: 'StrongPassword!123',
        }),
      });
      assert.equal(adminReg.status, 400);
      const fakeAdminRow = dbMod.db
        .prepare(`SELECT id FROM users WHERE email = 'hacker-admin@aidomart.local'`)
        .get();
      assert.equal(fakeAdminRow, undefined);

      // Hydra email-enumeration check: unknown email vs wrong password return identical error
      const unknownEmailRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'does-not-exist@aidomart.local', password: 'WrongPassword!1' }),
      });
      const wrongPassRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'rbac-buyer@aidomart.local', password: 'WrongPassword!1' }),
      });
      assert.equal(unknownEmailRes.status, 401);
      assert.equal(wrongPassRes.status, 401);
      assert.equal((await unknownEmailRes.json()).error, (await wrongPassRes.json()).error);

      // IDOR check: rbac-buyer must NOT be able to view the first buyer's order by guessing its ID
      const existingOrder = dbMod.db.prepare(`SELECT id FROM orders LIMIT 1`).get() as { id: number } | undefined;
      assert.ok(existingOrder);
      const buyerBLogin = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'rbac-buyer@aidomart.local', password: 'BuyerPass!1' }),
      });
      assert.equal(buyerBLogin.status, 200);
      const setCookieRaw = buyerBLogin.headers.get('set-cookie') || '';
      assert.match(setCookieRaw, /HttpOnly/i, 'Session cookie must be HttpOnly');
      assert.match(setCookieRaw, /SameSite=/i, 'Session cookie must set SameSite');
      const buyerBCookie = extractSessionCookie(setCookieRaw);

      const idorRes = await fetch(`${baseUrl}/api/buyer/orders/${existingOrder.id}`, {
        headers: { Cookie: buyerBCookie },
      });
      assert.equal(idorRes.status, 404, 'Buyer B must not see Buyer A order');

      // Upload path traversal check
      const traversalRes = await fetch(`${baseUrl}/uploads/public/%2e%2e/private/secret.pdf`);
      assert.equal(traversalRes.status, 404);
    });

    it('creates an automated daily database backup and verifies restore integrity', async () => {
      const backupMod = await import('../server/backup.ts');
      const backupDir = path.join(tempDir, 'backups-verify');
      const res = await backupMod.runDailyBackup({ backupDir, force: true });
      assert.equal(res.created, true);
      assert.ok(res.filePath && fs.existsSync(res.filePath));
      assert.ok(res.sizeBytes > 0);

      const check = backupMod.verifyBackupIntegrity(res.filePath);
      assert.equal(check.ok, true, `Backup integrity check failed: ${check.integrity}`);
      assert.ok(check.tableCount >= 10);
    });

    it('triggers global per-IP flood shield (429 + Retry-After) when traffic bursts past 240 req/min', async () => {
      let saw429 = false;
      let sawRetryAfter = false;
      for (let i = 0; i < 250; i++) {
        const res = await fetch(`${baseUrl}/api/marketplace/categories`);
        if (res.status === 429) {
          saw429 = true;
          sawRetryAfter = Number(res.headers.get('retry-after')) > 0;
          break;
        }
      }
      assert.equal(saw429, true, 'Global API rate limiter should return 429 during single-IP burst');
      assert.equal(sawRetryAfter, true, '429 response must include a positive Retry-After header');
    });
  });
});
