// Own spatial navigation for the D-pad (BUG-1/2/3/7).
// Why: stremio-web's spatial-navigation-polyfill compares getBoundingClientRect() values with window sizes.
// Under CSS `zoom` on <html> (the 125% TV scale), Chromium 79..127 returns rects in the zoomed element's own
// coordinate space (screen / zoom) while the viewport stays in screen pixels, so the polyfill picks wrong targets.
// Here every rect is converted to screen pixels first, so all geometry lives in one space.
import { activeEl, focusables } from './dom';

/** Effective zoom of <html>: screen px per rect unit. 1 on engines that already standardized zoom. */
export function zoomFactor(): number {
  const r = document.documentElement.getBoundingClientRect();
  if (!r.width) return 1;
  const z = window.innerWidth / r.width;
  return z > 0.2 && z < 8 ? Math.round(z * 1000) / 1000 : 1;
}

interface Box { left: number; top: number; right: number; bottom: number; cx: number; cy: number }

function boxOf(el: Element, z: number): Box {
  const r = el.getBoundingClientRect();
  const left = r.left * z, top = r.top * z, right = r.right * z, bottom = r.bottom * z;
  return { left, top, right, bottom, cx: (left + right) / 2, cy: (top + bottom) / 2 };
}

/** Focusable, really visible (not opacity 0), not a file input (those are Stremio's invisible hit areas). */
export function isNavigable(el: HTMLElement): boolean {
  if (el instanceof HTMLInputElement && el.type === 'file') return false;
  if (el.closest('[inert]')) return false;
  const cs = getComputedStyle(el);
  if (cs.opacity === '0' || cs.pointerEvents === 'none' && el.tagName === 'INPUT') return false;
  const r = el.getBoundingClientRect();
  return r.width > 1 && r.height > 1;
}

function overlap(a0: number, a1: number, b0: number, b1: number): number {
  return Math.min(a1, b1) - Math.max(a0, b0);
}

/** Pick the best focusable in `key`'s direction from `cur`, among candidates. */
export function pickTarget(cur: HTMLElement, cands: HTMLElement[], key: string): HTMLElement | null {
  const z = zoomFactor();
  const c = boxOf(cur, z);
  let best: HTMLElement | null = null, bestScore = Infinity;
  for (const el of cands) {
    // a card's own action buttons (tabindex -1 children) stay reachable from the card
    if (el === cur || el.contains(cur) || (cur.contains(el) && el.getAttribute('tabindex') !== '-1')) continue;
    const b = boxOf(el, z);
    let main: number, gap: number, crossGap: number, crossCenter: number;
    if (key === 'ArrowDown') {
      if (b.cy <= c.cy + 1 || b.bottom <= c.bottom + 1) continue;
      main = b.cy - c.cy; gap = Math.max(0, b.top - c.bottom);
      crossGap = Math.max(0, -overlap(c.left, c.right, b.left, b.right)); crossCenter = Math.abs(b.cx - c.cx);
    } else if (key === 'ArrowUp') {
      if (b.cy >= c.cy - 1 || b.top >= c.top - 1) continue;
      main = c.cy - b.cy; gap = Math.max(0, c.top - b.bottom);
      crossGap = Math.max(0, -overlap(c.left, c.right, b.left, b.right)); crossCenter = Math.abs(b.cx - c.cx);
    } else if (key === 'ArrowRight') {
      if (b.cx <= c.cx + 1 || b.right <= c.right + 1) continue;
      main = b.cx - c.cx; gap = Math.max(0, b.left - c.right);
      crossGap = Math.max(0, -overlap(c.top, c.bottom, b.top, b.bottom)); crossCenter = Math.abs(b.cy - c.cy);
    } else if (key === 'ArrowLeft') {
      if (b.cx >= c.cx - 1 || b.left >= c.left - 1) continue;
      main = c.cx - b.cx; gap = Math.max(0, c.left - b.right);
      crossGap = Math.max(0, -overlap(c.top, c.bottom, b.top, b.bottom)); crossCenter = Math.abs(b.cy - c.cy);
    } else return null;
    // Candidates that overlap the origin on the perpendicular axis win over the others (WICG spatnav cone).
    const score = (crossGap > 0 ? 1e6 : 0) + gap + main * 0.25 + crossGap * 4 + crossCenter * 0.15;
    if (score < bestScore) { bestScore = score; best = el; }
  }
  return best;
}

function isScroller(el: Element): boolean {
  const he = el as HTMLElement;
  if (he.scrollHeight <= he.clientHeight + 1 && he.scrollWidth <= he.clientWidth + 1) return false;
  const cs = getComputedStyle(he);
  const ok = (v: string) => v === 'auto' || v === 'scroll' || v === 'overlay';
  return ok(cs.overflowX) || ok(cs.overflowY);
}

/** Candidates: focusables under `root`, navigable. */
export function candidates(root: ParentNode): HTMLElement[] {
  return focusables(root).filter(isNavigable);
}

/**
 * Move focus one step. Returns true when a target was focused. When nothing is focused, focuses the first
 * navigable element.
 */
export function moveFocus(root: ParentNode, key: string): boolean {
  let list = candidates(root);
  // A nav bar is a column (or row) of its own: Up/Down (Left/Right) at its end must not jump into the content.
  const bar = (activeEl() as HTMLElement | null)?.closest?.('[class*="vertical-nav-bar"],[class*="horizontal-nav-bar"]');
  if (bar && (key === 'ArrowUp' || key === 'ArrowDown') && bar.matches('[class*="vertical-nav-bar"]')) {
    list = list.filter((el) => bar.contains(el));
  }
  if (list.length === 0) return false;
  const cur = activeEl() as HTMLElement | null;
  if (!cur || cur === document.body || !(root === document || (root as Node).contains(cur)) || !isNavigable(cur)) {
    list[0].focus();
    return true;
  }
  // Prefer targets inside the nearest scroll containers (scrolled content versus fixed bars), then everything.
  let target: HTMLElement | null = null;
  for (let p = cur.parentElement; p && p !== document.body && !target; p = p.parentElement) {
    if (!isScroller(p)) continue;
    target = pickTarget(cur, list.filter((el) => p!.contains(el)), key);
  }
  if (!target) target = pickTarget(cur, list, key);
  if (!target) return false;
  target.focus();
  return true;
}
