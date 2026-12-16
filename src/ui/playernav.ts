// Player D-pad model (SPEC 9.1). The UI's own focus engine (spatnav.ts) drives the player; nothing relies on
// Stremio's spatial-navigation polyfill. Four states:
//   S0 controls hidden, no menu    S1 controls visible, focus not on a player stop
//   S2 focus on a player stop      S3 a player menu or popup is open (focus stays inside it)
// Stops are found by selector; React-owned attributes are never rewritten (only a missing tabindex is added).
import { flag } from '../perf';
import { activeEl } from './dom';
import { pickTarget } from './spatnav';
import { synthEscape, synthKey } from './synth';

export type PlayerState = 'S0' | 'S1' | 'S2' | 'S3';

const CONTAINER = '[class*="player-container"]';

const MENU_ROOTS = [
  '[class*="player-container"] [class*="menu-layer"]',
  '[class*="player-container"] [class*="side-drawer-layer"]',
  '[class*="live-sync-overlay"]',
  '.modals-container > [class*="bottom-sheet"][class*="open-"]',
  '[class*="portal-layer"]',
].join(',');

const MENU_STOP = [
  'a[href]', 'button', 'input:not([type="hidden"]):not([type="file"])', 'select', 'textarea', '[tabindex]',
  '[role="button"]', '[role="option"]', '[class*="button-container"]', '[class*="close-button"]', '[class*="option-container"]',
].join(',');

const closing = new WeakSet<Element>();
let lastMenus: HTMLElement[] = [];
let openers: Array<HTMLElement | null> = [];

const container = (): HTMLElement | null => document.querySelector<HTMLElement>(CONTAINER);
export const inPlayerRoute = (): boolean => location.hash.startsWith('#/player');
export function controlsHidden(): boolean {
  return !!document.querySelector('[class*="player-container"][class*="overlayHidden"]');
}
const dpadMode = (): boolean => document.documentElement.classList.contains('etv-dpad');

function rectOk(el: Element): boolean {
  const r = el.getBoundingClientRect();
  if (r.width <= 1 || r.height <= 1) return false;
  const cs = getComputedStyle(el);
  return cs.visibility !== 'hidden' && cs.display !== 'none';
}

function isStopOk(el: HTMLElement): boolean {
  if (el.hasAttribute('disabled') || el.classList.contains('disabled') || el.hasAttribute('data-gamepad-skip') || el.hasAttribute('data-etv-skip')) return false;
  if (el.closest('[inert]') || (el instanceof HTMLInputElement && el.type === 'file')) return false;
  if (/(^|\s)backdrop/.test(el.className && typeof el.className === 'string' ? el.className.replace(/-\w+/g, '') : '')) return false;
  return rectOk(el);
}

function hasClassToken(el: Element, re: RegExp): boolean {
  return Array.from(el.classList).some((c) => re.test(c));
}
const isSelectedEl = (el: Element): boolean => hasClassToken(el, /^(selected|active)(-|$)/);

