// beta.35: an optional server of your own (a small Cloudflare Worker, see docs/CLOUD.md). Off until its address and key are
// entered in Settings, Enhanced, Player. It keeps the AI subtitle translations (so no TV of yours translates the same subtitle
// twice) and answers "same saga / more like this" for a title. Only the key, the title's IMDb id and the translated subtitle
// are sent to it. Every call is time-limited and never throws: without the server the app works as before.
import { core } from './dom';

export const CLOUD_URL_KEY = 'enhancedtv.cloudUrl';
export const CLOUD_TOKEN_KEY = 'enhancedtv.cloudKey';

export function cloudBase(): string {
  const u = String(core().prefs.get(CLOUD_URL_KEY) || '').trim().replace(/\/+$/, '');
  return /^https:\/\/[A-Za-z0-9.-]+(:\d+)?(\/[A-Za-z0-9._~\/-]*)?$/.test(u) ? u : '';
}
function cloudToken(): string { return String(core().prefs.get(CLOUD_TOKEN_KEY) || '').trim(); }
export function cloudOn(): boolean { return !!cloudBase() && !!cloudToken(); }

async function call(path: string, init: RequestInit = {}, ms = 8000): Promise<Response | null> {
  if (!cloudOn()) return null;
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const t = setTimeout(() => { if (ctl) ctl.abort(); }, ms);
  try {
    const headers: Record<string, string> = { 'x-etv-key': cloudToken() };
    if (init.body) headers['content-type'] = 'application/json';
    return await fetch(cloudBase() + path, { ...init, headers, credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl ? ctl.signal : undefined } as RequestInit);
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** A translation saved by any of your TVs, or null. */
export async function cloudSubGet(k: string): Promise<string | null> {
  const r = await call('/subs?k=' + encodeURIComponent(k));
  if (!r || !r.ok) return null;
  try { const s = await r.text(); return s.indexOf('-->') >= 0 ? s : null; } catch { return null; }
}

/** Save a translation for your other TVs. Best effort. */
export async function cloudSubPut(k: string, title: string, srt: string): Promise<boolean> {
  const r = await call('/subs?k=' + encodeURIComponent(k), { method: 'PUT', body: JSON.stringify({ title: title.slice(0, 200), lang: 'spa', srt }) }, 20000);
  return !!r && r.status === 204;
}

/** Quick check for the Settings row: 'ok', 'bad-key', or 'unreachable'. */
export async function cloudCheck(): Promise<'ok' | 'bad-key' | 'unreachable'> {
  const r = await call('/subs/list?title=etv-check', {}, 8000);
  if (!r) return 'unreachable';
  if (r.status === 401) return 'bad-key';
  return r.ok ? 'ok' : 'unreachable';
}

export interface RelatedItem { imdb: string; type: 'movie' | 'series'; name: string; year: string; poster: string; current?: boolean }
export interface Related { saga: { name: string; items: RelatedItem[] } | null; similar: RelatedItem[] }

export async function cloudRelated(type: string, imdb: string): Promise<Related | null> {
  const r = await call('/related/' + type + '/' + imdb, {}, 12000);
  if (!r || !r.ok) return null;
  try { return await r.json() as Related; } catch { return null; }
}
