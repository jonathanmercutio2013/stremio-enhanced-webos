// Remote keys, the Back-key state machine (SPEC 3.1), D-pad / Magic Remote modes, focus management.
// All key handling is ONE capture-phase keydown listener on window, installed before Stremio's scripts.
import { activeEl, core, focusables, isEditable, isVisible, realTarget } from './dom';
import { cancelTopOverlay, modalOpen, moveFocusIn, overlayOpen, topOverlay } from './overlays';
import { toggleEnhancedPanel, toggleStats } from './player';
import { handlePlayerKey, installPlayerNav, playerBack, playerState, seekByKey, toggleMenuKey } from './playernav';
import { isNavigable, moveFocus } from './spatnav';
import { confirmExit } from './lifecycle';
import { installProfiles } from './profiles';
import { installPinPad } from './pinpad';
import { hideStreamInfo } from './streaminfo';
import { scrollFocusedBox } from './ficha';
import { isSynthetic, synthEscape, synthKey } from './synth';

const KEY = { ENTER: 13, BACK: 461, PLAY: 415, PAUSE: 19, STOP: 413, FF: 417, RW: 412, RED: 403, GREEN: 404, BLUE: 406, YELLOW: 405, CH_UP: 33, CH_DOWN: 34 };

let lastKeyboardHide = 0;
/** Last focused element outside any Stremio overlay: where focus goes back to when a Stremio modal closes. */
let lastMainFocus: HTMLElement | null = null;

function isBackKey(e: KeyboardEvent): boolean {
  return e.keyCode === KEY.BACK || e.key === 'GoBack' || e.key === 'BrowserBack';
}

const inPlayer = (): boolean => location.hash.startsWith('#/player');
const isHome = (): boolean => /^#?\/?(\?.*)?$/.test(location.hash);

function playerVideo(): HTMLVideoElement | null { return document.querySelector('video'); }

/** Selector list for Stremio's own overlays (modal dialog, popups, context menu, sheets, player menus). */
const STREMIO_OVERLAYS = [
  '.modals-container > *',
  '[class*="label-container-"].active',
  '[class*="portal-layer"]',
  '[class*="context-menu-container"]',
  '[class*="bottom-sheet"][class*="open-"]',
  '[class*="menu-layer"]',
  '[class*="side-drawer-layer"]',
].join(',');

function stremioOverlayOpen(): boolean {
  return document.querySelector(STREMIO_OVERLAYS) !== null;
}

function routeRoot(): Element | null {
  return document.querySelector('.route-container:last-child .route-content') || document.querySelector('#app');
}

/** Navigation root: an open Stremio overlay traps the D-pad, otherwise the whole document. */
function navRoot(): ParentNode {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(STREMIO_OVERLAYS)).reverse()) {
    if (focusables(el).length) return el;
  }
  return document;
}

function focusFirstInRoute(): void {
  const root = routeRoot();
  if (!root) return;
  if (isHome()) {
    const board = document.querySelector<HTMLElement>('[class*="nav-bar"] a[href="#/"], nav a[href="#/"]');
    if (board && isNavigable(board)) { board.focus({ preventScroll: true }); return; }
    const nav = focusables(document).filter(isNavigable).find((el) => el.closest('[class*="vertical-nav-bar"], [class*="horizontal-nav-bar"], nav'));
    if (nav) { nav.focus({ preventScroll: true }); return; }
  }
  const first = focusables(root).filter(isNavigable)[0] || focusables(document).filter(isNavigable)[0];
  first?.focus({ preventScroll: true });
}

/**
 * history.back(), skipping the entries Stremio's Library route writes for itself (BUG-6): it adds a same-URL entry
 * and a '?sort=' twin of '#/library', so one Back would otherwise appear dead. Only Library is treated this way.
 */
function historyBack(): void {
  const from = location.hash;
  history.back();
  if (!from.startsWith('#/library')) return;
  const path = (h: string) => h.split('?')[0];
  let hops = 0;
  const check = () => {
    const now = location.hash;
    if (hops < 3 && now.startsWith('#/library') && path(now) === path(from)) { hops++; history.back(); setTimeout(check, 200); }
  };
  setTimeout(check, 200);
}