/** Open menu / popup containers in document order (the last one is the topmost), minus the ones we just closed. */
export function openMenus(): HTMLElement[] {
  const list = Array.from(document.querySelectorAll<HTMLElement>(MENU_ROOTS)).filter((el) => !closing.has(el) && rectOk(el));
  // a root nested in another root is not a root of its own
  const roots = list.filter((el) => !list.some((o) => o !== el && o.contains(el)));
  roots.sort((a, b) => (a === b ? 0 : a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  return roots;
}

function menuStopsOf(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(MENU_STOP)).filter(isStopOk).filter((el) => !el.contains(root));
}

/** Stops of the player bars and popups (not of menus). */
function barStops(): HTMLElement[] {
  const out: HTMLElement[] = [];
  const hidden = controlsHidden();
  if (!hidden) {
    out.push(...Array.from(document.querySelectorAll<HTMLElement>('[class*="nav-bar-layer"] [class*="player-button"]')));
    out.push(...Array.from(document.querySelectorAll<HTMLElement>('[class*="side-drawer-button-layer"]:not([class*="hidden"])')));
    out.push(...Array.from(document.querySelectorAll<HTMLElement>('[class*="control-bar-container"] [class*="seek-bar-container"] [class*="slider-container"]')));
    out.push(...Array.from(document.querySelectorAll<HTMLElement>('[class*="control-bar-container"] [class*="button-container"]')));
  }
  out.push(...Array.from(document.querySelectorAll<HTMLElement>('[class*="intro-outro-layer"] [class*="button-container"], [class*="intro-outro-layer"] [class*="intro-outro-button"]')));
  // the seek bar is ONE stop: its time label (a duration/remaining toggle) is not reachable by the D-pad
  return Array.from(new Set(out)).filter((el) => isStopOk(el) && (!el.closest('[class*="seek-bar-container"]') || isSeekBar(el) || !!el.closest('[class*="go-live"]') || el.matches('[class*="go-live"]')));
}

const isSeekBar = (el: Element | null): boolean => !!el && hasClassToken(el, /^slider-container/) && !!el.closest('[class*="seek-bar-container"]');

function focusStop(el: HTMLElement): void {
  if (!el.hasAttribute('tabindex') && !/^(A|BUTTON|INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll: true });
  try { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch { /* ignore */ }
}

/** Resets Stremio's immersion timer so the controls stay visible. */
function nudge(): void {
  const c = container();
  if (c) c.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
}

function playPauseStop(): HTMLElement | null {
  return barStops().find((el) => !!el.closest('[class*="control-bar-buttons-container"]') && !isSeekButton(el)) || null;
}
const seekBarStop = (): HTMLElement | null => barStops().find(isSeekBar) || null;
const isSeekButton = (el: Element | null): boolean => !!el && el.classList.contains('etv-seek-button');

// ---- beta.31: seeking (stremio-web's P21 patch listens to 'etv-seek' and draws the time preview over the bar).
// Presses add up and the video jumps once, shortly after the last one; OK jumps at once, Back gives up.
export const seekPending = (): boolean => !!document.querySelector('.etv-seek-preview[data-pending="true"]');
const sendSeek = (detail: { action: 'step' | 'commit' | 'cancel'; direction?: 1 | -1; held?: boolean }): void => {
  window.dispatchEvent(new CustomEvent('etv-seek', { detail }));
};
let seekKey = 0;
let seekKeyAt = 0;
window.addEventListener('keyup', () => { seekKey = 0; }, true);
export function seekByKey(e: KeyboardEvent, direction: 1 | -1): void {
  // a held key: the engine says so, or it comes again at once with no release in between
  const now = Date.now();
  const held = e.repeat || (seekKey === e.keyCode && now - seekKeyAt < 350);
  seekKey = e.keyCode; seekKeyAt = now;
  sendSeek({ action: 'step', direction, held });
  nudge();
  // the bar takes the focus, unless the user is on another control
  if (playerState() !== 'S2') setTimeout(() => { if (playerState() === 'S1') { const s = seekBarStop(); if (s) focusStop(s); } }, 60);
}

function validStop(el: HTMLElement | null): el is HTMLElement {
  return !!el && document.contains(el) && rectOk(el);
}

export function playerState(): PlayerState {
  if (!inPlayerRoute()) return 'S0';
  if (openMenus().length) return 'S3';
  const a = activeEl() as HTMLElement | null;
  if (a && a !== document.body && barStops().includes(a)) return 'S2';
  return controlsHidden() ? 'S0' : 'S1';
}

function pickInitial(root: HTMLElement): HTMLElement | null {
  const stops = menuStopsOf(root);
  if (!stops.length) return null;
  const play = stops.find((el) => hasClassToken(el, /^play-button/));
  if (play) return play;
  const sel = stops.find((el) => isSelectedEl(el) || !!el.querySelector('.selected'));
  if (sel) return sel;
  return stops.find((el) => !hasClassToken(el, /^close-button/)) || stops[0];
}

function focusIntoMenu(root: HTMLElement): void {
  const t = pickInitial(root);
  if (t) focusStop(t);
}

function activate(el: HTMLElement): void {
  const stepper = !!el.closest('[class*="stepper"], [class*="delay-control"]') && hasClassToken(el, /^(button|delay-button)/);
  if (stepper) {
    // Stremio's steppers step on mousedown + mouseup (hold to repeat), not on click.
    const opts = { bubbles: true, cancelable: true, button: 0, buttons: 1 } as MouseEventInit;
    el.dispatchEvent(new MouseEvent('mousedown', opts));
    el.dispatchEvent(new MouseEvent('mouseup', { ...opts, buttons: 0 }));
    // Button's mousedown blurs the active element
    setTimeout(() => { if (document.contains(el) && (activeEl() === document.body || !activeEl())) el.focus({ preventScroll: true }); }, 0);
    return;
  }
  el.click();
}

/** Left/right stay on the focused stop's row (a wide slider above the buttons must not capture them). */
function sameRow(cur: HTMLElement, stops: HTMLElement[]): HTMLElement[] {
  const c = cur.getBoundingClientRect();
  return stops.filter((el) => {
    if (el === cur) return false;
    const r = el.getBoundingClientRect();
    const ov = Math.min(c.bottom, r.bottom) - Math.max(c.top, r.top);
    return ov >= 0.5 * Math.min(c.height, r.height);
  });
}

/** Up/Down on the player bars go to the next ROW (top bar, seek bar, buttons), nearest stop in x, so a short row never gets skipped. */
function moveRow(cur: HTMLElement, stops: HTMLElement[], dir: 1 | -1): void {
  if (dir === 1 && isSeekBar(cur)) { const pp = playPauseStop(); if (pp) { focusStop(pp); return; } }
  const info = stops.map((el) => { const r = el.getBoundingClientRect(); return { el, top: r.top, bottom: r.bottom, cx: (r.left + r.right) / 2, cy: (r.top + r.bottom) / 2 }; }).sort((a, b) => a.cy - b.cy);
  const rowsList: Array<typeof info> = [];
  for (const it of info) {
    const row = rowsList.find((r) => Math.min(r[0].bottom, it.bottom) - Math.max(r[0].top, it.top) >= 0.5 * Math.min(r[0].bottom - r[0].top, it.bottom - it.top));
    if (row) row.push(it); else rowsList.push([it]);
  }
  const idx = rowsList.findIndex((r) => r.some((x) => x.el === cur));
  const next = rowsList[idx + dir];
  if (idx < 0 || !next) return;
  const me = info.find((x) => x.el === cur);
  const cx = me ? me.cx : 0;
  next.sort((a, b) => Math.abs(a.cx - cx) - Math.abs(b.cx - cx));
  focusStop(next[0].el);
}

function moveIn(stops: HTMLElement[], key: string, rows: boolean): void {
  const cur = activeEl() as HTMLElement | null;
  if (!cur || !stops.includes(cur)) {
    const first = stops[0];
    if (first) focusStop(first);
    return;
  }
  if (rows && (key === 'ArrowUp' || key === 'ArrowDown')) { moveRow(cur, stops, key === 'ArrowDown' ? 1 : -1); return; }
  let cands = stops;
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const row = sameRow(cur, stops);
    if (rows || row.length) cands = row;
  }
  const t = pickTarget(cur, cands, key);
  if (t) focusStop(t);
}

/** Back in S3: close only the topmost menu or nested popup. Returns false when no menu is open. */
export function playerBack(): boolean {
  if (!inPlayerRoute()) return false;
  const menus = openMenus();
  if (!menus.length) {
    if (!seekPending()) return false;
    sendSeek({ action: 'cancel' });
    return true;
  }
  const top = menus[menus.length - 1];
  if (top.matches('[class*="portal-layer"]')) {
    synthEscape(); // Stremio's popup closes itself on Escape and swallows it, so the player stays
  } else if (top.matches('[class*="bottom-sheet"]')) {
    const back = top.querySelector<HTMLElement>('button[class*="backdrop"], [class*="backdrop"]');
    if (back) back.click(); else synthEscape();
  } else if (top.matches('[class*="next-video-popup-container"]') || top.querySelector('[class*="next-video-popup-container"]')) {
    const dismiss = top.querySelector<HTMLElement>('[class*="dismiss"]');
    if (dismiss) dismiss.click();
  } else {
    // Stremio's outside-click path (mousedown on the player container -> closeMenus) closes only the menus
    const c = container();
    if (c) c.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 2, buttons: 2 }));
  }
  closing.add(top);
  nudge();
  setTimeout(tick, 30);
  return true;
}

