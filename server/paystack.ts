import crypto from 'node:crypto';
import { safeTimingEqual } from './security.ts';

export const PLATFORM_FEE_PERCENT = 10;
export const PAYSTACK_TEST_BANK_CODE = '001';
export const PAYSTACK_TEST_ACCOUNT_NUMBER = '0000000000';
export const SELLER_AGREEMENT_VERSION = '2026-01-GHS-10PCT';

export const VALID_REFUND_REASONS = [
  'Item Not Received',
  'Damaged or Defective Item',
  'Wrong Item or Variation Delivered',
  'Missing Parts or Incomplete Order',
  'Quality Significantly Different from Listing',
  'Seller Cancelled / Out of Stock',
  'Duplicate or Overcharged Payment',
] as const;

export type ValidRefundReason = (typeof VALID_REFUND_REASONS)[number];

export interface PaystackProvider {
  name: string;
  code: string;
  type: 'mobile_money' | 'ghipss' | string;
  currency: string;
  active: boolean;
}

export interface PaystackResolvedAccount {
  accountNumber: string;
  accountName: string;
  bankId?: number;
  testModeFallback?: boolean;
}

export interface PaystackSubaccountResult {
  subaccountCode: string;
  id: number;
  businessName: string;
  percentageCharge: number;
  settlementBank: string;
  accountNumber: string;
  active: boolean;
  testModeFallback?: boolean;
}

export interface PaystackInitializeResult {
  authorizationUrl: string;
  accessCode: string;
  reference: string;
}

export interface PaystackVerifiedTransaction {
  id: number;
  reference: string;
  status: string;
  amountPesewas: number;
  amountGhs: number;
  currency: string;
  channel: string;
  paidAt: string | null;
  subaccountCode: string | null;
  metadata: Record<string, any>;
}

export interface PaystackRefundResult {
  id: number;
  status: string;
  amountPesewas: number;
  currency: string;
  transactionReference: string;
}

function getPaystackSecretKey(): string {
  return (process.env.PAYSTACK_SECRET_KEY || '').trim();
}

function getPaystackApiBase(): string {
  const custom = (process.env.PAYSTACK_API_BASE || '').trim();
  return (custom || 'https://api.paystack.co').replace(/\/+$/, '');
}

export function isPaystackConfigured(): boolean {
  return getPaystackSecretKey().length >= 8;
}

export function isPaystackTestMode(): boolean {
  return getPaystackSecretKey().startsWith('sk_test_');
}

export function verifyPaystackWebhookSignature(rawBody: Buffer | undefined, signatureHeader: string | undefined): boolean {
  const secret = getPaystackSecretKey();
  if (!secret || !rawBody || rawBody.length === 0 || typeof signatureHeader !== 'string' || !signatureHeader.trim()) {
    return false;
  }
  const computed = crypto.createHmac('sha512', secret).update(rawBody).digest('hex');
  return safeTimingEqual(computed, signatureHeader.trim().toLowerCase());
}

export function calculatePlatformSplit(amountGhs: number): {
  grossAmount: number;
  platformFeePercent: number;
  platformFeeAmount: number;
  sellerPayoutAmount: number;
} {
  const gross = Number(Math.max(0, amountGhs).toFixed(2));
  const platformFeeAmount = Number(((gross * PLATFORM_FEE_PERCENT) / 100).toFixed(2));
  const sellerPayoutAmount = Number(Math.max(0, gross - platformFeeAmount).toFixed(2));
  return {
    grossAmount: gross,
    platformFeePercent: PLATFORM_FEE_PERCENT,
    platformFeeAmount,
    sellerPayoutAmount,
  };
}

/**
 * Computes the flat 10% platform commission (which includes Paystack processing fees
 * on the platform account bearer) and 90% seller share without adding site-level fees
 * to the buyer's checkout amount. Any MoMo network charges are handled automatically at
 * the Paystack / MoMo PIN prompt.
 */
