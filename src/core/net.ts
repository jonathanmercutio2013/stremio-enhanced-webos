// net.fetchText (SPEC 1.4, 4.4): direct fetch() first, https only, size/time limited. On a network/CORS TypeError it
// falls back to the webOS JS service (server-side fetch). No URL is ever logged (query strings can carry tokens).
import { EnhancedError } from './types';
import type { ErrorCode, Net } from './types';
import { createLogger } from './log';
import { lunaRequest, hasLunaBridge } from './platform';
import { sha256Hex, utf8 } from './sha256';

const log = createLogger('net');

export const SERVICE_URI = 'luna://io.github.jonathanmercutio2013.stremioenhancedtv.service';
export const DEFAULT_TIMEOUT_MS = 15000;
export const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;

type FetchResult = { status: number; finalUrl: string; text: string; sha256: string; via: 'direct' | 'service' };

function assertHttps(url: string): URL {
  let u: URL;
  try { u = new URL(url); } catch { throw new EnhancedError('NOT_HTTPS', 'Invalid URL'); }
  if (u.protocol !== 'https:') throw new EnhancedError('NOT_HTTPS', 'Only https: URLs are allowed');
  return u;
}

async function readLimited(res: Response, maxBytes: number, signal: AbortSignal): Promise<Uint8Array> {
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    try { await res.body?.cancel(); } catch { /* ignore */ }
    throw new EnhancedError('TOO_LARGE', 'Response is larger than ' + maxBytes + ' bytes');
  }
  if (!res.body || !res.body.getReader) {
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length > maxBytes) throw new EnhancedError('TOO_LARGE', 'Response is larger than ' + maxBytes + ' bytes');
    return buf;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    if (signal.aborted) throw new DOMException('aborted', 'AbortError');
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      try { await reader.cancel(); } catch { /* ignore */ }
      throw new EnhancedError('TOO_LARGE', 'Response is larger than ' + maxBytes + ' bytes');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.length; }
  return out;
}

async function direct(url: string, timeoutMs: number, maxBytes: number): Promise<FetchResult> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { redirect: 'follow', credentials: 'omit', signal: ctrl.signal, cache: 'no-store' });
    if (!res.ok) {
      try { await res.body?.cancel(); } catch { /* ignore */ }
      throw new EnhancedError('HTTP', 'HTTP ' + res.status);
    }
    if (res.url && !res.url.startsWith('https:')) {
      try { await res.body?.cancel(); } catch { /* ignore */ }
      throw new EnhancedError('NOT_HTTPS', 'Redirected to a non-https URL');
    }
    const bytes = await readLimited(res, maxBytes, ctrl.signal);
    // SEC-5: strict UTF-8, BOM kept, so that sha256(utf8(text)) is the hash of the exact response bytes
    let text: string;
    try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); } catch {
      throw new EnhancedError('INVALID_METADATA', 'The response is not valid UTF-8 text');
    }
    return {
      status: res.status,
      finalUrl: res.url || url,
      text,
      sha256: await sha256Hex(bytes),
      via: 'direct',
    };
  } finally {
    clearTimeout(timer);
  }
}

function mapServiceCode(code: unknown): ErrorCode {
  switch (code) {
    case 'NOT_HTTPS': return 'NOT_HTTPS';
    case 'TOO_LARGE': return 'TOO_LARGE';
    case 'HTTP': return 'HTTP';
    default: return 'NETWORK';
  }
}

function viaService(url: string, timeoutMs: number, maxBytes: number): Promise<FetchResult> {
  return new Promise((resolve, reject) => {
    if (!hasLunaBridge()) {
      reject(new EnhancedError('CORS_BLOCKED', 'The request was blocked (CORS or network) and no webOS service is available on this device'));
      return;
    }
    let done = false;
    const finish = (fn: () => void) => { if (!done) { done = true; clearTimeout(timer); fn(); } };
    const req = lunaRequest(SERVICE_URI, {
      method: 'fetchText',
      parameters: { url },
      onSuccess: (r: any) => finish(() => {
        if (!r || r.returnValue === false) {
          reject(new EnhancedError(mapServiceCode(r && r.errorCode), (r && r.errorText) || 'Service error'));
          return;
        }
        const status = Number(r.status);
        if (!(status >= 200 && status < 300)) { reject(new EnhancedError('HTTP', 'HTTP ' + status)); return; }
        const text = typeof r.text === 'string' ? r.text : '';
        if (utf8(text).length > maxBytes) { reject(new EnhancedError('TOO_LARGE', 'Response is larger than ' + maxBytes + ' bytes')); return; }
        resolve({ status, finalUrl: String(r.finalUrl || url), text, sha256: String(r.sha256 || ''), via: 'service' });
      }),
      onFailure: (e: any) => finish(() => {
        // errorCode '-1' and friends: the luna call itself failed (service missing or crashed)
        const code = e && typeof e.errorCode === 'string' && /^[A-Z_]+$/.test(e.errorCode) ? mapServiceCode(e.errorCode) : 'SERVICE_UNAVAILABLE';
        reject(new EnhancedError(code, (e && e.errorText) || 'The webOS service is unavailable'));
      }),
    });
    const timer = setTimeout(() => finish(() => {
      req.cancel();
      reject(new EnhancedError('SERVICE_UNAVAILABLE', 'The webOS service did not answer in time'));
    }), timeoutMs + 5000);
  });
}

export function createNet(): Net {
  return {
    async fetchText(url, o) {
      const timeoutMs = (o && o.timeoutMs) || DEFAULT_TIMEOUT_MS;
      const maxBytes = (o && o.maxBytes) || DEFAULT_MAX_BYTES;
      assertHttps(url);
      try {
        return await direct(url, timeoutMs, maxBytes);
      } catch (e) {
        if (e instanceof EnhancedError) throw e;
        const err = e as { name?: string };
        if (err && err.name === 'AbortError') throw new EnhancedError('NETWORK', 'Request timed out');
        if (!(e instanceof TypeError)) throw new EnhancedError('NETWORK', (e as Error).message || 'Network error');
        log.warn('direct fetch failed (network or CORS), trying the webOS service');
        return viaService(url, timeoutMs, maxBytes);
      }
    },
  };
}
