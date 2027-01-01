# Security Summary

**Reviewed Files:** `server/app.ts`, `server/middleware.ts`, `server/security.ts`, `server/db.ts`, `server/paystack.ts`, `server/email.ts`, `server/geo.ts`, `server/routes/auth.ts`, `server/routes/admin.ts`, `server/routes/buyer.ts`, `server/routes/seller.ts`, `server/routes/marketplace.ts`, `server/routes/payments.ts`, `server/routes/promos.ts`, `server/routes/notifications.ts`, `src/components/LiveDeliveryMap.tsx`, `src/pages/AuthPages.tsx`, and locked dependencies (`bun audit`).

**Issues Resolved:** 5 concrete hardening fixes applied in this review (zero high-risk open vulnerabilities found in app code; production environment variables should be confirmed in Netlify).

### Issues Resolved

| Issue | Severity | Where Fixed | Resolution |
| --- | --- | --- | --- |
| Unvalidated host/protocol headers in generated links | Medium | `server/middleware.ts`, `server/routes/marketplace.ts` | Restricted `getAppBaseUrl` to accept only `http`/`https` protocols and valid hostname formats, and updated the contact-form admin email link to use `getAppBaseUrl` instead of raw request headers. |
| Inline script JSON escaping & redirect path check in Google sign-in popup | Low–Medium | `server/routes/auth.ts` | Escaped `<`, `>`, `&`, and line separators before placing JSON inside the popup `<script>` block and restricted `redirectPath` to single-leading-slash relative routes. |
| Empty reference match in refund webhook lookup | Medium | `server/routes/payments.ts` | Guarded `refund.processed` and `refund.failed` lookups so empty `paystack_reference` or `paystack_refund_id` values can never match unrelated refund rows. |
| Stale rider link access & referrer leakage on `/rider-trip` | Low–Medium | `server/routes/marketplace.ts` | Enforced active order status (`NOT IN ('Completed', 'Cancelled')`) inside `lookupActiveRiderTrip` and added `Referrer-Policy: no-referrer` and `X-Robots-Tag: noindex, nofollow` headers on `GET /api/marketplace/rider-trip`. |
| Uploaded file extension vs. detected file type mismatch | Low | `server/middleware.ts` | Normalized saved multipart upload extensions to match the canonical extension derived from verified magic-byte MIME detection. |

### Safeguards Verified

| Area | Status | Notes |
| --- | --- | --- |
| Dependencies (`bun audit`) | Verified | `0` known vulnerabilities across `350` locked packages. |
| Hardcoded secrets | Verified | No literal API keys, tokens, or admin passwords in `server/` or `src/`; secrets load from environment variables. |
| Role & admin oversight isolation | Verified | All `/api/admin/*` routes enforce `requireAuth` + `requireRole('admin')`; `/api/admin/oversight`, `/api/admin/admins*`, and `/api/admin/account/password` enforce `requireMainAdmin`. |
| Payment & webhook integrity | Verified | Paystack webhooks verify HMAC-SHA512 signatures using constant-time comparison; checkout totals, discounts, and fees are calculated server-side. |
| SQL & email HTML safety | Verified | Queries use parameterized prepared statements and user-supplied values inside email templates are HTML-escaped. |
| Production env settings (`SESSION_SECRET`, `APP_URL`, `PAYSTACK_SECRET_KEY`, `BREVO_API_KEY`, `GOOGLE_CLIENT_SECRET`) | Needs Follow-Up | Confirm these environment variables are explicitly set in your Netlify dashboard for production hosting (local preview runs safely without exposing keys). |

Following the earlier full-stack security assessment across Buyer, Seller, and Administrator traffic on AIDOOMART, the protections and remediations below remain active and verified:

## Verified Existing Protections