/** Green / Yellow in S3: close the menu when it is the one asked for. Returns true when handled. */
export function toggleMenuKey(kind: 'subtitles' | 'audio'): boolean {
  const menus = openMenus();
  if (!menus.length) return false;
  const top = menus[menus.length - 1];
  const sel = kind === 'audio' ? '[class*="audio-menu"]' : '[class*="subtitles-menu"]';
  if (top.matches(sel) || top.querySelector(sel)) return playerBack();
  return false; // another menu is open: Stremio's shortcut closes it and opens this one
}

/**
 * Arrow keys and OK while on the player route. Returns true when the key was consumed.
 * Everything else (media keys, colour keys) stays in keys.ts.
 */
export function handlePlayerKey(e: KeyboardEvent): boolean {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return false;
  const kc = e.keyCode;
  const arrow = kc >= 37 && kc <= 40;
  if (!arrow && kc !== 13) return false;
  const st = playerState();
  const key = e.key;
  const active = activeEl() as HTMLElement | null;

  if (st === 'S3') {
    const menus = openMenus();
    const top = menus[menus.length - 1];
    const stops = menuStopsOf(top);
    if (arrow) { moveIn(stops, key, false); nudge(); return true; }
    if (!e.repeat && active && stops.includes(active)) activate(active);
    else if (!active || !stops.includes(active)) focusIntoMenu(top);
    nudge();
    return true;
  }
  if (kc === 13 && seekPending() && !(st === 'S2' && active && !isSeekBar(active))) {
    if (!e.repeat) sendSeek({ action: 'commit' });
    nudge();
    return true;
  }
  if (st === 'S2' && active) {
    if (arrow) {
      if (isSeekBar(active) && (kc === 37 || kc === 39)) { seekByKey(e, kc === 37 ? -1 : 1); return true; }
      moveIn(barStops(), key, true);
      nudge();
      return true;
    }
    if (!e.repeat) {
      if (isSeekBar(active)) synthKey(' ', 'Space', 32); else activate(active);
    }
    nudge();
    return true;
  }
  if (st === 'S1') {
    if (kc === 38 || kc === 40) { focusControls(); return true; }
    if (kc === 13) { if (!e.repeat) synthKey(' ', 'Space', 32); return true; }
    seekByKey(e, kc === 37 ? -1 : 1);
    return true;
  }
  // S0
  if (kc === 38 || kc === 40) { focusControls(); return true; }
  if (kc === 13) { if (!e.repeat) synthKey(' ', 'Space', 32); return true; }
  seekByKey(e, kc === 37 ? -1 : 1);
  return true;
}