export function calculateCheckoutCharges(baseOrderAmountGhs: number): {
  baseAmount: number;
  processingFeePercent: number;
  processingFeeAmount: number;
  totalPayableWithFee: number;
  platformFeePercent: number;
  platformFeeAmount: number;
  sellerPayoutAmount: number;
  platformRetentionAmount: number;
} {
  const baseAmount = Number(Math.max(0, baseOrderAmountGhs).toFixed(2));
  const split = calculatePlatformSplit(baseAmount);
  if (baseAmount <= 0) {
    return {
      baseAmount: 0,
      processingFeePercent: 0,
      processingFeeAmount: 0,
      totalPayableWithFee: 0,
      platformFeePercent: split.platformFeePercent,
      platformFeeAmount: 0,
      sellerPayoutAmount: 0,
      platformRetentionAmount: 0,
    };
  }

  return {
    baseAmount,
    processingFeePercent: 0,
    processingFeeAmount: 0,
    totalPayableWithFee: baseAmount,
    platformFeePercent: split.platformFeePercent,
    platformFeeAmount: split.platformFeeAmount,
    sellerPayoutAmount: split.sellerPayoutAmount,
    platformRetentionAmount: split.platformFeeAmount,
  };
}

export function generateDeliveryPin(): string {
  return String(crypto.randomInt(100000, 1000000));
}

async function paystackRequest<T>(
  method: 'GET' | 'POST' | 'PUT',
  endpointPath: string,
  body?: Record<string, unknown>
): Promise<T> {
  const secret = getPaystackSecretKey();
  if (!secret) {
    throw new Error('Online payment gateway is not configured on the server.');
  }

  const url = `${getPaystackApiBase()}${endpointPath}`;
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(12000),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    status?: boolean;
    message?: string;
    data?: T;
  };

  if (!response.ok || payload.status === false) {
    const rawMsg = payload.message || `Online payment gateway request failed with HTTP ${response.status}.`;
    if (
      response.status === 401 ||
      /invalid\s*key|secret\s*key|authorization\s*key|authentication\s*failed/i.test(rawMsg)
    ) {
      console.error('Payment gateway authentication failure:', response.status, rawMsg);
      throw new Error(
        'Online payout & payment verification is temporarily unavailable while gateway activation is in progress. Please try again shortly.'
      );
    }
    const errMsg = rawMsg.replace(/paystack/gi, 'payment gateway');
    throw new Error(errMsg);
  }

  return (payload.data as T) ?? ({} as T);
}

function normalizeGhanaProviderName(rawName: string): string {
  const trimmed = rawName.trim();
  if (/^vodafone(\s+cash)?$/i.test(trimmed)) {
    return trimmed.toLowerCase().includes('cash') ? 'Telecel Cash' : 'Telecel';
  }
  return trimmed.replace(/vodafone/gi, 'Telecel');
}

function isPaystackTestResolveLimitError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('daily limit') ||
    lower.includes('live bank resolves') ||
    lower.includes('test bank') ||
    lower.includes('001') ||
    lower.includes('upgrade to live') ||
    lower.includes('could not resolve account')
  );
}

export async function listGhanaProviders(): Promise<PaystackProvider[]> {
  const [momoList, bankList] = await Promise.all([
    paystackRequest<Array<Record<string, any>>>('GET', '/bank?country=ghana&currency=GHS&type=mobile_money').catch(
      () => []
    ),
    paystackRequest<Array<Record<string, any>>>('GET', '/bank?country=ghana&currency=GHS&type=ghipss').catch(
      () => []
    ),
  ]);

  const seen = new Set<string>();
  const combined: PaystackProvider[] = [];

  for (const row of [...(Array.isArray(momoList) ? momoList : []), ...(Array.isArray(bankList) ? bankList : [])]) {
    const code = String(row.code || '').trim();
    const rawName = String(row.name || '').trim();
    if (!code || !rawName || seen.has(code)) continue;
    seen.add(code);
    combined.push({
      name: normalizeGhanaProviderName(rawName),
      code,
      type: String(row.type || 'ghipss'),
      currency: String(row.currency || 'GHS'),
      active: row.active !== false,
    });
  }

  if (combined.length === 0) {
    const fallbackAll = await paystackRequest<Array<Record<string, any>>>(
      'GET',
      '/bank?country=ghana&currency=GHS'
    ).catch(() => []);
    for (const row of Array.isArray(fallbackAll) ? fallbackAll : []) {
      const code = String(row.code || '').trim();
      const rawName = String(row.name || '').trim();
      if (!code || !rawName || seen.has(code)) continue;
      seen.add(code);
      combined.push({
        name: normalizeGhanaProviderName(rawName),
        code,
        type: String(row.type || 'ghipss'),
        currency: String(row.currency || 'GHS'),
        active: row.active !== false,
      });
    }
  }

  const activeList = combined.filter((p) => p.active);

  if (isPaystackTestMode() && !activeList.some((p) => p.code === PAYSTACK_TEST_BANK_CODE)) {
    activeList.push({
      name: 'Test Mode Payout Bank (001)',
      code: PAYSTACK_TEST_BANK_CODE,
      type: 'ghipss',
      currency: 'GHS',
      active: true,
    });
  }

  return activeList;
}

