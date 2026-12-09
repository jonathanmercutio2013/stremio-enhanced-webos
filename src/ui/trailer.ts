// Trailer button (beta.12). Stremio plays trailers with YouTube's iframe API, a remote script the app's CSP blocks on
// purpose (it would run with the app's session), and YouTube no longer embeds from a local file page. On the TV the
// Trailer button opens the video in LG's own YouTube app instead; Back returns here. Off webOS, or when the YouTube
// app is missing, the external-link notice (QR) is shown. Only a validated 11-char video id leaves the app.
import { showExternalNotice } from './external';

const YT_APP = 'youtube.leanback.v4';
const ID_RE = /^[A-Za-z0-9_-]{11}$/;

/** ytId from a #/player/<stream> hash. Small trailer streams are zlib "stored" blocks, so the JSON is plain inside. */
export function ytIdFromPlayerHash(hash: string): string | null {
  const m = /^#\/player\/([^/?]+)/.exec(hash || '');
  if (!m) return null;
  try {
    const b64 = decodeURIComponent(m[1]).replace(/-/g, '+').replace(/_/g, '/');
    const raw = atob(b64);
    const id = /"ytId"\s*:\s*"([^"]+)"/.exec(raw);
    return id && ID_RE.test(id[1]) ? id[1] : null;
  } catch { return null; }
}

function openTrailer(id: string): void {
  const url = 'https://www.youtube.com/watch?v=' + id;
  const svc = (window as any).webOS && (window as any).webOS.service;
  const isTv = !!((window as any).webOSSystem || (window as any).PalmSystem);
  if (!isTv || !svc || typeof svc.request !== 'function') { void showExternalNotice(url, 'link'); return; }
  svc.request('luna://com.webos.applicationManager', {
    method: 'launch',
    parameters: { id: YT_APP, params: { contentTarget: 'https://www.youtube.com/tv?v=' + id } },
    onSuccess: () => { /* YouTube is in front now */ },
    onFailure: () => { void showExternalNotice(url, 'link'); },
  });
}

/** The trailer anchor: a #/player/ link among the detail page's action buttons. */
function trailerAnchor(e: Event): HTMLAnchorElement | null {
  const path = (e.composedPath ? e.composedPath() : []) as Element[];
  for (const el of path) {
    if (el instanceof HTMLAnchorElement && /^#\/player\//.test(el.getAttribute('href') || '') && el.closest('[class*="actions-"]')) return el;
  }
  return null;
}

export function installTrailer(): void {
  window.addEventListener('click', (e) => {
    const a = trailerAnchor(e);
    if (!a) return;
    const id = ytIdFromPlayerHash(a.getAttribute('href') || '');
    if (!id) return;
    e.preventDefault(); e.stopImmediatePropagation();
    openTrailer(id);
  }, true);
  // Fallback: something else routed to a YouTube trailer (e.g. a trailer row). Leave the player route, then open it.
  window.addEventListener('hashchange', () => {
    const id = ytIdFromPlayerHash(location.hash);
    if (!id) return;
    history.back();
    openTrailer(id);
  });
}