- **Administrator Isolation (`/api/admin/bootstrap` & `/api/admin/*`)**: All administrative routes sit behind authentication and strict Administrator role checks (`requireAuth`, `requireRole('admin')`). Unauthenticated requests receive `401 Unauthorized`, and Buyer or Seller sessions receive `403 Forbidden`. Only the single designated administrator account can assume the `admin` role.
- **Role Assignment Integrity**: Account registration strictly permits `buyer` or `seller` roles and rejects `admin`.
- **Seller Mobile Money & Bank Detail Scoping**: Public seller directory and storefront endpoints expose only capability flags (`momoEnabled`, `bankEnabled`) and never return seller Mobile Money numbers, account numbers, or internal notes. Full payment instructions are shown only to an authenticated buyer viewing their own order.
- **Public Order Tracking Scoping**: `/api/marketplace/track/:reference` excludes buyer personal details (name, email, phone, delivery address) and excludes seller Mobile Money/bank credentials.
- **Private Verification Documents**: Seller verification documents are written outside public web directories (`PRIVATE_UPLOAD_DIR`), never exposed under `/uploads/*`, and downloadable only via the authenticated Administrator document endpoint.
- **Server-Side Checkout & Parameterized SQL**: Order totals, discounts, and inventory deductions are computed inside database transactions from stored product prices and promo rules, and all SQL queries use prepared statements with parameter bindings.

## Remediations Applied

- **Predictable Session Fallback Removed**: Removed deterministic host/site fallback secret generation in `getSessionSecret()` so session cookies and CSRF tokens are signed with strong secrets (`SESSION_SECRET`, secret-derived HMAC key, or a generated local runtime secret).
- **IP-Wide & Account Rate Limiting + Memory Bounding**: Upgraded `createRateLimiter` to enforce both `(ip + email)` limits and an IP-wide cap (preventing brute-force bypass by rotating email addresses), with automatic stale-bucket pruning. Added rate limiting (`40` requests per 10 minutes) to `/api/marketplace/promo/validate` and `/api/marketplace/track/:reference`.
- **Session Revocation, Constant-Time Comparison & OTP Lockout**:
  - Updated `attachSession` to delete expired or suspended sessions from SQLite immediately upon check.
  - Applied constant-time `safeTimingEqual` comparisons for CSRF tokens (`requireCsrf`) and OTP hashes (`verify-email`, `verify-login-code`).
  - Enforced explicit `max_attempts = 5` on `email_verify` tokens, marked OTP tokens consumed once `max_attempts` is reached, and invalidated active `login_otp` codes alongside sessions during password reset.
- **Approval, Account Status & Workflow Enforcement**:
  - Blocked `Restricted` accounts from checking out (`POST /api/orders/checkout`), posting reviews (`POST /api/buyer/reviews`), or sending buyer messages (`POST /api/buyer/messages`), and enforced active account checks on seller product and promotion endpoints.
  - Enforced `Approved` + `Active` seller status across promo creation/modification (`POST/PUT/PATCH /api/promos*`) and inside promo cart evaluation (`evaluateCartPromotions`) so unapproved or suspended sellers' promo codes are rejected at checkout.
  - Prevented reopening `Cancelled` orders or confirming payment on `Cancelled` orders so restored inventory stays accurate.
  - Required prior customer/order interaction before a seller can message a buyer (`POST /api/seller/messages/:buyerId`), and validated referenced `productId` / `orderId` ownership on both buyer and seller messaging endpoints.
- **Strict ID, Array Bounds & Path Confinement**:
  - Applied `parsePositiveIntId` validation and `.changes === 0` (`404`) handling across admin, seller, buyer, promo, marketplace, and notification routes.
  - Enforced strict upload path validation (`isSafePublicUploadPath`, `isSafeUploadFilename`) across storefront photo selection, product image arrays, admin document downloads (`X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox`), and startup asset restoration, plus pre-decode base64 size guards in `saveBase64Files`.
  - Bounded checkout cart arrays (max `50` items, quantities `1`–`999`) and payment amounts (`<= 10,000,000`).
- **OAuth Messaging & Notification Polling Hardening**:
  - Restricted OAuth popup `postMessage` target and listener origins strictly to `window.location.origin`.
  - Updated `NotificationsContext` to pause polling when the browser tab is hidden, prevent overlapping requests, and poll every `12s` when visible.