export async function resolveBankAccount(
  accountNumber: string,
  bankCode: string,
  fallbackAccountName?: string
): Promise<PaystackResolvedAccount> {
  const cleanedAccount = accountNumber.trim();
  const cleanedBank = bankCode.trim();
  const fallbackName = (fallbackAccountName || '').trim() || 'Test Mode Account (Verified)';

  if (isPaystackTestMode() && cleanedBank === PAYSTACK_TEST_BANK_CODE) {
    return {
      accountNumber: cleanedAccount || PAYSTACK_TEST_ACCOUNT_NUMBER,
      accountName: fallbackName,
      testModeFallback: true,
    };
  }

  const params = new URLSearchParams({
    account_number: cleanedAccount,
    bank_code: cleanedBank,
  });

  try {
    const data = await paystackRequest<Record<string, any>>('GET', `/bank/resolve?${params.toString()}`);
    return {
      accountNumber: String(data.account_number || cleanedAccount).trim(),
      accountName: String(data.account_name || '').trim() || fallbackName,
      bankId: data.bank_id !== undefined ? Number(data.bank_id) : undefined,
      testModeFallback: false,
    };
  } catch (err: any) {
    const errMsg = String(err?.message || '');
    if (isPaystackTestMode() && isPaystackTestResolveLimitError(errMsg)) {
      return {
        accountNumber: cleanedAccount,
        accountName: fallbackName,
        testModeFallback: true,
      };
    }
    throw err;
  }
}

export async function upsertSellerSubaccount(params: {
  existingSubaccountCode?: string | null;
  businessName: string;
  settlementBankCode: string;
  accountNumber: string;
  primaryContactEmail: string;
  primaryContactName: string;
  primaryContactPhone: string;
  description?: string;
}): Promise<PaystackSubaccountResult> {
  const buildBody = (settlementBank: string, accountNumber: string) => ({
    business_name: params.businessName.slice(0, 140),
    settlement_bank: settlementBank.trim(),
    account_number: accountNumber.trim(),
    percentage_charge: PLATFORM_FEE_PERCENT,
    description: params.description || `AIDOOMART Seller Storefront — ${PLATFORM_FEE_PERCENT}% Platform Commission`,
    primary_contact_email: params.primaryContactEmail,
    primary_contact_name: params.primaryContactName,
    primary_contact_phone: params.primaryContactPhone,
  });

  const existingCode = (params.existingSubaccountCode || '').trim();
  const submitSubaccount = async (bank: string, acc: string, forceCreate = false) => {
    const body = buildBody(bank, acc);
    return existingCode && !forceCreate
      ? paystackRequest<Record<string, any>>('PUT', `/subaccount/${encodeURIComponent(existingCode)}`, body)
      : paystackRequest<Record<string, any>>('POST', '/subaccount', body);
  };

  let data: Record<string, any>;
  let usedTestFallback = false;

  try {
    data = await submitSubaccount(params.settlementBankCode, params.accountNumber);
  } catch (err: any) {
    const errMsg = String(err?.message || '');
    const lowerErr = errMsg.toLowerCase();
    if (
      existingCode &&
      (lowerErr.includes('not found') ||
        lowerErr.includes('subaccount') ||
        lowerErr.includes('does not exist') ||
        lowerErr.includes('404'))
    ) {
      try {
        data = await submitSubaccount(params.settlementBankCode, params.accountNumber, true);
      } catch (createErr: any) {
        const createMsg = String(createErr?.message || '');
        if (
          isPaystackTestMode() &&
          (isPaystackTestResolveLimitError(createMsg) ||
            createMsg.toLowerCase().includes('account') ||
            createMsg.toLowerCase().includes('bank'))
        ) {
          data = await submitSubaccount(PAYSTACK_TEST_BANK_CODE, PAYSTACK_TEST_ACCOUNT_NUMBER, true);
          usedTestFallback = true;
        } else {
          throw createErr;
        }
      }
    } else if (
      isPaystackTestMode() &&
      (isPaystackTestResolveLimitError(errMsg) ||
        lowerErr.includes('account') ||
        lowerErr.includes('bank'))
    ) {
      data = await submitSubaccount(PAYSTACK_TEST_BANK_CODE, PAYSTACK_TEST_ACCOUNT_NUMBER, true);
      usedTestFallback = true;
    } else {
      throw err;
    }
  }

  const subaccountCode = String(data.subaccount_code || existingCode).trim();
  if (!subaccountCode) {
    throw new Error('Payment gateway did not return a payout account code.');
  }

  return {
    subaccountCode,
    id: Number(data.id || 0),
    businessName: String(data.business_name || params.businessName),
    percentageCharge: Number(data.percentage_charge ?? PLATFORM_FEE_PERCENT),
    settlementBank: String(data.settlement_bank || params.settlementBankCode),
    accountNumber: String(data.account_number || params.accountNumber),
    active: data.active !== false,
    testModeFallback: usedTestFallback,
  };
}

