export type SmsProvider = 'mnotify' | 'arkesel';

export interface SmsSendResult {
  delivered: boolean;
  status: 'sent' | 'sandbox' | 'not_configured' | 'invalid_phone' | 'failed';
  provider?: SmsProvider;
  error?: string;
}

const MNOTIFY_QUICK_SEND_URL = 'https://api.mnotify.com/api/sms/quick';
const ARKESEL_SEND_URL = 'https://sms.arkesel.com/api/v2/sms/send';

/**
 * Normalizes a Ghanaian phone number into international format (e.g. 233241234567).
 * Returns null if the number does not look like a valid Ghana mobile/landline number.
 */
export function normalizeGhanaPhoneForSms(rawPhone: string | null | undefined): string | null {
  if (!rawPhone || typeof rawPhone !== 'string') return null;
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length === 10 && digits.startsWith('0')) {
    return `233${digits.slice(1)}`;
  }
  if (digits.length === 13 && digits.startsWith('2330')) {
    return `233${digits.slice(4)}`;
  }
  if (digits.length === 12 && digits.startsWith('233')) {
    return digits;
  }
  if (digits.length === 9 && /^[235]\d{8}$/.test(digits)) {
    return `233${digits}`;
  }
  return null;
}

function logSmsWarning(provider: SmsProvider, detail: string, secretToRedact?: string) {
  let safeDetail = String(detail || '').replace(/\s+/g, ' ').slice(0, 180);
  if (secretToRedact) {
    safeDetail = safeDetail.split(secretToRedact).join('[REDACTED]');
    safeDetail = safeDetail.split(encodeURIComponent(secretToRedact)).join('[REDACTED]');
  }
  console.warn(`[SMS:${provider}] ${safeDetail}`);
}

/**
 * Normalizes a Ghanaian phone number into mNotify's local 10-digit format (e.g. 0241234567).
 */
export function normalizeGhanaPhoneForMnotify(rawPhone: string | null | undefined): string | null {
  const intl = normalizeGhanaPhoneForSms(rawPhone);
  if (!intl) return null;
  return `0${intl.slice(3)}`;
}

/**
 * Resolves the active SMS provider.
 * Honors explicit SMS_PROVIDER when set and its key exists; otherwise prefers mNotify
 * when MNOTIFY_API_KEY is configured (real-phone free starter texts), then Arkesel.
 */
export function resolveSmsProvider(): SmsProvider | null {
  const preferred = (process.env.SMS_PROVIDER || '').trim().toLowerCase();
  const hasMnotify = Boolean(process.env.MNOTIFY_API_KEY?.trim());
  const hasArkesel = Boolean(process.env.ARKESEL_API_KEY?.trim());

  if (preferred === 'mnotify') return hasMnotify ? 'mnotify' : null;
  if (preferred === 'arkesel') return hasArkesel ? 'arkesel' : null;
  if (hasMnotify) return 'mnotify';
  if (hasArkesel) return 'arkesel';
  return null;
}

export function isSmsConfigured(): boolean {
  return resolveSmsProvider() !== null;
}

function sanitizeSenderId(raw: string | undefined, allowSpaces: boolean): string {
  const cleaned = (raw || 'AIDOOMART')
    .trim()
    .replace(allowSpaces ? /[^A-Za-z0-9 ]/g : /[^A-Za-z0-9]/g, '')
    .slice(0, 11);
  return cleaned || 'AIDOOMART';
}

async function sendViaMnotify(params: {
  phone: string | null | undefined;
  message: string;
}): Promise<SmsSendResult> {
  const apiKey = process.env.MNOTIFY_API_KEY?.trim();
  if (!apiKey) {
    return { delivered: false, status: 'not_configured', provider: 'mnotify' };
  }

  const recipient = normalizeGhanaPhoneForMnotify(params.phone);
  if (!recipient) {
    logSmsWarning('mnotify', 'Skipped SMS because phone number is not a valid Ghana number.', apiKey);
    return { delivered: false, status: 'invalid_phone', provider: 'mnotify' };
  }

  const sender = sanitizeSenderId(process.env.MNOTIFY_SENDER_ID, false);
  const url = `${MNOTIFY_QUICK_SEND_URL}?key=${encodeURIComponent(apiKey)}`;

  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        recipient: [recipient],
        sender,
        message: params.message,
        is_schedule: false,
        schedule_date: '',
      }),
      signal: AbortSignal.timeout(8000),
    });

    const payload = (await resp.json().catch(() => ({}))) as {
      status?: string;
      code?: string | number;
      message?: string;
      summary?: { total_sent?: number };
    };

    if (!resp.ok) {
      logSmsWarning(
        'mnotify',
        `HTTP ${resp.status} code=${String(payload?.code ?? '')} msg=${String(payload?.message || '')} sender=${sender}`,
        apiKey
      );
      return {
        delivered: false,
        status: 'failed',
        provider: 'mnotify',
        error: `SMS gateway returned HTTP ${resp.status}.`,
      };
    }

    const codeStr = String(payload?.code ?? '');
    const statusStr = String(payload?.status || '').toLowerCase();
    const accepted =
      codeStr === '2000' ||
      (statusStr === 'success' && (payload?.summary?.total_sent ?? 1) > 0);

    if (!accepted) {
      logSmsWarning(
        'mnotify',
        `Rejected code=${codeStr} status=${statusStr} msg=${String(payload?.message || '')} sender=${sender}`,
        apiKey
      );
      return {
        delivered: false,
        status: 'failed',
        provider: 'mnotify',
        error: 'SMS gateway rejected message.',
      };
    }

    return { delivered: true, status: 'sent', provider: 'mnotify' };
  } catch (err: any) {
    // Never include err.message here because mNotify authenticates via URL query parameter.
    const reason = err?.name === 'TimeoutError' ? 'SMS request timed out.' : 'SMS gateway unreachable.';
    logSmsWarning('mnotify', reason, apiKey);
    return {
      delivered: false,
      status: 'failed',
      provider: 'mnotify',
      error: reason,
    };
  }
}