- **Browser Security Headers, Payment Rate Limiting & Strict Input Validation**:
  - Added `Permissions-Policy: camera=(), microphone=(), geolocation=(self)`, `X-Permitted-Cross-Domain-Policies: none`, and conditional HTTPS `Strict-Transport-Security` alongside `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: strict-origin-when-cross-origin`.
  - Added dedicated rate limiters on checkout (`checkoutLimiter`: `25` requests per 10 minutes) and online payment endpoints (`paymentLimiter`: `30` requests per 10 minutes on account resolution, initialization, verification, and status polling).
  - Enforced strict integer product IDs and cart quantities (`Number.isInteger(...)`) in `POST /api/orders/checkout` and `evaluateCartPromotions` to reject fractional or malformed quantities, and tightened online payment verification to reject `Cancelled` orders with strict 1-pesewa rounding tolerance.
  - Enforced safe URI scheme filtering (`http(s):`, `/`, or base64 image data URIs) inside `SafeAssetImage`, and removed all test phone numbers and test-mode hints from API responses and client components.

---

## PoC Verification

### Latest Hardening Trace (Current Review)

- **Host Header & Email Link Validation**: A request supplying a crafted `x-forwarded-host` value containing path/userinfo characters fails `SAFE_HOST_HEADER_RE` in `getAppBaseUrl(req)` and falls back to the configured `APP_URL`, `process.env.URL`, or `localhost:3000`. **Fix Verified.**
- **OAuth Popup Script Escaping**: Any message containing `<`, `>`, `&`, or line-separator characters passed to `renderOAuthPopupResultHtml` is encoded via `safeJsonForInlineScript` (e.g., `\u003c`), and `redirectPath` values not starting with a single `/` normalize to `/`. **Fix Verified.**
- **Refund Webhook Empty-Reference Guard**: In `POST /api/payments/paystack/webhook`, if a `refund.processed` or `refund.failed` payload omits `transaction_reference` while carrying `data.id`, only `rr.paystack_refund_id = ? AND rr.paystack_refund_id != ''` is queried — empty strings can never match unrelated rows. **Fix Verified.**
- **Rider Trip Completed/Cancelled Guard & Privacy Headers**: `GET /api/marketplace/rider-trip` now filters out `Completed` and `Cancelled` orders inside SQL (`NOT IN ('Completed', 'Cancelled')`) and returns `Referrer-Policy: no-referrer` and `X-Robots-Tag: noindex, nofollow`. **Fix Verified.**
- **Upload Extension Normalization**: When `maybeMultipart` verifies a file header via `detectFileMagicMime`, any mismatched filename extension is renamed on disk to the canonical extension mapped from the verified MIME type (e.g., `.jpg`, `.png`, `.webp`, `.gif`, `.avif`, `.pdf`). **Fix Verified.**

All earlier checks below were executed end-to-end against the live Express application (`createApp()`) and SQLite database, confirming clean rejection of unauthorized or tampered requests and zero leftover test records:

1. **Administrator Dashboard Access Control (`/api/admin/bootstrap`)**:
   - Unauthenticated request -> `401 Unauthorized`
   - Authenticated Buyer request -> `403 Forbidden`
   - Authenticated Seller request -> `403 Forbidden`
   - Authenticated Administrator request -> `200 OK`
2. **Private Verification Document Protection**:
   - Direct `/uploads/<doc>` request -> `404 Not Found`
   - Buyer requesting `/api/admin/documents/:docId` -> `403 Forbidden`
   - Administrator requesting `/api/admin/documents/:docId` -> `200 OK` with `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox`.
3. **Public Storefront & Payment Detail Isolation**:
   - Approved seller storefront (`/api/marketplace/sellers/:id`) returned `200 OK` without `momoNumber` or `bankAccountNumber`.
   - Unapproved seller storefront returned `404 Not Found`.
4. **Privilege Escalation & Unapproved Seller Controls**:
   - Registering with `role: "admin"` returned `400 Bad Request`.
   - Unapproved seller creating products (`POST /api/seller/products`) or promo codes (`POST /api/promos`) returned `403 Forbidden`.
