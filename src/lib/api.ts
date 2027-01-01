let currentCsrfToken: string | null = null;

export type DataChangeScope = 'marketplace' | 'auth' | 'seller' | 'admin' | 'all';
const DATA_CHANGED_EVENT = 'aidomart:data-changed';

export function emitDataChanged(scope: DataChangeScope = 'all') {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { scope } }));
  }
}

export function subscribeDataChanged(handler: (scope: DataChangeScope) => void) {
  if (typeof window === 'undefined') return () => {};
  const listener = (e: Event) => {
    const scope = ((e as CustomEvent)?.detail?.scope || 'all') as DataChangeScope;
    handler(scope);
  };
  window.addEventListener(DATA_CHANGED_EVENT, listener);
  return () => window.removeEventListener(DATA_CHANGED_EVENT, listener);
}

export function setCsrfToken(token: string | null) {
  currentCsrfToken = token;
}

async function refreshCsrfTokenOnce(): Promise<string | null> {
  try {
    const res = await fetch('/api/auth/me', {
      credentials: 'include',
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => ({}))) as { csrfToken?: string | null };
    if (data.csrfToken) {
      currentCsrfToken = data.csrfToken;
      return data.csrfToken;
    }
  } catch {
    // ignore network error
  }
  return null;
}

function autoEmitForMutation(url: string, method: string) {
  if (method === 'GET') return;
  if (
    url.startsWith('/api/seller') ||
    url.startsWith('/api/promos') ||
    url.startsWith('/api/admin') ||
    url.startsWith('/api/buyer/reviews') ||
    url.startsWith('/api/orders/checkout') ||
    url.includes('/cancel')
  ) {
    emitDataChanged('marketplace');
  }
}

const DEFAULT_REQUEST_TIMEOUT_MS = 20000;
const UPLOAD_REQUEST_TIMEOUT_MS = 45000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('You appear to be offline. Please check your internet connection and try again.');
  }
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('The connection timed out. Please check your network and try again.');
    }
    throw new Error('Network error. Please check your internet connection and try again.');
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export async function apiRequest<T = any>(
  url: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    headers?: Record<string, string>;
    timeoutMs?: number;
  } = {}
): Promise<T> {
  const method = options.method || 'GET';
  const timeoutMs = options.timeoutMs || DEFAULT_REQUEST_TIMEOUT_MS;

  const execute = async () => {
    const headers: Record<string, string> = { ...(options.headers || {}) };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (method !== 'GET' && currentCsrfToken) {
      headers['X-CSRF-Token'] = currentCsrfToken;
    }

    return fetchWithTimeout(
      url,
      {
        method,
        headers,
        credentials: 'include',
        cache: 'no-store',
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      },
      timeoutMs
    );
  };

  let res = await execute();
  let data = await res.json().catch(() => ({}));

  if (
    res.status === 403 &&
    method !== 'GET' &&
    typeof data?.error === 'string' &&
    data.error.toLowerCase().includes('security token')
  ) {
    const refreshed = await refreshCsrfTokenOnce();
    if (refreshed) {
      res = await execute();
      data = await res.json().catch(() => ({}));
    }
  }

  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`) as Error & {
      status?: number;
      data?: any;
    };
    err.status = res.status;
    err.data = data;
    throw err;
  }

  autoEmitForMutation(url, method);
  return data as T;
}

export async function apiUpload<T = any>(url: string, formData: FormData): Promise<T> {
  const execute = async () => {
    const headers: Record<string, string> = {};
    if (currentCsrfToken) {
      headers['X-CSRF-Token'] = currentCsrfToken;
    }
    return fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers,
        credentials: 'include',
        cache: 'no-store',
        body: formData,
      },
      UPLOAD_REQUEST_TIMEOUT_MS
    );
  };

  let res = await execute();
  let data = await res.json().catch(() => ({}));

  if (
    res.status === 403 &&
    typeof data?.error === 'string' &&
    data.error.toLowerCase().includes('security token')
  ) {
    const refreshed = await refreshCsrfTokenOnce();
    if (refreshed) {
      res = await execute();
      data = await res.json().catch(() => ({}));
    }
  }

  if (!res.ok) {
    throw new Error(data.error || `Upload failed (${res.status})`);
  }

  autoEmitForMutation(url, 'POST');
  return data as T;
}
