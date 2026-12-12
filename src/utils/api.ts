/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  decryptResponsePayload,
  encryptRequestPayload,
  isWebCryptoAvailable,
  resetTransportCipher
} from './cryptoTransport';

let memoryAuthToken: string | null = null;

export function getApiBaseUrl(): string {
  try {
    const raw = ((import.meta as any)?.env?.VITE_API_BASE_URL as string | undefined) || '';
    return raw.trim().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function getAppMountBasePath(): string {
  try {
    const moduleUrl = import.meta.url;
    if (moduleUrl) {
      const origin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : 'http://localhost';
      const parsed = new URL(moduleUrl, origin);
      const assetsIdx = parsed.pathname.indexOf('/assets/');
      if (assetsIdx > 0) {
        return parsed.pathname.slice(0, assetsIdx).replace(/\/+$/, '');
      }
    }
  } catch {
    // Ignore URL parse error
  }
  return '';
}

export function resolveApiUrl(pathOrUrl: string): string {
  const base = getApiBaseUrl();
  if (base && pathOrUrl.startsWith('/')) {
    return `${base}${pathOrUrl}`;
  }
  if (!base && pathOrUrl.startsWith('/')) {
    const mountBase = getAppMountBasePath();
    if (mountBase && pathOrUrl !== mountBase && !pathOrUrl.startsWith(`${mountBase}/`)) {
      return `${mountBase}${pathOrUrl}`;
    }
  }
  return pathOrUrl;
}

export function setMemoryAuthToken(token: string | null) {
  memoryAuthToken = token;
}

export function getMemoryAuthToken(): string | null {
  return memoryAuthToken;
}

const ENCRYPTED_PATHS = [
  '/api/auth/login',
  '/api/student/start-exam',
  '/api/student/update-progress',
  '/api/student/submit-exam',
  '/api/student/log-cheat',
  '/api/student/trigger-cheat',
  '/api/admin/database/reset'
];

const IDEMPOTENT_POST_PATHS = [
  '/api/auth/login',
  '/api/student/start-exam',
  '/api/student/update-progress',
  '/api/student/submit-exam',
  '/api/student/essay-image'
];

function getPathname(input: RequestInfo | URL): string {
  try {
    if (typeof input === 'string') {
      return input.startsWith('http') ? new URL(input).pathname : input.split('?')[0];
    }
    if (input instanceof URL) return input.pathname;
    if (typeof Request !== 'undefined' && input instanceof Request) {
      return new URL(input.url, window.location.origin).pathname;
    }
  } catch {
    // Fallback
  }
  return String(input).split('?')[0];
}

function shouldEncryptPath(pathname: string): boolean {
  return ENCRYPTED_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

function canRetryRequest(method: string, pathname: string): boolean {
  const m = method.toUpperCase();
  if (m === 'GET' || m === 'HEAD') return true;
  if (m === 'POST') {
    return IDEMPOTENT_POST_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  }
  return false;
}

export interface ApiFetchOptions extends RequestInit {
  timeoutMs?: number;
  retries?: number;
  skipEncryption?: boolean;
}

export async function apiFetch(input: RequestInfo | URL, init: ApiFetchOptions = {}): Promise<Response> {
  const { timeoutMs = 25000, retries, skipEncryption = false, ...fetchInit } = init;
  const method = (fetchInit.method || 'GET').toUpperCase();
  const pathname = getPathname(input);
  const maxRetries = retries !== undefined ? retries : canRetryRequest(method, pathname) ? 3 : 0;

  let lastError: any = null;
  let rehandshakeCount = 0;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const headers = new Headers(fetchInit.headers || {});
    headers.set('X-Requested-With', 'XMLHttpRequest');
    if (memoryAuthToken && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${memoryAuthToken}`);
    }

    let finalBody = fetchInit.body;
    let encryptedThisRequest = false;

    if (
      !skipEncryption &&
      isWebCryptoAvailable() &&
      shouldEncryptPath(pathname) &&
      typeof fetchInit.body === 'string' &&
      fetchInit.body.length > 0 &&
      (headers.get('Content-Type') || '').includes('application/json')
    ) {
      const encResult = await encryptRequestPayload(method, pathname, fetchInit.body);
      if (encResult) {
        finalBody = encResult.body;
        headers.set('X-CBT-Encrypt', '1');
        headers.set('X-CBT-Kid', encResult.kid);
        encryptedThisRequest = true;
      }
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const userSignal = fetchInit.signal;
    let didTimeout = false;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    if (controller && timeoutMs > 0) {
      timeoutId = setTimeout(() => {
        didTimeout = true;
        controller.abort();
      }, timeoutMs);
    }

    const onExternalAbort = () => controller?.abort();
    if (userSignal && controller) {
      if (userSignal.aborted) controller.abort();
      else userSignal.addEventListener('abort', onExternalAbort, { once: true });
    }

    const targetUrl = typeof input === 'string' ? resolveApiUrl(input) : input;
    const isCrossOriginBase = Boolean(getApiBaseUrl());

    try {
      const response = await fetch(targetUrl, {
        ...fetchInit,
        headers,
        body: finalBody,
        credentials: isCrossOriginBase ? 'include' : 'same-origin',
        signal: controller ? controller.signal : fetchInit.signal
      });

      if (timeoutId) clearTimeout(timeoutId);
      if (userSignal) userSignal.removeEventListener('abort', onExternalAbort);

      // Handle expired ephemeral crypto key seamlessly
      if (response.status === 428 && encryptedThisRequest && rehandshakeCount < 2) {
        rehandshakeCount++;
        resetTransportCipher();
        attempt--;
        continue;
      }

      // Transient gateway/rate errors -> retry cleanly
      const isTransientStatus =
        response.status === 408 ||
        response.status === 429 ||
        response.status === 502 ||
        response.status === 503 ||
        response.status === 504;

      if (isTransientStatus && attempt < maxRetries) {
        const delayMs = Math.min(3500, 300 * Math.pow(2, attempt) + Math.floor(Math.random() * 250));
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }

      // Transparently decrypt encrypted JSON responses
      const contentType = response.headers.get('Content-Type') || '';
      if (encryptedThisRequest && contentType.includes('application/json')) {
        const rawText = await response.text();
        let finalText = rawText;
        try {
          const parsed = rawText ? JSON.parse(rawText) : null;
          if (parsed && parsed.encrypted === true) {
            const decrypted = await decryptResponsePayload(pathname, parsed);
            finalText = JSON.stringify(decrypted);
          }
        } catch {
          // Leave rawText as-is if not JSON or decryption threw
        }
        return new Response(finalText, {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers
        });
      }

      return response;
    } catch (err: any) {
      if (timeoutId) clearTimeout(timeoutId);
      if (userSignal) userSignal.removeEventListener('abort', onExternalAbort);
      lastError = didTimeout ? new Error('Waktu koneksi server habis (timeout).') : err;

      if (userSignal?.aborted && !didTimeout) {
        throw err;
      }
      if (attempt < maxRetries) {
        const delayMs = Math.min(3500, 300 * Math.pow(2, attempt) + Math.floor(Math.random() * 250));
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
    }
  }

  throw lastError || new Error('Gagal terhubung ke server.');
}

/**
 * Lightweight client-side HTML sanitizer for question text.
 * Strips script/iframe/object/embed tags and inline event handlers.
 */
export function sanitizeQuestionHtml(html: string): string {
  if (!html) return '';
  return html
    .replace(/<\s*(script|iframe|object|embed|style|link|meta|svg|math|form|base|template)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|iframe|object|embed|style|link|meta|svg|math|form|base|template)[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(['"])\s*(javascript:|data:text\/html)[^'"]*\2/gi, '$1="#"');
}