5. **Upload Path Traversal, CSRF & Account Restriction Checks**:
   - Storefront update using `existingUrl: "/uploads/public/../../server/db.ts"` was rejected with `400 Bad Request`.
   - Checkout (`POST /api/orders/checkout`) without `X-CSRF-Token` returned `403 Forbidden`.
   - Checkout from a `Restricted` buyer account returned `403 Forbidden`.
6. **Checkout Price, Fractional Quantity & Config Hygiene Checks**:
   - Negative quantity (`-2`), fractional quantity (`1.5`), and excessive quantity (`1000`) returned `400 Bad Request`.
   - Checkout supplying tampered `price: 0.01`, `unitPrice: 0.01`, and `discountPercent: 99` ignored client values, computed total server-side (`2 * GHS 120` with `10%` promo = `GHS 216`), and decremented product stock accurately.
   - Security headers (`X-Content-Type-Options: nosniff`, `Permissions-Policy`, `X-Permitted-Cross-Domain-Policies: none`) confirmed on live API responses, and `/api/payments/paystack/config` confirmed free of any test phone numbers or test-mode flags.
7. **Cross-Account Access (IDOR), Public Tracking & Notifications**:
   - Buyer B reading or reporting payment on Buyer A's order returned `404 Not Found`; malformed order ID returned `400 Bad Request`.
   - Public `/api/marketplace/track/:reference` omitted `buyerName`, `buyerEmail`, and `buyerPhone`.
   - Buyer B marking Buyer A's notification read or deleting Buyer A's notification returned `404 Not Found`; invalid notification ID returned `400 Bad Request`.
8. **Messaging Guard, Buyer Archiving & Cancelled Order Integrity**:
   - Seller messaging an unrelated buyer returned `403 Forbidden`.
   - Buyer cancelling order restored inventory (`2 -> 4`); seller attempting to reopen or confirm payment on the cancelled order returned `400 Bad Request`.
   - Buyer archiving a completed/cancelled order hides it only from buyer history while keeping seller order & analytics records intact.
9. **Authentication, Session Revocation & Rate Limits**:
   - 5 invalid login OTP attempts triggered `429 Too Many Requests` and invalidated the token so subsequent verification with the valid code returned `400 Bad Request`.
   - `POST /api/auth/logout` and `POST /api/auth/reset-password` immediately invalidated active sessions (`GET /api/auth/me` returned `user: null`) and pending login OTPs.
   - Repeated login requests with rotating emails from one IP hit `429 Too Many Requests`; repeated `/api/marketplace/track/:reference` requests hit `429 Too Many Requests`.
10. **Credential Hygiene, Private KYC Disk Scrubbing & Dependency Audit**:
   - Removed literal initial administrator password from `server/db.ts`, replaced with `ADMIN_INITIAL_PASSWORD` environment variable support.
   - Verified `DELETE /api/seller/application/documents/:docId` enforces `seller_profile_id` ownership and removes the stored Ghana Card / KYC file cleanly inside `PRIVATE_UPLOAD_DIR`.
   - Verified `Permissions-Policy: camera=(), microphone=(), geolocation=(self)` allows first-party rider GPS tracking while blocking third-party embeds.
   - Ran `bun audit` across 350 locked packages with `0` vulnerabilities found.
11. **Private Admin Isolation & Main vs. Delegated Administrator Controls**:
   - Confirmed public sign-in (`/login`) exposes zero administrator setup prompts and legacy `/api/auth/admin-setup-status` and `/api/auth/admin-claim` routes return `404 Not Found`.
   - Verified Main Administrator (`aidoomichael60@gmail.com`, `isMainAdmin: true`) can create delegated administrators (`POST /api/admin/admins` -> `201`), reset delegated administrator passwords with immediate session revocation (`POST /api/admin/admins/:id/reset-password` -> `200`), suspend (`PATCH /api/admin/users/:id/status`), and revoke admin access (`DELETE /api/admin/admins/:id` -> `200`).
   - Verified delegated administrators (`isMainAdmin: false`) can operate day-to-day admin dashboards (`200`), receive `403 Forbidden` when attempting to create admins, reset admin passwords, or modify/revoke the Main Administrator, and receive zero self-service reset tokens on `POST /api/auth/forgot-password`.