export async function initializeTransaction(params: {
  email: string;
  amountGhs: number;
  reference: string;
  callbackUrl: string;
  subaccountCode: string;
  transactionChargeGhs?: number;
  metadata?: Record<string, unknown>;
  channels?: string[];
}): Promise<PaystackInitializeResult> {
  const amountPesewas = Math.round(Number(params.amountGhs) * 100);
  if (!Number.isFinite(amountPesewas) || amountPesewas < 100) {
    throw new Error('Transaction amount must be at least GHS 1.00 for online checkout.');
  }

  const payloadBody: Record<string, unknown> = {
    email: params.email,
    amount: amountPesewas,
    currency: 'GHS',
    reference: params.reference,
    callback_url: params.callbackUrl,
    subaccount: params.subaccountCode,
    bearer: 'account',
    channels: params.channels || ['card', 'mobile_money'],
    metadata: params.metadata || {},
  };

  if (
    params.transactionChargeGhs !== undefined &&
    Number.isFinite(params.transactionChargeGhs) &&
    params.transactionChargeGhs > 0
  ) {
    const chargePesewas = Math.round(Number(params.transactionChargeGhs) * 100);
    if (chargePesewas > 0 && chargePesewas < amountPesewas) {
      payloadBody.transaction_charge = chargePesewas;
    }
  }

  const data = await paystackRequest<Record<string, any>>('POST', '/transaction/initialize', payloadBody);

  const authorizationUrl = String(data.authorization_url || '').trim();
  if (!authorizationUrl) {
    throw new Error('Payment gateway did not return a checkout authorization URL.');
  }

  return {
    authorizationUrl,
    accessCode: String(data.access_code || '').trim(),
    reference: String(data.reference || params.reference).trim(),
  };
}

export async function verifyTransaction(reference: string): Promise<PaystackVerifiedTransaction> {
  const data = await paystackRequest<Record<string, any>>(
    'GET',
    `/transaction/verify/${encodeURIComponent(reference.trim())}`
  );
  const amountPesewas = Number(data.amount || 0);
  return {
    id: Number(data.id || 0),
    reference: String(data.reference || reference).trim(),
    status: String(data.status || '').toLowerCase(),
    amountPesewas,
    amountGhs: Number((amountPesewas / 100).toFixed(2)),
    currency: String(data.currency || '').toUpperCase(),
    channel: String(data.channel || 'unknown'),
    paidAt: data.paid_at ? String(data.paid_at) : null,
    subaccountCode: data.subaccount?.subaccount_code ? String(data.subaccount.subaccount_code) : null,
    metadata: (data.metadata && typeof data.metadata === 'object' ? data.metadata : {}) as Record<string, any>,
  };
}

export async function createRefund(params: {
  transactionReference: string;
  amountGhs?: number;
  customerNote?: string;
  merchantNote?: string;
}): Promise<PaystackRefundResult> {
  const body: Record<string, unknown> = {
    transaction: params.transactionReference.trim(),
    currency: 'GHS',
  };
  if (params.amountGhs !== undefined && Number.isFinite(params.amountGhs) && params.amountGhs > 0) {
    body.amount = Math.round(params.amountGhs * 100);
  }
  if (params.customerNote) body.customer_note = params.customerNote.slice(0, 200);
  if (params.merchantNote) body.merchant_note = params.merchantNote.slice(0, 200);

  const data = await paystackRequest<Record<string, any>>('POST', '/refund', body);
  return {
    id: Number(data.id || 0),
    status: String(data.status || 'pending').toLowerCase(),
    amountPesewas: Number(data.amount || 0),
    currency: String(data.currency || 'GHS').toUpperCase(),
    transactionReference: String(
      data.transaction?.reference || params.transactionReference
    ).trim(),
  };
}