async function sendViaArkesel(params: {
  phone: string | null | undefined;
  message: string;
}): Promise<SmsSendResult> {
  const apiKey = process.env.ARKESEL_API_KEY?.trim();
  if (!apiKey) {
    return { delivered: false, status: 'not_configured', provider: 'arkesel' };
  }

  const recipient = normalizeGhanaPhoneForSms(params.phone);
  if (!recipient) {
    return { delivered: false, status: 'invalid_phone', provider: 'arkesel' };
  }

  const sender = sanitizeSenderId(process.env.ARKESEL_SENDER_ID, true);
  const sandbox = process.env.ARKESEL_SANDBOX === 'true';

  try {
    const resp = await fetch(ARKESEL_SEND_URL, {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        sender,
        message: params.message,
        recipients: [recipient],
        sandbox,
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!resp.ok) {
      logSmsWarning('arkesel', `HTTP ${resp.status} sender=${sender}`, apiKey);
      return {
        delivered: false,
        status: 'failed',
        provider: 'arkesel',
        error: `SMS gateway returned HTTP ${resp.status}.`,
      };
    }

    const payload = (await resp.json().catch(() => ({}))) as { status?: string; message?: string };
    if (String(payload?.status || '').toLowerCase() === 'error') {
      logSmsWarning('arkesel', `Rejected msg=${String(payload?.message || '')} sender=${sender}`, apiKey);
      return {
        delivered: false,
        status: 'failed',
        provider: 'arkesel',
        error: 'SMS gateway rejected message.',
      };
    }

    return { delivered: true, status: sandbox ? 'sandbox' : 'sent', provider: 'arkesel' };
  } catch (err: any) {
    const reason = err?.name === 'TimeoutError' ? 'SMS request timed out.' : 'SMS gateway unreachable.';
    logSmsWarning('arkesel', reason, apiKey);
    return {
      delivered: false,
      status: 'failed',
      provider: 'arkesel',
      error: reason,
    };
  }
}

async function sendSmsMessage(params: {
  phone: string | null | undefined;
  message: string;
}): Promise<SmsSendResult> {
  const provider = resolveSmsProvider();
  if (!provider) {
    return { delivered: false, status: 'not_configured' };
  }
  if (provider === 'mnotify') {
    return sendViaMnotify(params);
  }
  return sendViaArkesel(params);
}

/**
 * Sends a warm welcome + 6-digit account verification code via SMS when someone registers.
 * Kept strictly under 160 GSM-7 characters (1 SMS credit per signup).
 */
export async function sendWelcomeVerifySms(params: {
  phone: string | null | undefined;
  otpCode: string;
  expiresMinutes?: number;
}): Promise<SmsSendResult> {
  const ttl = params.expiresMinutes ?? 15;
  const message = `Welcome to AIDOOMART! Thank you for choosing us. Your verification code is ${params.otpCode} (expires in ${ttl} min). Never share this code.`;
  return sendSmsMessage({ phone: params.phone, message });
}

/**
 * Sends a 6-digit login verification code via the configured Ghana SMS gateway
 * (mNotify for free real-phone trial SMS, or Arkesel for bulk/sandbox).
 * Never logs API keys, request URLs, or OTP codes, and falls back safely without throwing.
 */
export async function sendLoginOtpSms(params: {
  phone: string | null | undefined;
  otpCode: string;
  expiresMinutes?: number;
}): Promise<SmsSendResult> {
  const ttl = params.expiresMinutes ?? 15;
  const message = `AIDOOMART security code: ${params.otpCode}. Expires in ${ttl} min. Do not share this code with anyone.`;
  return sendSmsMessage({ phone: params.phone, message });
}