/** Shows the controls and focuses the seek bar, so left/right move in time at once (or the skip popup button when one is visible). */
export function focusControls(): void {
  nudge();
  setTimeout(() => {
    const popup = Array.from(document.querySelectorAll<HTMLElement>('[class*="intro-outro-layer"] [class*="button-container"], [class*="intro-outro-layer"] [class*="intro-outro-button"]')).filter(isStopOk);
    const t = popup[popup.length - 1] || seekBarStop() || playPauseStop();
    if (t) focusStop(t);
  }, 60);
}

/** Periodic sync (D-pad mode only): focus into newly opened menus, restore focus on close, drop focus when controls hide. */
function tick(): void {
  if (!inPlayerRoute()) { lastMenus = []; openers = []; return; }
  const menus = openMenus();
  if (dpadMode()) {
    const prev = lastMenus;
    const top = menus[menus.length - 1];
    const a = activeEl() as HTMLElement | null;
    const lost = !a || a === document.body || !document.contains(a) || prev.some((m) => m.contains(a));
    if (menus.length > prev.length) {
      openers.push(a && a !== document.body && !menus.some((m) => m.contains(a)) ? a : null);
      if (top) focusIntoMenu(top);
      nudge();
    } else if (menus.length < prev.length) {
      const o = openers.pop() || null;
      if (validStop(o)) focusStop(o);
      else if (top) focusIntoMenu(top);
      else if (lost) { const pp = playPauseStop(); if (pp) focusStop(pp); }
      nudge();
    } else if (top && prev.length && top !== prev[prev.length - 1]) {
      focusIntoMenu(top);
    } else if (top && (!a || a === document.body || !document.contains(a))) {
      focusIntoMenu(top); // focus fell out of the menu on a re-render
    }
    if (!menus.length) {
      openers = [];
      const c = container();
      // controls hid on their own while focus was on a stop: drop focus, back to S0
      if (controlsHidden() && a && c && c.contains(a) && !a.closest('[class*="intro-outro-layer"]')) a.blur();
    }
  }
  lastMenus = menus;
}

export function installPlayerNav(): void {
  if (!flag('noSpatnavPoll')) setInterval(tick, 120);
  window.addEventListener('hashchange', () => { lastMenus = []; openers = []; });
}