/** SPEC 3.1: the seven-step Back order, first match wins. */
function sourceListBack(): boolean {
  if (!/^#\/detail\/movie\//.test(location.hash)) return false;
  const a = activeEl() as HTMLElement | null;
  if (!a || !a.closest('[class*="streams-SXFDX"]')) return false;
  hideStreamInfo();
  const target = Array.from(document.querySelectorAll<HTMLElement>('[class*="actions-vSzfT"] a[href], [class*="actions-vSzfT"] [tabindex="0"]')).find((el) => isNavigable(el) && isVisible(el));
  if (!target) return false;
  target.focus({ preventScroll: true });
  return true;
}

export function handleBack(): void {
  // 1. webOS VKB visible: the system closes it.
  if (core().platform.isKeyboardVisible()) return;
  // 2. An Enhanced overlay is open: close it as Cancel.
  if (overlayOpen()) { cancelTopOverlay(); return; }
  // 2b. Stremio's non-portal MultiselectMenu (Discover, Library filters) has no Escape handling: it closes on an outside
  // mouseup only. Close it that way and put focus back on its button.
  const dd = document.querySelector<HTMLElement>('[class*="multiselect-menu"] [role="listbox"]');
  if (dd && isVisible(dd)) {
    const box = dd.closest('[class*="multiselect-menu"]');
    const label = box ? box.querySelector<HTMLElement>('[aria-haspopup="listbox"]') : null;
    document.body.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    setTimeout(() => { if (label && document.contains(label)) label.focus({ preventScroll: true }); }, 60);
    return;
  }
  // 3a. Player menu or popup open (S3): close only the topmost one, stay in the player (SPEC 9.1).
  if (inPlayer() && playerBack()) return;
  // 2c. A poster menu (opened with the pointer) is open: close it.
  if (closePosterMenuBack()) return;
  // 2d. beta.13: on a movie's page with focus in the source list (info card showing), Back stays on the movie: close the
  // card and go to the movie's buttons. Only a second Back leaves the page.
  if (sourceListBack()) return;
  // 3. A Stremio overlay is open: Escape at the focused element, which is how Stremio closes them.
  if (stremioOverlayOpen()) {
    // The "waiting for social login" modal ignores Escape: its only exit is its Cancel button.
    const cancel = document.querySelector<HTMLElement>('[class*="loading-modal-container"] [class*="button-container"]');
    if (cancel) { cancel.click(); return; }
    synthEscape();
    // The modal's own focus handling can send focus elsewhere: put it back on what opened the modal.
    const opener = lastMainFocus;
    if (opener) {
      [150, 450].forEach((ms) => setTimeout(() => {
        if (stremioOverlayOpen() || !document.contains(opener) || !isNavigable(opener) || modalOpen()) return;
        if (activeEl() !== opener) opener.focus({ preventScroll: true });
      }, ms));
    }
    return;
  }
  // 4. Focus in a text input: blur it and focus its nearest focusable container.
  const active = activeEl() as HTMLElement | null;
  if (active && isEditable(active)) {
    active.blur();
    let p: HTMLElement | null = active.parentElement;
    while (p && p !== document.body) {
      if (p.matches('a[href],[tabindex]:not([tabindex="-1"])')) { p.focus({ preventScroll: true }); return; }
      p = p.parentElement;
    }
    const root = routeRoot();
    const first = root ? focusables(root).find((el) => el !== active && !isEditable(el)) : null;
    first?.focus({ preventScroll: true });
    return;
  }
  // 5. On the player: Escape is Stremio's `exit` shortcut, which goes back.
  if (inPlayer()) { synthEscape(); return; }
  // 6. Any other route: history back; with no in-app history (deep-link launch) go home.
  if (!isHome()) {
    if (history.length > 1) historyBack(); else location.hash = '#/';
    return;
  }
  // 7. Home with nothing open: exit confirmation.
  confirmExit();
}

function setPointerMode(pointer: boolean): void {
  const cl = document.documentElement.classList;
  if (pointer) { cl.add('etv-pointer'); cl.remove('etv-dpad'); } else { cl.add('etv-dpad'); cl.remove('etv-pointer'); }
}

function pageScroll(dir: 1 | -1): void {
  let el: HTMLElement | null = activeEl() as HTMLElement | null;
  while (el && el !== document.body) {
    if (el.scrollHeight > el.clientHeight + 4) {
      const oy = getComputedStyle(el).overflowY;
      if (oy === 'auto' || oy === 'scroll') { el.scrollBy({ top: dir * el.clientHeight * 0.8 }); return; }
    }
    el = el.parentElement;
  }
  const root = routeRoot() as HTMLElement | null;
  const scroller = root && Array.from(root.querySelectorAll<HTMLElement>('*')).find((n) => n.scrollHeight > n.clientHeight + 4 && ['auto', 'scroll'].includes(getComputedStyle(n).overflowY));
  (scroller || document.scrollingElement || document.body).scrollBy({ top: dir * window.innerHeight * 0.8 });
}

// ---- Poster menus (the poster's ⋮, opened with the Magic Remote as in Stremio Enhanced). Back closes an open one.
// Stremio draws it in a layer of its own (role="menu", labelled with the title), or inside its button.
function menuOf(label: HTMLElement): HTMLElement | null {
  const inside = label.querySelector<HTMLElement>('[class*="menu-container-"]');
  if (inside) return inside;
  const title = label.getAttribute('aria-label') || label.getAttribute('title') || '';
  const menus = Array.from(document.querySelectorAll<HTMLElement>('[role="menu"]')).filter((m) => isVisible(m));
  return menus.reverse().find((m) => (m.getAttribute('aria-label') || '') === title) || null;
}

function openPosterLabels(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[class*="meta-item-container-"] [class*="menu-label-container-"].active'));
}

/** Back with a poster menu open: close it (its layer closes on a click outside the menu; a menu inside its button on a second click). */
function closePosterMenuBack(): boolean {
  const open = openPosterLabels();
  if (!open.length) return false;
  for (const l of open) {
    const m = menuOf(l);
    const layer = m && !l.contains(m) ? m.parentElement : null;
    if (layer) {
      for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
        const init = { bubbles: true, cancelable: true, clientX: 1, clientY: 1 };
        layer.dispatchEvent(t.startsWith('pointer') && typeof PointerEvent === 'function' ? new PointerEvent(t, init) : new MouseEvent(t, init));
      }
    } else l.click();
  }
  return true;
}

