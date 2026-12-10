// Trailer button (beta.12, QR in beta.13). Stremio plays trailers with YouTube's iframe API, a remote script the app's
// CSP blocks on purpose (it would run with the app's session), and YouTube does not play embedded from a file: page.
// The Trailer button shows the external-link notice with a QR to watch the trailer on a phone. Only a validated
// 11-char video id is used to build the YouTube URL.
import { showExternalNotice } from './external';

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
  // beta.13: the QR notice. Opening LG's YouTube app worked, but Back there goes to YouTube's home, not back here, and an
  // embedded YouTube player stays black from a file: page on the TV too (tested on webOS 6).
  void showExternalNotice('https://www.youtube.com/watch?v=' + id, 'link');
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
