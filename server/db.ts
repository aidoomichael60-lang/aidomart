import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { hashPassword } from './security.ts';
import { DEFAULT_FAQS } from './cmsDefaults.ts';

export const IS_SERVERLESS = Boolean(
  process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME
);

export const DB_PATH = process.env.AIDOMART_DB_PATH
  ? path.resolve(process.env.AIDOMART_DB_PATH)
  : IS_SERVERLESS
    ? path.join('/tmp', 'aidomart.db')
    : path.join(process.cwd(), 'aidomart.db');

export const SINGLE_ADMIN_EMAIL = 'aidoomichael60@gmail.com';

function createDbInstance(): Database.Database {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const instance = new Database(DB_PATH);
  instance.pragma(IS_SERVERLESS ? 'journal_mode = DELETE' : 'journal_mode = WAL');
  instance.pragma('foreign_keys = ON');
  return instance;
}

export let db = createDbInstance();

export function closeDatabase() {
  try {
    db.close();
  } catch {
    // ignore close error
  }
}

export function reopenDatabase() {
  closeDatabase();
  for (const suffix of ['-wal', '-shm']) {
    try {
      fs.unlinkSync(`${DB_PATH}${suffix}`);
    } catch {
      // ignore missing sidecar files
    }
  }
  db = createDbInstance();
  initDatabase();
  return db;
}

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      phone TEXT,
      role TEXT NOT NULL CHECK (role IN ('buyer', 'seller', 'admin')),
      is_main_admin INTEGER NOT NULL DEFAULT 0,
      created_by_admin_id INTEGER,
      email_verified INTEGER NOT NULL DEFAULT 0,
      login_2fa_enabled INTEGER NOT NULL DEFAULT 1,
      sound_enabled INTEGER NOT NULL DEFAULT 1,
      account_status TEXT NOT NULL DEFAULT 'Active' CHECK (account_status IN ('Active', 'Restricted', 'Suspended')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      csrf_token TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS known_devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      device_hash TEXT NOT NULL,
      device_label TEXT NOT NULL,
      user_agent TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, device_hash)
    );

    CREATE TABLE IF NOT EXISTS oauth_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT NOT NULL CHECK (provider IN ('google', 'apple')),
      provider_user_id TEXT NOT NULL,
      provider_email TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(provider, provider_user_id)
    );

    CREATE TABLE IF NOT EXISTS verification_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      purpose TEXT NOT NULL CHECK (purpose IN ('email_verify', 'login_otp', 'password_reset')),
      token_hash TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 5,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS seller_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      legal_name TEXT NOT NULL,
      business_name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      categories_json TEXT NOT NULL DEFAULT '[]',
      physical_address TEXT NOT NULL DEFAULT '',
      location_city TEXT NOT NULL DEFAULT '',
      delivery_pickup_notes TEXT NOT NULL DEFAULT '',
      storefront_image TEXT,
      business_photos_json TEXT NOT NULL DEFAULT '[]',
      application_status TEXT NOT NULL DEFAULT 'Pending Review'
        CHECK (application_status IN ('Draft', 'Pending Review', 'Additional Information Required', 'Approved', 'Rejected', 'Suspended')),
      verified_badge INTEGER NOT NULL DEFAULT 0,
      admin_feedback TEXT,
      physical_inspection_conducted INTEGER NOT NULL DEFAULT 0,
      physical_inspection_date TEXT,
      physical_inspection_notes TEXT,
      reviewed_by_id INTEGER REFERENCES users(id),
      reviewed_at TEXT,
      momo_enabled INTEGER NOT NULL DEFAULT 0,
      momo_provider TEXT NOT NULL DEFAULT '',
      momo_account_name TEXT NOT NULL DEFAULT '',
      momo_number TEXT NOT NULL DEFAULT '',
      momo_instructions TEXT NOT NULL DEFAULT '',
      bank_enabled INTEGER NOT NULL DEFAULT 0,
      bank_name TEXT NOT NULL DEFAULT '',
      bank_account_name TEXT NOT NULL DEFAULT '',
      bank_account_number TEXT NOT NULL DEFAULT '',
      bank_branch TEXT NOT NULL DEFAULT '',
      bank_instructions TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS seller_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      seller_profile_id INTEGER NOT NULL REFERENCES seller_profiles(id) ON DELETE CASCADE,
      original_name TEXT NOT NULL,
      stored_path TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      doc_type TEXT NOT NULL DEFAULT 'supporting_document',
      uploaded_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS seller_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      seller_profile_id INTEGER NOT NULL REFERENCES seller_profiles(id) ON DELETE CASCADE,
      actor_user_id INTEGER NOT NULL REFERENCES users(id),
      action TEXT NOT NULL,
      previous_status TEXT,
      new_status TEXT,
      verified_badge_state INTEGER,
      physical_inspection_conducted INTEGER NOT NULL DEFAULT 0,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      slug TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category_id INTEGER NOT NULL REFERENCES categories(id),
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      price REAL NOT NULL CHECK (price >= 0),
      stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
      variations_json TEXT NOT NULL DEFAULT '[]',
      sizes_json TEXT NOT NULL DEFAULT '[]',
      colors_json TEXT NOT NULL DEFAULT '[]',
      images_json TEXT NOT NULL DEFAULT '[]',
      published INTEGER NOT NULL DEFAULT 1,
      moderated_reason TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_reference TEXT NOT NULL UNIQUE,
      checkout_batch_ref TEXT NOT NULL,
      buyer_id INTEGER NOT NULL REFERENCES users(id),
      buyer_name TEXT NOT NULL,
      buyer_email TEXT NOT NULL,
      buyer_phone TEXT NOT NULL,
      seller_id INTEGER NOT NULL REFERENCES users(id),
      fulfillment_method TEXT NOT NULL CHECK (fulfillment_method IN ('Delivery', 'Pickup')),
      delivery_address TEXT NOT NULL DEFAULT '',
      delivery_notes TEXT NOT NULL DEFAULT '',
      promo_code_used TEXT,
      discount_percent REAL NOT NULL DEFAULT 0,
      subtotal_amount REAL NOT NULL,
      discount_amount REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL,
      order_status TEXT NOT NULL DEFAULT 'Pending Seller Confirmation'
        CHECK (order_status IN ('Pending Seller Confirmation', 'Confirmed', 'Processing', 'Ready for Pickup / Dispatch', 'Completed', 'Cancelled')),
      tracking_stage TEXT NOT NULL DEFAULT 'Order Placed',
      tracking_location TEXT NOT NULL DEFAULT '',
      tracking_note TEXT NOT NULL DEFAULT '',
      estimated_delivery TEXT NOT NULL DEFAULT '',
      courier_contact TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS order_tracking_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      stage TEXT NOT NULL,
      location TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      actor_user_id INTEGER NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS seller_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      buyer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
      order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
      message TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id),
      product_title TEXT NOT NULL,
      product_image TEXT,
      selected_variation TEXT NOT NULL DEFAULT '',
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      unit_price REAL NOT NULL,
      line_total REAL NOT NULL,
      promo_code_used TEXT,
      discount_percent REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      final_line_total REAL NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
      order_reference TEXT NOT NULL,
      buyer_id INTEGER NOT NULL REFERENCES users(id),
      seller_id INTEGER NOT NULL REFERENCES users(id),
      amount_due REAL NOT NULL,
      amount_reported REAL,
      amount_confirmed REAL,
      payment_method TEXT,
      transaction_reference TEXT,
      reported_paid_at TEXT,
      buyer_notes TEXT,
      status TEXT NOT NULL DEFAULT 'Not Reported'
        CHECK (status IN (
          'Not Reported',
          'Payment Reported — Awaiting Seller Verification',
          'Payment Confirmed',
          'Payment Not Received',
          'Payment Amount Mismatch',
          'Payment Under Review',
          'Payment Cancelled',
          'Refund Pending',
          'Refunded'
        )),
      verified_by_id INTEGER REFERENCES users(id),
      verified_at TEXT,
      seller_notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payment_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payment_id INTEGER NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
      action TEXT NOT NULL,
      status TEXT NOT NULL,
      actor_user_id INTEGER NOT NULL REFERENCES users(id),
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      buyer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
      comment TEXT NOT NULL,
      seller_response TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(order_id, product_id, buyer_id)
    );

    CREATE TABLE IF NOT EXISTS promo_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL DEFAULT '',
      campaign_type TEXT NOT NULL DEFAULT 'General Promotion',
      discount_percent REAL NOT NULL CHECK (discount_percent > 0 AND discount_percent <= 90),
      applies_to TEXT NOT NULL DEFAULT 'all' CHECK (applies_to IN ('all', 'selected')),
      first_time_only INTEGER NOT NULL DEFAULT 0,
      starts_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      manually_ended INTEGER NOT NULL DEFAULT 0,
      seller_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      created_by_user_id INTEGER NOT NULL REFERENCES users(id),
      extension_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS promo_code_products (
      promo_code_id INTEGER NOT NULL REFERENCES promo_codes(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      PRIMARY KEY (promo_code_id, product_id)
    );

    CREATE TABLE IF NOT EXISTS promo_redemptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      promo_code_id INTEGER NOT NULL REFERENCES promo_codes(id) ON DELETE CASCADE,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      buyer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      discount_amount REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(promo_code_id, order_id)
    );

    CREATE TABLE IF NOT EXISTS promo_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      promo_code_id INTEGER NOT NULL REFERENCES promo_codes(id) ON DELETE CASCADE,
      actor_user_id INTEGER NOT NULL REFERENCES users(id),
      action TEXT NOT NULL,
      old_expires_at TEXT,
      new_expires_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS seller_promotions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      banner_image TEXT,
      status TEXT NOT NULL DEFAULT 'Draft'
        CHECK (status IN ('Draft', 'Pending Review', 'Published', 'Rejected', 'Expired', 'Unpublished')),
      starts_at TEXT,
      expires_at TEXT,
      admin_note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS complaints (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
      reporter_id INTEGER NOT NULL REFERENCES users(id),
      target_seller_id INTEGER REFERENCES users(id),
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Under Review', 'Resolved', 'Closed')),
      seller_response TEXT,
      admin_notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      link TEXT,
      type TEXT NOT NULL DEFAULT 'info',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS email_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipient_email TEXT NOT NULL,
      subject TEXT NOT NULL,
      event_type TEXT NOT NULL,
      dedup_key TEXT,
      status TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'skipped_unconfigured')),
      brevo_message_id TEXT,
      error_message TEXT,
      attempts INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      actor_email TEXT NOT NULL DEFAULT '',
      actor_role TEXT NOT NULL DEFAULT 'system',
      event_type TEXT NOT NULL,
      summary TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS refund_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
      order_reference TEXT NOT NULL,
      payment_id INTEGER NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
      buyer_id INTEGER NOT NULL REFERENCES users(id),
      seller_id INTEGER NOT NULL REFERENCES users(id),
      amount_requested REAL NOT NULL,
      reason_category TEXT NOT NULL,
      reason_details TEXT NOT NULL,
      return_account_details TEXT NOT NULL DEFAULT '',
      stage TEXT NOT NULL DEFAULT 'Requested'
        CHECK (stage IN (
          'Requested',
          'Under Seller Review',
          'Seller Approved',
          'Disputed',
          'Under Admin Review',
          'Admin Approved',
          'Admin Rejected',
          'Processing Paystack Refund',
          'Refunded',
          'Cancelled'
        )),
      seller_response_note TEXT NOT NULL DEFAULT '',
      seller_responded_at TEXT,
      admin_decision_note TEXT NOT NULL DEFAULT '',
      admin_decided_by INTEGER REFERENCES users(id),
      admin_decided_at TEXT,
      paystack_refund_id TEXT,
      paystack_refund_status TEXT,
      refunded_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS refund_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      refund_request_id INTEGER NOT NULL REFERENCES refund_requests(id) ON DELETE CASCADE,
      stage TEXT NOT NULL,
      actor_user_id INTEGER REFERENCES users(id),
      actor_role TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS wishlist_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      buyer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      saved_price REAL NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(buyer_id, product_id)
    );

    CREATE TABLE IF NOT EXISTS faq_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL CHECK (category IN ('buyer', 'seller', 'payment')),
      question TEXT NOT NULL,
      answer TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 100,
      is_published INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS contact_submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'New' CHECK (status IN ('New', 'In Progress', 'Resolved')),
      admin_notes TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cms_documents (
      slug TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL DEFAULT '',
      sections_json TEXT NOT NULL DEFAULT '[]',
      updated_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS platform_campaigns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      campaign_type TEXT NOT NULL DEFAULT 'Newcomer Welcome',
      discount_percent REAL NOT NULL CHECK (discount_percent > 0 AND discount_percent <= 90),
      audience TEXT NOT NULL DEFAULT 'new_buyers' CHECK (audience IN ('new_buyers', 'all_buyers')),
      new_account_days INTEGER NOT NULL DEFAULT 30,
      max_orders_per_buyer INTEGER NOT NULL DEFAULT 1,
      min_order_amount REAL NOT NULL DEFAULT 0,
      max_discount_amount REAL NOT NULL DEFAULT 0,
      starts_at TEXT,
      expires_at TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS admin_oversight_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      actor_name TEXT NOT NULL DEFAULT '',
      actor_email TEXT NOT NULL DEFAULT '',
      actor_is_main_admin INTEGER NOT NULL DEFAULT 0,
      category TEXT NOT NULL DEFAULT 'general',
      action_type TEXT NOT NULL,
      target_type TEXT NOT NULL DEFAULT '',
      target_id TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS background_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_type TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      dedup_key TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 3,
      last_error TEXT,
      run_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS checkout_idempotency (
      idempotency_key TEXT PRIMARY KEY,
      buyer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      checkout_batch_ref TEXT NOT NULL,
      response_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS review_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      review_id INTEGER NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
      reporter_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reporter_key TEXT NOT NULL,
      reason TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Reviewed', 'Dismissed')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(review_id, reporter_key)
    );

    CREATE TABLE IF NOT EXISTS account_deletion_feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_role TEXT NOT NULL CHECK (user_role IN ('buyer', 'seller')),
      reason TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Safe schema migrations for existing SQLite databases
  const userCols = (db.prepare(`PRAGMA table_info(users)`).all() as Array<{ name: string }>).map((c) => c.name);
  if (!userCols.includes('is_main_admin')) {
    db.exec(`ALTER TABLE users ADD COLUMN is_main_admin INTEGER NOT NULL DEFAULT 0;`);
  }
  if (!userCols.includes('created_by_admin_id')) {
    db.exec(`ALTER TABLE users ADD COLUMN created_by_admin_id INTEGER;`);
  }
  if (!userCols.includes('failed_login_attempts')) {
    db.exec(`ALTER TABLE users ADD COLUMN failed_login_attempts INTEGER NOT NULL DEFAULT 0;`);
  }
  if (!userCols.includes('login_locked_until')) {
    db.exec(`ALTER TABLE users ADD COLUMN login_locked_until TEXT;`);
  }
  if (!userCols.includes('login_lock_level')) {
    db.exec(`ALTER TABLE users ADD COLUMN login_lock_level INTEGER NOT NULL DEFAULT 0;`);
  }

  const sellerProfileCols = (db.prepare(`PRAGMA table_info(seller_profiles)`).all() as Array<{ name: string }>).map(
    (c) => c.name
  );
  const missingSellerCols: Array<{ col: string; def: string }> = [
    { col: 'paystack_subaccount_code', def: `TEXT NOT NULL DEFAULT ''` },
    { col: 'paystack_subaccount_id', def: `INTEGER` },
    { col: 'paystack_settlement_bank_code', def: `TEXT NOT NULL DEFAULT ''` },
    { col: 'paystack_settlement_account_number', def: `TEXT NOT NULL DEFAULT ''` },
    { col: 'paystack_account_name', def: `TEXT NOT NULL DEFAULT ''` },
    { col: 'paystack_settlement_type', def: `TEXT NOT NULL DEFAULT ''` },
    { col: 'paystack_verified', def: `INTEGER NOT NULL DEFAULT 0` },
    { col: 'paystack_last_synced_at', def: `TEXT` },
    { col: 'paystack_error', def: `TEXT` },
    { col: 'agreement_accepted', def: `INTEGER NOT NULL DEFAULT 0` },
    { col: 'agreement_version', def: `TEXT NOT NULL DEFAULT ''` },
    { col: 'agreement_accepted_at', def: `TEXT` },
    { col: 'agreement_accepted_ip', def: `TEXT NOT NULL DEFAULT ''` },
    { col: 'ghana_card_number', def: `TEXT NOT NULL DEFAULT ''` },
    { col: 'ghana_post_gps', def: `TEXT NOT NULL DEFAULT ''` },
  ];
  for (const { col, def } of missingSellerCols) {
    if (!sellerProfileCols.includes(col)) {
      db.exec(`ALTER TABLE seller_profiles ADD COLUMN ${col} ${def};`);
    }
  }

  const orderCols = (db.prepare(`PRAGMA table_info(orders)`).all() as Array<{ name: string }>).map(
    (c) => c.name
  );
  const missingOrderCols: Array<{ col: string; def: string }> = [
    { col: 'tracking_stage', def: `TEXT NOT NULL DEFAULT 'Order Placed'` },
    { col: 'tracking_location', def: `TEXT NOT NULL DEFAULT ''` },
    { col: 'tracking_note', def: `TEXT NOT NULL DEFAULT ''` },
    { col: 'estimated_delivery', def: `TEXT NOT NULL DEFAULT ''` },
    { col: 'courier_contact', def: `TEXT NOT NULL DEFAULT ''` },
    { col: 'courier_name', def: `TEXT NOT NULL DEFAULT ''` },
    { col: 'waybill_number', def: `TEXT NOT NULL DEFAULT ''` },
    { col: 'delivery_pin', def: `TEXT NOT NULL DEFAULT ''` },
    { col: 'delivery_confirmed_by', def: `TEXT NOT NULL DEFAULT ''` },
    { col: 'delivery_confirmed_at', def: `TEXT` },
    { col: 'processing_fee_amount', def: `REAL NOT NULL DEFAULT 0` },
    { col: 'buyer_hidden', def: `INTEGER NOT NULL DEFAULT 0` },
    { col: 'rider_token_hash', def: `TEXT NOT NULL DEFAULT ''` },
    { col: 'rider_tracking_active', def: `INTEGER NOT NULL DEFAULT 0` },
    { col: 'rider_lat', def: `REAL` },
    { col: 'rider_lng', def: `REAL` },
    { col: 'rider_heading', def: `REAL` },
    { col: 'rider_speed_kmh', def: `REAL` },
    { col: 'rider_accuracy', def: `REAL` },
    { col: 'rider_updated_at', def: `TEXT` },
    { col: 'pickup_lat', def: `REAL` },
    { col: 'pickup_lng', def: `REAL` },
    { col: 'dropoff_lat', def: `REAL` },
    { col: 'dropoff_lng', def: `REAL` },
  ];
  for (const { col, def } of missingOrderCols) {
    if (!orderCols.includes(col)) {
      db.exec(`ALTER TABLE orders ADD COLUMN ${col} ${def};`);
    }
  }

  const trackingEventCols = (
    db.prepare(`PRAGMA table_info(order_tracking_events)`).all() as Array<{ name: string }>
  ).map((c) => c.name);
  const missingTrackingEventCols: Array<{ col: string; def: string }> = [
    { col: 'courier_name', def: `TEXT NOT NULL DEFAULT ''` },
    { col: 'waybill_number', def: `TEXT NOT NULL DEFAULT ''` },
  ];
  for (const { col, def } of missingTrackingEventCols) {
    if (!trackingEventCols.includes(col)) {
      db.exec(`ALTER TABLE order_tracking_events ADD COLUMN ${col} ${def};`);
    }
  }

  const paymentCols = (db.prepare(`PRAGMA table_info(payments)`).all() as Array<{ name: string }>).map(
    (c) => c.name
  );
  const missingPaymentCols: Array<{ col: string; def: string }> = [
    { col: 'payment_gateway', def: `TEXT NOT NULL DEFAULT 'paystack'` },
    { col: 'paystack_reference', def: `TEXT` },
    { col: 'paystack_access_code', def: `TEXT` },
    { col: 'paystack_authorization_url', def: `TEXT` },
    { col: 'paystack_transaction_id', def: `TEXT` },
    { col: 'paystack_channel', def: `TEXT` },
    { col: 'paystack_paid_at', def: `TEXT` },
    { col: 'platform_fee_percent', def: `REAL NOT NULL DEFAULT 10` },
    { col: 'platform_fee_amount', def: `REAL NOT NULL DEFAULT 0` },
    { col: 'seller_payout_amount', def: `REAL NOT NULL DEFAULT 0` },
    { col: 'processing_fee_amount', def: `REAL NOT NULL DEFAULT 0` },
    { col: 'gateway_verified', def: `INTEGER NOT NULL DEFAULT 0` },
    { col: 'paystack_subaccount_code', def: `TEXT` },
    { col: 'paystack_refund_id', def: `TEXT` },
    { col: 'escrow_status', def: `TEXT NOT NULL DEFAULT 'Not Funded'` },
    { col: 'escrow_released_at', def: `TEXT` },
    { col: 'escrow_release_trigger', def: `TEXT NOT NULL DEFAULT ''` },
  ];
  for (const { col, def } of missingPaymentCols) {
    if (!paymentCols.includes(col)) {
      db.exec(`ALTER TABLE payments ADD COLUMN ${col} ${def};`);
    }
  }

  // Idempotent escrow status backfill for existing orders/payments
  db.exec(`
    UPDATE payments
    SET escrow_status = 'Refunded'
    WHERE status = 'Refunded' AND escrow_status != 'Refunded';

    UPDATE payments
    SET escrow_status = 'Disputed / Frozen'
    WHERE status = 'Refund Pending' AND escrow_status NOT IN ('Refunded', 'Disputed / Frozen');

    UPDATE payments
    SET escrow_status = 'Released on Delivery PIN',
        escrow_released_at = COALESCE(escrow_released_at, (SELECT o.delivery_confirmed_at FROM orders o WHERE o.id = payments.order_id), updated_at),
        escrow_release_trigger = CASE
          WHEN escrow_release_trigger != '' THEN escrow_release_trigger
          ELSE COALESCE((SELECT NULLIF(o.delivery_confirmed_by, '') FROM orders o WHERE o.id = payments.order_id), 'legacy_completed')
        END
    WHERE (gateway_verified = 1 OR status = 'Payment Confirmed')
      AND escrow_status IN ('Not Funded', 'Held Pending Handover PIN')
      AND EXISTS (SELECT 1 FROM orders o WHERE o.id = payments.order_id AND o.order_status = 'Completed');

    UPDATE payments
    SET escrow_status = 'Held Pending Handover PIN'
    WHERE (gateway_verified = 1 OR status = 'Payment Confirmed')
      AND escrow_status = 'Not Funded'
      AND EXISTS (SELECT 1 FROM orders o WHERE o.id = payments.order_id AND o.order_status NOT IN ('Completed', 'Cancelled'));
  `);

  const productCols = (db.prepare(`PRAGMA table_info(products)`).all() as Array<{ name: string }>).map(
    (c) => c.name
  );
  const missingProductCols: Array<{ col: string; def: string }> = [
    { col: 'sizes_json', def: `TEXT NOT NULL DEFAULT '[]'` },
    { col: 'colors_json', def: `TEXT NOT NULL DEFAULT '[]'` },
    { col: 'moderation_status', def: `TEXT NOT NULL DEFAULT 'Approved'` },
    { col: 'moderation_action_by', def: `INTEGER REFERENCES users(id)` },
    { col: 'moderation_updated_at', def: `TEXT` },
    { col: 'prohibited_flags_json', def: `TEXT NOT NULL DEFAULT '[]'` },
    { col: 'duplicate_of_product_id', def: `INTEGER` },
    { col: 'quantity_tiers_json', def: `TEXT NOT NULL DEFAULT '[]'` },
  ];
  for (const { col, def } of missingProductCols) {
    if (!productCols.includes(col)) {
      db.exec(`ALTER TABLE products ADD COLUMN ${col} ${def};`);
    }
  }
  db.exec(
    `UPDATE products SET moderation_status = 'Hidden' WHERE moderated_reason IS NOT NULL AND TRIM(moderated_reason) != '' AND moderation_status = 'Approved';`
  );

  const orderItemCols = (db.prepare(`PRAGMA table_info(order_items)`).all() as Array<{ name: string }>).map(
    (c) => c.name
  );
  const missingOrderItemCols: Array<{ col: string; def: string }> = [
    { col: 'promo_code_used', def: `TEXT` },
    { col: 'discount_percent', def: `REAL NOT NULL DEFAULT 0` },
    { col: 'discount_amount', def: `REAL NOT NULL DEFAULT 0` },
    { col: 'final_line_total', def: `REAL NOT NULL DEFAULT 0` },
  ];
  for (const { col, def } of missingOrderItemCols) {
    if (!orderItemCols.includes(col)) {
      db.exec(`ALTER TABLE order_items ADD COLUMN ${col} ${def};`);
    }
  }

  const promoCols = (db.prepare(`PRAGMA table_info(promo_codes)`).all() as Array<{ name: string }>).map(
    (c) => c.name
  );
  const missingPromoCols: Array<{ col: string; def: string }> = [
    { col: 'title', def: `TEXT NOT NULL DEFAULT ''` },
    { col: 'campaign_type', def: `TEXT NOT NULL DEFAULT 'General Promotion'` },
    { col: 'applies_to', def: `TEXT NOT NULL DEFAULT 'all'` },
    { col: 'first_time_only', def: `INTEGER NOT NULL DEFAULT 0` },
    { col: 'new_account_days', def: `INTEGER NOT NULL DEFAULT 30` },
    { col: 'min_order_amount', def: `REAL NOT NULL DEFAULT 0` },
    { col: 'max_discount_amount', def: `REAL NOT NULL DEFAULT 0` },
    { col: 'is_automatic', def: `INTEGER NOT NULL DEFAULT 0` },
    { col: 'seller_id', def: `INTEGER REFERENCES users(id) ON DELETE CASCADE` },
    { col: 'updated_at', def: `TEXT NOT NULL DEFAULT ''` },
  ];
  for (const { col, def } of missingPromoCols) {
    if (!promoCols.includes(col)) {
      db.exec(`ALTER TABLE promo_codes ADD COLUMN ${col} ${def};`);
    }
  }
  db.exec(`UPDATE promo_codes SET seller_id = created_by_user_id WHERE seller_id IS NULL;`);
  db.exec(`UPDATE promo_codes SET updated_at = created_at WHERE updated_at = '';`);

  const platformCampaignCols = (
    db.prepare(`PRAGMA table_info(platform_campaigns)`).all() as Array<{ name: string }>
  ).map((c) => c.name);
  const missingPlatformCampaignCols: Array<{ col: string; def: string }> = [
    { col: 'min_order_amount', def: `REAL NOT NULL DEFAULT 0` },
    { col: 'max_discount_amount', def: `REAL NOT NULL DEFAULT 0` },
  ];
  for (const { col, def } of missingPlatformCampaignCols) {
    if (!platformCampaignCols.includes(col)) {
      db.exec(`ALTER TABLE platform_campaigns ADD COLUMN ${col} ${def};`);
    }
  }

  const reviewCols = (db.prepare(`PRAGMA table_info(reviews)`).all() as Array<{ name: string }>).map(
    (c) => c.name
  );
  const missingReviewCols: Array<{ col: string; def: string }> = [
    { col: 'is_public_hidden', def: `INTEGER NOT NULL DEFAULT 0` },
    { col: 'admin_moderation_note', def: `TEXT NOT NULL DEFAULT ''` },
  ];
  for (const { col, def } of missingReviewCols) {
    if (!reviewCols.includes(col)) {
      db.exec(`ALTER TABLE reviews ADD COLUMN ${col} ${def};`);
    }
  }

  // Seed official marketplace categories idempotently (no fake products!)
  const defaultCategories = [
    { name: 'Accessories', slug: 'accessories', description: 'Everyday carry, bags, belts, eyewear, and lifestyle accessories.' },
    { name: 'Clothing', slug: 'clothing', description: 'Apparel, tailored wear, casual essentials, and seasonal outfits.' },
    { name: 'Electronics', slug: 'electronics', description: 'Consumer electronics, audio gear, and mobile accessories.' },
    { name: 'Shoes', slug: 'shoes', description: 'Formal footwear, loafers, sandals, and classic everyday pairs.' },
    { name: 'Sneakers', slug: 'sneakers', description: 'Streetwear trainers, athletic runners, and lifestyle kicks.' },
    { name: 'Watches', slug: 'watches', description: 'Analog timepieces, chronographs, smartwatches, and wristwear.' },
    { name: 'Jewelry & Fine Jewellery', slug: 'jewelry', description: 'Rings, necklaces, bracelets, earrings, chains, and fine jewelry.' },
    { name: 'Bags & Luggage', slug: 'bags-luggage', description: 'Handbags, backpacks, travel suitcases, totes, and wallets.' },
    { name: 'Beauty & Cosmetics', slug: 'beauty-cosmetics', description: 'Skincare, makeup, fragrances, hair care, and grooming essentials.' },
    { name: 'Phones & Tablets', slug: 'phones-tablets', description: 'Smartphones, tablets, chargers, cases, and mobile gadgets.' },
    { name: 'Computers & Laptops', slug: 'computers-laptops', description: 'Laptops, desktops, monitors, keyboards, and computer accessories.' },
    { name: 'Home & Kitchen', slug: 'home-kitchen', description: 'Kitchen appliances, cookware, bedding, lighting, and home decor.' },
    { name: 'Furniture', slug: 'furniture', description: 'Living room, bedroom, dining, and office furniture.' },
    { name: 'Health & Wellness', slug: 'health-wellness', description: 'Personal care, fitness accessories, and wellness essentials.' },
    { name: 'Sports & Outdoors', slug: 'sports-outdoors', description: 'Sports apparel, gym gear, bicycles, and outdoor equipment.' },
    { name: 'Books & Stationery', slug: 'books-stationery', description: 'Textbooks, novels, office stationery, and art supplies.' },
    { name: 'Food & Beverages', slug: 'food-beverages', description: 'Packaged foods, snacks, spices, drinks, and pantry essentials.' },
    { name: 'Auto & Motorcycle Parts', slug: 'auto-parts', description: 'Vehicle accessories, spare parts, oils, and maintenance gear.' },
    { name: 'Baby & Kids', slug: 'baby-kids', description: 'Baby apparel, toys, strollers, school bags, and kids essentials.' },
    { name: 'Arts, Crafts & Handmade', slug: 'arts-crafts', description: 'Paintings, beadwork, custom crafts, and traditional artifacts.' },
    { name: 'Musical Instruments', slug: 'musical-instruments', description: 'Guitars, keyboards, microphones, studio and DJ equipment.' },
    { name: 'Tools & Hardware', slug: 'tools-hardware', description: 'Power tools, electrical supplies, plumbing, and DIY gear.' },
    { name: 'Pet Supplies', slug: 'pet-supplies', description: 'Pet food, collars, grooming supplies, and pet accessories.' },
    { name: 'Other / General Merchandise', slug: 'other-merchandise', description: 'Specialty items and unique goods from verified sellers.' },
  ];

  const insertCat = db.prepare(
    `INSERT OR IGNORE INTO categories (name, slug, description, active) VALUES (?, ?, ?, 1)`
  );
  for (const cat of defaultCategories) {
    insertCat.run(cat.name, cat.slug, cat.description);
  }

  // Seed platform settings idempotently (seller-controlled promotions)
  const insertSetting = db.prepare(
    `INSERT OR IGNORE INTO platform_settings (key, value) VALUES (?, ?)`
  );
  insertSetting.run('promo_creator_policy', 'seller');
  db.prepare(`UPDATE platform_settings SET value = 'seller' WHERE key = 'promo_creator_policy' AND value = 'buyer'`).run();
  insertSetting.run('require_login_email_otp', 'true');
  insertSetting.run('ga_measurement_id', '');
  insertSetting.run('support_contact_name', 'Michael Aidoo');
  insertSetting.run('support_email', 'aidoomichael60@gmail.com');
  insertSetting.run('support_phone', '0205283752');
  insertSetting.run('support_whatsapp', '+233205283752');
  insertSetting.run('support_hours', 'Monday – Saturday, 8:00 AM – 6:00 PM GMT');
  insertSetting.run('operating_region', 'Ghana (Online Multi-Vendor Marketplace)');
  insertSetting.run(
    'public_gateway_notice',
    'Online Mobile Money (MTN MoMo, Telecel Cash, AT Money) and Card checkout is supported where active payment gateway settlement is enabled.'
  );

  // Seed default FAQ entries idempotently only when faq_entries table is empty
  const existingFaqCount = (db.prepare(`SELECT COUNT(*) AS cnt FROM faq_entries`).get() as { cnt: number }).cnt;
  if (existingFaqCount === 0) {
    const insertFaq = db.prepare(
      `INSERT INTO faq_entries (category, question, answer, sort_order, is_published) VALUES (?, ?, ?, ?, 1)`
    );
    for (const faq of DEFAULT_FAQS) {
      insertFaq.run(faq.category, faq.question, faq.answer, faq.sortOrder);
    }
  } else {
    const faqMigrations: Array<{ question: string; oldAnswer: string }> = [
      {
        question: 'What documents are required?',
        oldAnswer:
          'During onboarding inside the Seller Dashboard, sellers submit business/operating details, business or storefront photos, and supporting identification or business verification documents for private review by the AIDOOMART Administrator.',
      },
      {
        question: 'Can I register without having a physical shop?',
        oldAnswer:
          'Yes, provided you supply a truthful operating address/dispatch location, valid identity/supporting verification documents, accurate phone/email contact details, and clear delivery or pickup arrangements for buyers.',
      },
      {
        question: 'When do I receive payment?',
        oldAnswer:
          'Settlement timing depends on the active online payment configuration and payout subaccount verification. Once your settlement Mobile Money wallet or bank account is verified and online gateway settlement is active, your 90% seller share is routed according to the payment gateway settlement schedule.',
      },
    ];
    for (const mig of faqMigrations) {
      const targetFaq = DEFAULT_FAQS.find((f) => f.question === mig.question);
      if (targetFaq) {
        db.prepare(
          `UPDATE faq_entries
           SET answer = ?, updated_at = datetime('now')
           WHERE question = ? AND answer = ?`
        ).run(targetFaq.answer, mig.question, mig.oldAnswer);
      }
    }
  }

  // Only the designated Main Administrator holds is_main_admin = 1; delegated sub-admins keep role = 'admin'
  db.prepare(`UPDATE users SET is_main_admin = 0 WHERE LOWER(email) != ?`).run(SINGLE_ADMIN_EMAIL);

  // Seed official Main Administrator account idempotently
  const envAdminPassword = (process.env.ADMIN_INITIAL_PASSWORD || '').trim();
  const existingAdmin = db
    .prepare(`SELECT id, role, password_hash, is_main_admin FROM users WHERE LOWER(email) = ?`)
    .get(SINGLE_ADMIN_EMAIL) as
    | { id: number; role: string; password_hash: string; is_main_admin: number }
    | undefined;
  if (!existingAdmin) {
    const adminPasswordHash = envAdminPassword.length >= 8 ? hashPassword(envAdminPassword) : '';
    db.prepare(`
      INSERT INTO users (email, password_hash, full_name, phone, role, is_main_admin, email_verified, login_2fa_enabled, sound_enabled, account_status)
      VALUES (?, ?, ?, ?, 'admin', 1, 1, 0, 1, 'Active')
    `).run(SINGLE_ADMIN_EMAIL, adminPasswordHash, 'Michael Aidoo', '0205283752');
  } else {
    if (existingAdmin.role !== 'admin' || !existingAdmin.is_main_admin) {
      db.prepare(
        `UPDATE users SET role = 'admin', is_main_admin = 1, email_verified = 1, login_2fa_enabled = 0, account_status = 'Active' WHERE id = ?`
      ).run(existingAdmin.id);
    }
    if (!existingAdmin.password_hash && envAdminPassword.length >= 8) {
      db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(
        hashPassword(envAdminPassword),
        existingAdmin.id
      );
    }
  }

  // Performance indexes for high-traffic marketplace, dashboard, queue, and tracking queries
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_known_devices_user ON known_devices(user_id);
    CREATE INDEX IF NOT EXISTS idx_verification_tokens_lookup ON verification_tokens(user_id, purpose, used_at);
    CREATE INDEX IF NOT EXISTS idx_verification_tokens_hash ON verification_tokens(token_hash);
    CREATE INDEX IF NOT EXISTS idx_seller_profiles_status ON seller_profiles(application_status, verified_badge);
    CREATE INDEX IF NOT EXISTS idx_seller_documents_profile ON seller_documents(seller_profile_id);
    CREATE INDEX IF NOT EXISTS idx_products_catalog ON products(published, moderated_reason, category_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_products_seller ON products(seller_id, published);
    CREATE INDEX IF NOT EXISTS idx_products_category_price ON products(category_id, price);
    CREATE INDEX IF NOT EXISTS idx_orders_buyer_date ON orders(buyer_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_orders_seller_date ON orders(seller_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_orders_status_date ON orders(order_status, created_at);
    CREATE INDEX IF NOT EXISTS idx_orders_rider_token ON orders(rider_token_hash);
    CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
    CREATE INDEX IF NOT EXISTS idx_order_items_product ON order_items(product_id);
    CREATE INDEX IF NOT EXISTS idx_tracking_events_order_date ON order_tracking_events(order_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id);
    CREATE INDEX IF NOT EXISTS idx_payments_seller_status ON payments(seller_id, status);
    CREATE INDEX IF NOT EXISTS idx_payments_buyer_status ON payments(buyer_id, status);
    CREATE INDEX IF NOT EXISTS idx_payments_paystack_ref ON payments(paystack_reference);
    CREATE INDEX IF NOT EXISTS idx_payment_history_payment ON payment_history(payment_id);
    CREATE INDEX IF NOT EXISTS idx_reviews_product_visible ON reviews(product_id, is_public_hidden, created_at);
    CREATE INDEX IF NOT EXISTS idx_reviews_buyer ON reviews(buyer_id);
    CREATE INDEX IF NOT EXISTS idx_promo_codes_seller_active ON promo_codes(seller_id, manually_ended, expires_at);
    CREATE INDEX IF NOT EXISTS idx_promo_codes_auto ON promo_codes(is_automatic, manually_ended);
    CREATE INDEX IF NOT EXISTS idx_promo_code_products_product ON promo_code_products(product_id);
    CREATE INDEX IF NOT EXISTS idx_promo_redemptions_promo_order ON promo_redemptions(promo_code_id, order_id);
    CREATE INDEX IF NOT EXISTS idx_promo_redemptions_buyer ON promo_redemptions(buyer_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_user_read_date ON notifications(user_id, is_read, created_at);
    CREATE INDEX IF NOT EXISTS idx_seller_messages_thread ON seller_messages(seller_id, buyer_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_seller_messages_order ON seller_messages(order_id);
    CREATE INDEX IF NOT EXISTS idx_refund_requests_stage_date ON refund_requests(stage, created_at);
    CREATE INDEX IF NOT EXISTS idx_refund_requests_order ON refund_requests(order_id);
    CREATE INDEX IF NOT EXISTS idx_refund_requests_buyer ON refund_requests(buyer_id);
    CREATE INDEX IF NOT EXISTS idx_refund_requests_seller ON refund_requests(seller_id);
    CREATE INDEX IF NOT EXISTS idx_refund_requests_paystack_id ON refund_requests(paystack_refund_id);
    CREATE INDEX IF NOT EXISTS idx_refund_events_request ON refund_events(refund_request_id);
    CREATE INDEX IF NOT EXISTS idx_wishlist_buyer ON wishlist_items(buyer_id);
    CREATE INDEX IF NOT EXISTS idx_wishlist_product ON wishlist_items(product_id);
    CREATE INDEX IF NOT EXISTS idx_complaints_status_date ON complaints(status, created_at);
    CREATE INDEX IF NOT EXISTS idx_complaints_reporter ON complaints(reporter_id);
    CREATE INDEX IF NOT EXISTS idx_complaints_target_seller ON complaints(target_seller_id);
    CREATE INDEX IF NOT EXISTS idx_email_logs_date ON email_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_activity_logs_date ON activity_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_oversight_actor_date ON admin_oversight_logs(actor_user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_oversight_category_date ON admin_oversight_logs(category, created_at);
    CREATE INDEX IF NOT EXISTS idx_background_jobs_due ON background_jobs(status, run_at);
    CREATE INDEX IF NOT EXISTS idx_background_jobs_dedup ON background_jobs(dedup_key);
    CREATE INDEX IF NOT EXISTS idx_contact_submissions_status ON contact_submissions(status, id);
    CREATE INDEX IF NOT EXISTS idx_faq_entries_public ON faq_entries(is_published, category, sort_order);
    CREATE INDEX IF NOT EXISTS idx_platform_campaigns_active ON platform_campaigns(is_active, audience);
  `);
}

export function getDbTotalChanges(): number {
  try {
    const row = db.prepare(`SELECT total_changes() AS cnt`).get() as { cnt: number } | undefined;
    return Number(row?.cnt || 0);
  } catch {
    return 0;
  }
}

export function getDbIndexCount(): number {
  try {
    const row = db
      .prepare(`SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'`)
      .get() as { cnt: number } | undefined;
    return Number(row?.cnt || 0);
  } catch {
    return 0;
  }
}

export function createNotification(params: {
  userId: number;
  title: string;
  message: string;
  link?: string | null;
  type?: string;
}) {
  db.prepare(`
    INSERT INTO notifications (user_id, title, message, link, type)
    VALUES (?, ?, ?, ?, ?)
  `).run(
    params.userId,
    params.title,
    params.message,
    params.link ?? null,
    params.type ?? 'info'
  );
}

export function recordActivityLog(params: {
  actorUserId?: number | null;
  actorEmail?: string | null;
  actorRole?: string | null;
  eventType: string;
  summary: string;
  details?: string | null;
}) {
  try {
    db.prepare(`
      INSERT INTO activity_logs (actor_user_id, actor_email, actor_role, event_type, summary, details)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      params.actorUserId ?? null,
      (params.actorEmail || '').slice(0, 180),
      (params.actorRole || 'system').slice(0, 30),
      params.eventType.slice(0, 80),
      params.summary.slice(0, 300),
      (params.details || '').slice(0, 600)
    );
  } catch {
    // Do not fail business operation if activity log write fails
  }
}

export function recordAdminOversightLog(params: {
  actorUserId: number;
  actorName?: string | null;
  actorEmail?: string | null;
  actorIsMainAdmin?: boolean;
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
  ipAddress?: string | null;
}) {
  try {
    db.prepare(`
      INSERT INTO admin_oversight_logs (
        actor_user_id, actor_name, actor_email, actor_is_main_admin,
        category, action_type, target_type, target_id, summary, details, ip_address
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      params.actorUserId,
      (params.actorName || '').slice(0, 120),
      (params.actorEmail || '').slice(0, 180),
      params.actorIsMainAdmin ? 1 : 0,
      params.category.slice(0, 40),
      params.actionType.slice(0, 80),
      (params.targetType || '').slice(0, 60),
      params.targetId !== undefined && params.targetId !== null ? String(params.targetId).slice(0, 60) : '',
      params.summary.slice(0, 300),
      (params.details || '').slice(0, 1000),
      (params.ipAddress || '').slice(0, 80)
    );
  } catch {
    // Never interrupt admin requests or reveal internal oversight logging on failure
  }
}