function onKeyDown(e: KeyboardEvent): void {
  if (isSynthetic()) return;
  if ((window as any).__ETV_UNSUPPORTED__) return;
  const kc = e.keyCode;
  const active = activeEl() as HTMLElement | null;
  const editable = isEditable(active);
  const dpadKey = (kc >= 37 && kc <= 40) || kc === KEY.ENTER || isBackKey(e) || (kc >= 403 && kc <= 406);
  if (dpadKey) setPointerMode(false);

  const swallow = () => { e.preventDefault(); e.stopImmediatePropagation(); };

  // ---- Back
  if (isBackKey(e)) { swallow(); handleBack(); return; }

  // ---- Enhanced modal open: it owns the keyboard
  if (modalOpen()) {
    const top = topOverlay();
    if (e.key === 'Escape') { swallow(); cancelTopOverlay(); return; }
    if (top && (kc >= 37 && kc <= 40 || e.key === 'Tab')) {
      if (editable && (kc === 37 || kc === 39)) return; // caret movement
      swallow();
      // beta.17: a focused scrolling box (the card's overview) scrolls with up/down before focus moves on
      if ((kc === 38 || kc === 40) && scrollFocusedBox(active, kc === 38)) return;
      moveFocusIn(top.el, e.key === 'Tab' ? 'Tab' : e.key);
      return;
    }
    if (kc >= 403 && kc <= 406) { swallow(); return; }
    return;
  }

  // ---- Enter on a focused text input re-opens the webOS keyboard (blur, then focus)
  if (kc === KEY.ENTER && editable && core().platform.isWebOS && !core().platform.isKeyboardVisible()
      && Date.now() - lastKeyboardHide > 500 && !e.isComposing) {
    swallow();
    const input = active as HTMLElement;
    input.blur();
    setTimeout(() => input.focus(), 30);
    return;
  }

  if (editable) {
    // Typing: caret keys stay in the field. Up/Down leave a single-line field once the caret is at the edge.
    if ((kc === 38 || kc === 40) && !inPlayer() && active instanceof HTMLInputElement) {
      const atEnd = active.selectionStart === null || (active.selectionStart === active.value.length && active.selectionEnd === active.value.length);
      const atStart = active.selectionStart === null || (active.selectionStart === 0 && active.selectionEnd === 0);
      if ((kc === 40 && atEnd) || (kc === 38 && atStart)) {
        if (moveFocus(navRoot(), kc === 40 ? 'ArrowDown' : 'ArrowUp')) swallow();
      }
    }
    return;
  }

  // ---- OK on a button nested inside another Stremio button (Addons card actions): Stremio's Button turns Enter into
  // click() on the focused button AND on every Button ancestor (the key event bubbles), so the card would open too.
  // Click the focused button once ourselves and stop the key event.
  if (kc === KEY.ENTER && !inPlayer() && active && active.getAttribute('tabindex') === '-1' && active.parentElement
      && active.parentElement.closest('[class*="button-container"], a[href]')) {
    swallow();
    if (!e.repeat) active.click();
    return;
  }

  // ---- D-pad outside the player: own spatial navigation (zoom-safe), see spatnav.ts
  if (kc >= 37 && kc <= 40 && !inPlayer() && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
    const tag = active?.tagName;
    const nativeHoriz = (kc === 37 || kc === 39) && (tag === 'SELECT' || (tag === 'INPUT' && (active as HTMLInputElement).type === 'range'));
    const nativeVert = (kc === 38 || kc === 40) && tag === 'SELECT';
    if (!nativeHoriz && !nativeVert) {
      swallow();
      moveFocus(navRoot(), e.key);
      return;
    }
  }

  // ---- Channel keys scroll lists
  if (kc === KEY.CH_UP || kc === KEY.CH_DOWN) {
    if (e.key === 'PageUp' || e.key === 'PageDown') return; // native keys scroll on their own
    swallow(); pageScroll(kc === KEY.CH_DOWN ? 1 : -1); return;
  }

  if (!inPlayer()) return;

  // ---- Player: arrows and OK follow the S0-S3 model (playernav.ts, SPEC 9.1)
  if (handlePlayerKey(e)) { swallow(); return; }

  // ---- Player: media and colour keys (SPEC 3.2)
  const video = playerVideo();
  const s3 = playerState() === 'S3';
  switch (kc) {
    case KEY.PLAY: swallow(); if (video?.paused) synthKey(' ', 'Space', 32); return;
    case KEY.PAUSE: swallow(); if (video && !video.paused) synthKey(' ', 'Space', 32); return;
    case KEY.STOP: swallow(); synthEscape(); return;
    case KEY.FF: swallow(); if (!s3) seekByKey(e, 1); return;
    case KEY.RW: swallow(); if (!s3) seekByKey(e, -1); return;
    case KEY.RED: swallow(); toggleEnhancedPanel(); return;
    case KEY.GREEN: swallow(); if (!toggleMenuKey('subtitles')) synthKey('s', 'KeyS', 83); return;
    case KEY.YELLOW: swallow(); if (!toggleMenuKey('audio')) synthKey('a', 'KeyA', 65); return;
    case KEY.BLUE: swallow(); toggleStats(); return;
    default: break;
  }
  if (e.key === 'MediaPlayPause') { swallow(); synthKey(' ', 'Space', 32); return; }
  if (e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === 'a') { swallow(); window.dispatchEvent(new CustomEvent('etv-cycle-aspect')); return; }
}

