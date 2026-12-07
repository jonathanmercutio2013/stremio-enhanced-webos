// App lifecycle on webOS (SPEC 10.3, B3-2): Back on the Board asks "Leave?" and minimizes instead of closing,
// "Close app completely" does the full close, a relaunch restores focus, and a long background refreshes the account data.
import { activeEl, core, realTarget } from './dom';
import { dialog } from './overlays';
import { isNavigable } from './spatnav';
import { settleFocus } from './keys';

/** Full close, as before beta.3: window.close() now, platform.exit() 500 ms later if the page is still alive. */
export function closeApp(): void {
  try { window.close(); } catch { /* ignore */ }
  setTimeout(() => { try { core().platform.exit(); } catch { /* ignore */ } }, 500);
}

/**
 * Minimize. MUST run in the same call stack as the trusted keydown / click that chose Leave: on the real TV deactivate()
 * does nothing when called from a promise callback or a timer (SPEC 10.1). Falls back to a full close when there is no
 * deactivate function, or when the app is still visible 1 s later.
 */
export function leaveApp(): void {
  let ok = false;
  try { ok = core().platform.minimize(); } catch { ok = false; }
  if (!ok) { closeApp(); return; }
  let hidden = false;
  const onVis = () => { if (document.visibilityState === 'hidden') hidden = true; };
  document.addEventListener('visibilitychange', onVis);
  setTimeout(() => {
    document.removeEventListener('visibilitychange', onVis);
    if (document.visibilityState === 'visible' && !hidden) {
      try { core().logger('lifecycle').warn('lifecycle: minimize did not hide the app; closing'); } catch { /* ignore */ }
      closeApp();
    }
  }, 1000);
}

let leaveOpen = false;
/** Back on the Board with nothing open (SPEC 3.1 step 7). */
export function confirmExit(): void {
  if (leaveOpen) return;
  leaveOpen = true;
  void dialog<'leave' | 'cancel'>({
    id: 'exit-confirm',
    title: 'Leave Stremio Enhanced TV?',
    body: ['The app stays ready in the background, so next time it opens right where you left off.'],
    buttons: [{ label: 'Leave', value: 'leave' }, { label: 'Cancel', value: 'cancel', primary: true }],
    cancelValue: 'cancel',
    focusButton: 1,
    onChoose: (v) => { if (v === 'leave') leaveApp(); },
  }).then(() => { leaveOpen = false; });
}

let closeOpen = false;
/** Settings > TV > "Close app completely". */
export function confirmClose(): void {
  if (closeOpen) return;
  closeOpen = true;
  void dialog<'close' | 'cancel'>({
    id: 'close-confirm',
    title: 'Close Stremio Enhanced TV completely?',
    body: ['The next start takes longer. To leave and come back instantly, press Back on the Board instead.'],
    buttons: [{ label: 'Close', value: 'close' }, { label: 'Cancel', value: 'cancel', primary: true }],
    cancelValue: 'cancel',
    focusButton: 1,
  }).then((v) => {
    closeOpen = false;
    if (v === 'close') closeApp();
  });
}

const RESUME_MIN_HIDDEN_MS = 30000;
const RESUME_WAIT_MS = 1500;
const RESUME_RATE_MS = 60000;
// Copied verbatim from stremio-web App.js onWindowFocus.
const RESUME_ACTIONS: object[] = [
  { action: 'Ctx', args: { action: 'PullAddonsFromAPI' } },
  { action: 'Ctx', args: { action: 'PullUserFromAPI', args: {} } },
  { action: 'Ctx', args: { action: 'SyncLibraryWithAPI' } },
  { action: 'Ctx', args: { action: 'PullNotifications' } },
  { action: 'Ctx', args: { action: 'RemoteConfig', args: { action: 'Pull' } } },
];

export function installLifecycle(): void {
  let lastFocus: HTMLElement | null = null;
  let hiddenAt = 0;
  let lastRefresh = -Infinity;

  window.addEventListener('focusin', (e) => {
    const t = realTarget(e);
    // Elements inside the overlay shadow root do not count: they vanish with their dialog.
    if (t && t !== document.body && t.getRootNode() === document) lastFocus = t;
  }, true);

  /** After the app comes back: put focus where it was if it was lost, else the usual settle. */
  const restoreFocus = () => {
    [120, 500].forEach((ms) => setTimeout(() => {
      if (location.hash.startsWith('#/player')) return;
      const a = activeEl();
      if (a && a !== document.body && isNavigable(a)) return;
      if (lastFocus && document.contains(lastFocus) && isNavigable(lastFocus)) { lastFocus.focus({ preventScroll: true }); return; }
      settleFocus();
    }, ms));
  };

  document.addEventListener('webOSRelaunch', (e: Event) => {
    const d = (e as CustomEvent).detail;
    const hasLink = !!(d && (d.url || (d.params && d.params.url) || (d.parameters && d.parameters.url)));
    if (!hasLink) restoreFocus();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
    const was = hiddenAt;
    hiddenAt = 0;
    restoreFocus();
    const now = Date.now();
    if (!was || now - was < RESUME_MIN_HIDDEN_MS || now - lastRefresh < RESUME_RATE_MS) return;
    let focused = false;
    const onFocus = () => { focused = true; };
    window.addEventListener('focus', onFocus);
    setTimeout(() => {
      window.removeEventListener('focus', onFocus);
      if (focused) return; // stremio-web's own onWindowFocus already refreshed
      lastRefresh = Date.now();
      const st = core().stremio;
      for (const a of RESUME_ACTIONS) {
        try { void Promise.resolve(st.dispatch(a)).catch(() => { /* core not ready: next resume */ }); } catch { /* ignore */ }
      }
    }, RESUME_WAIT_MS);
  });
}