/** Late, bubbling Enter handler: non-native focusables ([tabindex], role=button...) get click(). */
function onKeyDownLate(e: KeyboardEvent): void {
  if (isSynthetic() || e.keyCode !== KEY.ENTER || e.defaultPrevented || e.isComposing) return;
  const t = realTarget(e);
  if (!t || t === document.body || t === (document.documentElement as unknown)) return;
  if (t.matches('a[href],button,input,textarea,select,summary,video')) return;
  if (t.matches('[tabindex],[role="button"],[role="switch"],[role="checkbox"],[role="option"],[role="link"]')) {
    e.preventDefault();
    t.click();
  }
}

// ---- beta.24: Back to a list (Board, Discover, Search, Library) puts the focus on the poster you left from ------------
// While a list route is on screen, the focused item (not the nav bar) is remembered per route (hash, so each search keeps
// its own) as its link, the title of its row and its position among the links with that address (a title can sit in
// two rows). Coming back to that route from a title page or the player, the focus goes back to it as soon as Stremio has
// drawn it (up to 4 s), unless the user has already pressed a key or focused something else in the content.
type FocusMark = { href: string; row: string; nth: number };
const focusMarks = new Map<string, FocusMark>();
const LIST_ROUTE = /^#?\/?(\?.*)?$|^#\/(discover|search|library)(\/|\?|$)/;
const FROM_TITLE = /^#\/(detail|player)\//;
const NAV_BAR = '[class*="vertical-nav-bar"], [class*="horizontal-nav-bar"], nav';
const routeKey = (): string => location.hash || '#/';
function rowTitle(el: Element): string {
  const row = el.closest('[class*="board-row"], [class*="search-row"], [class*="meta-row"]');
  const t = row && row.querySelector('[class*="header"] [class*="title"], [class*="title-container"], [class*="title"]');
  return t ? (t.textContent || '').trim() : '';
}
function linksTo(href: string): HTMLAnchorElement[] {
  const root = routeRoot() || document;
  return Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href]')).filter((x) => x.getAttribute('href') === href && !x.closest(NAV_BAR));
}
function markFocus(t: HTMLElement): void {
  if (!LIST_ROUTE.test(location.hash) || t.closest(NAV_BAR)) return;
  const a = t.closest<HTMLAnchorElement>('a[href]');
  const href = a && a.getAttribute('href');
  if (!a || !href || href === '#' || !(routeRoot() || document).contains(a)) return;
  focusMarks.set(routeKey(), { href, row: rowTitle(a), nth: Math.max(0, linksTo(href).indexOf(a)) });
}
function findMark(m: FocusMark): HTMLElement | null {
  const same = linksTo(m.href).filter(isVisible);
  return (m.row ? same.find((x) => rowTitle(x) === m.row) : undefined) || same[m.nth] || same[0] || null;
}
let restoreRun = 0;
// While a restore is waiting for the poster, settleFocus must not put the focus on the nav bar first: that showed the
// Home item filled gold for a moment before the poster got the focus (seen on the TV).
let restorePending = false;
function restoreFocusMark(oldHash: string): void {
  const m = focusMarks.get(routeKey());
  const run = ++restoreRun;
  restorePending = false;
  if (!m || !FROM_TITLE.test(oldHash)) return;
  restorePending = true;
  const key = routeKey();
  let pressed = false;
  const onKey = (): void => { pressed = true; };
  window.addEventListener('keydown', onKey, true);
  const stop = (): void => {
    window.removeEventListener('keydown', onKey, true);
    if (run !== restoreRun) return;
    restorePending = false;
    settleFocus(); // gave up or done: make sure something useful has the focus
  };
  const t0 = Date.now();
  const tick = (): void => {
    if (run !== restoreRun || pressed || routeKey() !== key || modalOpen()) { stop(); return; }
    const el = findMark(m);
    const a = activeEl() as HTMLElement | null;
    if (el && isNavigable(el)) {
      // only over "nothing useful" or the nav bar item settleFocus put there; never over the user's own choice
      if (a !== el && (!a || a === document.body || !isNavigable(a) || !!a.closest(NAV_BAR))) el.focus();
      stop(); return;
    }
    if (Date.now() - t0 > 4000) { stop(); return; }
    setTimeout(tick, 100);
  };
  setTimeout(tick, 60);
}

/** If nothing useful is focused, focus the first focusable of the route (Board: its first nav item). Stremio's invisible file input does not count. */
export function settleFocus(): void {
  if (restorePending || modalOpen() || (window as any).__ETV_UNSUPPORTED__ || inPlayer()) return;
  const a = activeEl() as HTMLElement | null;
  if (!a || a === document.body || !isNavigable(a)) focusFirstInRoute();
}

// ---- beta.27: a title page opens on its Resume button ------------------------------------------------------------------
// Stremio draws the Resume button only when there is saved progress, once the library item and the sources have loaded
// (1-6 s on the TV); until then the focus sits on the page's Back button. As soon as the button is on screen it gets the
// focus, the way Netflix, Prime Video and Disney+ open a title on Resume, so OK resumes at once. Never over the user's own
// choice: not after a key press, not in pointer mode, not with a modal or menu open, and only from the Back button, the nav
// bar or nothing useful.
const TITLE_ROUTE = /^#\/detail\//;
const RESUME_BUTTON = '[class*="actions-vSzfT"] [class*="play-button-"]';
let resumeRun = 0;
function focusResumeOnTitle(): void {
  const run = ++resumeRun;
  if (!TITLE_ROUTE.test(location.hash)) return;
  const key = routeKey();
  let pressed = false;
  const onKey = (e: KeyboardEvent): void => { if (e.isTrusted) pressed = true; };
  window.addEventListener('keydown', onKey, true);
  const stop = (): void => window.removeEventListener('keydown', onKey, true);
  const t0 = Date.now();
  const tick = (): void => {
    if (run !== resumeRun || pressed || routeKey() !== key || Date.now() - t0 > 12000) { stop(); return; }
    if (modalOpen() || stremioOverlayOpen() || document.documentElement.classList.contains('etv-pointer')) { stop(); return; }
    const btn = (routeRoot() || document).querySelector<HTMLElement>(RESUME_BUTTON);
    if (btn && isNavigable(btn) && isVisible(btn)) {
      const a = activeEl() as HTMLElement | null;
      const unchosen = !a || a === document.body || !isNavigable(a) || !!a.closest('[class*="back-button-container"]') || !!a.closest(NAV_BAR);
      if (a !== btn && unchosen) btn.focus({ preventScroll: true });
      stop(); return;
    }
    setTimeout(tick, 150);
  };
  setTimeout(tick, 150);
}

// ---- beta.32: a Stremio pop-up that closes gives the focus back --------------------------------------------------------
// Stremio's seasonal promo can appear seconds after the Board is ready, takes the focus and leaves it on nothing when it
// closes. While one of Stremio's own overlays has (or took) the focus, look every 250 ms; once it is closed and still
// nothing is focused on the second look (menus put it back themselves), return to the last control or the first one.
let overlayWatch = 0;
function watchOverlayClose(): void {
  if (overlayWatch || !stremioOverlayOpen()) return;
  let closed = 0;
  overlayWatch = window.setInterval(() => {
    if (stremioOverlayOpen()) { closed = 0; return; }
    const a = activeEl();
    const lost = !a || a === document.body;
    if (lost && ++closed < 2) return;
    window.clearInterval(overlayWatch);
    overlayWatch = 0;
    if (!lost || inPlayer() || modalOpen() || restorePending) return;
    const last = lastMainFocus as HTMLElement | null;
    if (last && document.contains(last) && isNavigable(last) && !isEditable(last)) last.focus({ preventScroll: true });
    else settleFocus();
  }, 250);
}

export function installKeys(): void {
  window.addEventListener('focusin', (e) => {
    const t = realTarget(e);
    if (t && t !== document.body && !inPlayer() && !t.closest(STREMIO_OVERLAYS) && !modalOpen()) lastMainFocus = t;
    if (t && t !== document.body && !t.closest(STREMIO_OVERLAYS) && !modalOpen()) markFocus(t);
    if (t && t.closest(STREMIO_OVERLAYS)) watchOverlayClose();
  }, true);
  window.addEventListener('focusout', (e) => {
    if (!e.relatedTarget) setTimeout(watchOverlayClose, 0);
  }, true);
  installPlayerNav();
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keydown', onKeyDownLate, false);

  const c = core();
  c.platform.onKeyboardVisibility((visible) => { if (!visible) lastKeyboardHide = Date.now(); });
  c.platform.onPointerVisibility((visible) => setPointerMode(visible));
  setPointerMode(false);

  // Real pointer movement (Magic Remote or a PC mouse) switches to pointer mode.
  let lastX = -1, lastY = -1;
  window.addEventListener('mousemove', (e) => {
    if (!e.isTrusted) return;
    if (e.clientX === lastX && e.clientY === lastY) return;
    lastX = e.clientX; lastY = e.clientY;
    setPointerMode(true);
  }, true);
  // Pointer hover focuses what is under it; click = OK.
  window.addEventListener('mouseover', (e) => {
    if (!document.documentElement.classList.contains('etv-pointer') || !e.isTrusted) return;
    const target = realTarget(e);
    const f = target?.closest?.('a[href],button,[tabindex]:not([tabindex="-1"])') as HTMLElement | null;
    if (f && f !== activeEl() && !isEditable(activeEl())) {
      const root = topOverlay()?.el;
      if (!root || root.contains(f)) f.focus({ preventScroll: true });
    }
  }, true);

  // After a route change: if nothing useful is focused, focus the first focusable of the route.
  // The previous route is tracked here: Stremio's own links and its on-screen Back button change the route through
  // pushState/replaceState, and the hashchange event our page patch (S05) sends for those has no oldURL.
  let prevHash = routeKey();
  window.addEventListener('hashchange', () => {
    [120, 450, 1000].forEach((ms) => setTimeout(settleFocus, ms));
    const old = prevHash;
    prevHash = routeKey();
    if (old !== prevHash) {
      restoreFocusMark(old); // the same route twice (S05 plus the browser's own event): keep the first
      focusResumeOnTitle();
    }
  });
  // Boot, the profile picker and the PIN screen: profiles.ts (one observer, 90 s cap, never pulls focus back).
  // PIN fields: on-screen 0-9 pad instead of the webOS keyboard (pinpad.ts). Before installProfiles so the PIN screen focuses the pad.
  installPinPad();
  installProfiles(settleFocus);
}
