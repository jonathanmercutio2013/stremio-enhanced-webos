// Startup / navigation performance instrumentation (dev-only, see DEVIATIONS.md "Performance instrumentation").
// Everything here is compiled out of the normal build: tools/build-tv.mjs defines __ETV_PERF__ as false, so PERF is a
// constant false, every function below is a no-op the minifier removes, and `window.EnhancedTV.perf` does not exist.
// Only the perf build (ETV_PERF=1 node tools/build-tv.mjs, assembled into dist-perf/) enables it.
// Data: names, startTime and duration only. No URLs, no account data. Plugin entries carry the plugin file name.
declare const __ETV_PERF__: boolean;

import { readStartupInfo } from './core/platform';

export const PERF: boolean = __ETV_PERF__; // guards below use the define itself so esbuild drops the bodies

export interface PerfEntry { name: string; startTime: number; duration: number }
const records: PerfEntry[] = [];
let flagsCache: Record<string, unknown> | null = null;

/** Experiment switches from localStorage `etv.perf.flags` (JSON object). Absent or invalid key: no switch is on. */
export function flag(name: string): boolean {
  if (!__ETV_PERF__) return false;
  if (!flagsCache) {
    flagsCache = {};
    try {
      const v = JSON.parse(localStorage.getItem('etv.perf.flags') || 'null');
      if (v && typeof v === 'object' && !Array.isArray(v)) flagsCache = v as Record<string, unknown>;
    } catch { /* invalid JSON: behave normally */ }
  }
  return flagsCache[name] === true;
}

const r2 = (n: number): number => Math.round(n * 100) / 100;

/** Instant mark (duration 0). With `first` the first mark of that name wins. */
export function mark(name: string, first = false): void {
  if (!__ETV_PERF__) return;
  if (first && records.some((r) => r.name === name)) return;
  records.push({ name, startTime: r2(performance.now()), duration: 0 });
  try { performance.mark('etv:' + name); } catch { /* ignore */ }
}

function noop(): void { /* no-op */ }

/** Starts a span at `from` (default now) and returns the function that ends it. */
export function span(name: string, from?: number): () => void {
  if (!__ETV_PERF__) return noop;
  const t0 = from === undefined ? performance.now() : from;
  return () => { records.push({ name, startTime: r2(t0), duration: r2(performance.now() - t0) }); };
}

/** Runs fn inside a span. */
export function timed<T>(name: string, fn: () => T): T {
  if (!__ETV_PERF__) return fn();
  const end = span(name);
  try { return fn(); } finally { end(); }
}

function snapshot(): PerfEntry[] {
  const out = records.slice();
  try {
    for (const e of performance.getEntriesByType('paint')) out.push({ name: 'paint:' + e.name, startTime: r2(e.startTime), duration: 0 });
    const nav = (performance.getEntriesByType('navigation') as PerformanceNavigationTiming[])[0];
    if (nav) {
      out.push({ name: 'nav:responseEnd', startTime: r2(nav.responseEnd), duration: 0 });
      out.push({ name: 'nav:domContentLoaded', startTime: r2(nav.domContentLoadedEventStart), duration: 0 });
      out.push({ name: 'nav:load', startTime: r2(nav.loadEventStart), duration: 0 });
    }
  } catch { /* ignore */ }
  // early-core marks are copied from the whitelisted startupInfo (their times are performance.now() of this page)
  const si = readStartupInfo();
  if (si.workerReadyMs !== null) out.push({ name: 'early-core:worker-ready', startTime: si.workerReadyMs, duration: 0 });
  if (si.moduleAtMs !== null) out.push({ name: 'early-core:module', startTime: si.moduleAtMs, duration: 0 });
  out.sort((a, b) => a.startTime - b.startTime);
  return out;
}

// ---- DOM milestones (perf build only) ----------------------------------------------------------------------
const Q_POSTER = '[class*="meta-item-container"]';
const Q_DETAILS = '[class*="meta-preview-container"],[class*="hero-"]';
const Q_STREAM = '[class*="stream-"][tabindex]';
// B3-4 (SPEC 10.4/10.5): profile picker and PIN screen (hashed class prefixes, as in src/ui)
const Q_PICKER = '[class*="user-profiles-container"]';
const Q_PIN = '[class*="code-modal"]';

let routeT0 = 0;       // performance.now() when the current hash route started
let routeKind = '';    // 'board' | 'detail' | 'player' | 'other'
const done: Record<string, boolean> = {};
const once = (key: string): boolean => (done[key] ? false : (done[key] = true));

function kindOf(): string {
  const h = location.hash || '#/';
  if (/^#\/?$/.test(h) || /^#\/board/.test(h)) return 'board';
  if (/^#\/detail/.test(h)) return 'detail';
  if (/^#\/player/.test(h)) return 'player';
  return 'other';
}

/** Span from the start of the current route to now. */
function sinceRoute(name: string): void { records.push({ name, startTime: r2(routeT0), duration: r2(performance.now() - routeT0) }); }

function onRoute(): void {
  routeKind = kindOf();
  routeT0 = performance.now();
  for (const k of Object.keys(done)) if (k.indexOf('r:') === 0) delete done[k];
  if (routeKind === 'detail') mark('details:route-start');
  if (routeKind === 'player') mark('player:route-start');
  check();
}

function check(): void {
  const app = document.getElementById('app');
  if (app && app.children.length > 0 && once('router')) mark('router-first-render', true);
  if (routeKind === 'board' && !done['board'] && document.querySelector(Q_POSTER)) {
    done['board'] = true;
    mark('board-first-row', true);
    // Interactive = a frame was painted after the first row AND an element holds focus (the D-pad can act).
    const probe = (): void => {
      const a = document.activeElement;
      if (a && a !== document.body && a !== document.documentElement) mark('board-interactive', true);
      else { mark('board-no-focus-at-first-frame', true); window.addEventListener('focusin', () => mark('board-interactive', true), { once: true, capture: true }); }
    };
    requestAnimationFrame(() => requestAnimationFrame(probe));
  }
  // B3-4: profile picker milestones. profiles-shown = the first frame after the picker is in the DOM and visible.
  if (!done['picker'] && !done['picker-pending']) {
    const picker = document.querySelector(Q_PICKER) as HTMLElement | null;
    if (picker && picker.offsetWidth > 0 && picker.offsetHeight > 0) {
      done['picker-pending'] = true;
      requestAnimationFrame(() => { done['picker'] = true; mark('profiles-shown', true); focusCheck(); });
    }
  }
  if (!done['pin'] && document.querySelector(Q_PIN)) { done['pin'] = true; mark('pin-shown', true); }
  if (routeKind === 'detail') {
    if (!done['r:detail'] && document.querySelector(Q_DETAILS)) { done['r:detail'] = true; sinceRoute('details:ready'); }
    if (!done['r:streams'] && document.querySelector(Q_STREAM)) { done['r:streams'] = true; sinceRoute('details:streams-rendered'); }
  }
}

/** profile-autofocus: the first time focus is inside the picker. */
function focusCheck(): void {
  if (done['autofocus']) return;
  const a = document.activeElement;
  if (a && a !== document.body && a.closest && a.closest(Q_PICKER)) { done['autofocus'] = true; mark('profile-autofocus', true); }
}

/** Resume: the page became visible again; the refresh is the first PullAddonsFromAPI dispatch within 5 s after that. */
let resumeAt = 0;
function wrapDispatch(c: any): void {
  try {
    const t = c.transport || c; // window.core IS the transport in this build
    const orig = t.dispatch;
    if (typeof orig !== 'function') return;
    t.dispatch = function (this: unknown, action: any): unknown {
      try {
        if (resumeAt && performance.now() - resumeAt < 5000 && action && action.action === 'Ctx' && action.args && action.args.action === 'PullAddonsFromAPI') {
          resumeAt = 0;
          mark('resume:refresh');
        }
      } catch { /* ignore */ }
      return orig.apply(this, arguments as any);
    };
  } catch { /* transport not writable: no resume:refresh mark */ }
}

function installObservers(): void {
  document.addEventListener('focusin', focusCheck, true);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { resumeAt = performance.now(); mark('resume:visible'); } else mark('resume:hidden');
  });
  // Long tasks: Chromium 79 may or may not support them; detect and report the outcome as a mark.
  try {
    const sup = (PerformanceObserver as any).supportedEntryTypes as string[] | undefined;
    if (sup && sup.indexOf('longtask') >= 0) {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) records.push({ name: 'longtask', startTime: r2(e.startTime), duration: r2(e.duration) });
      }).observe({ type: 'longtask', buffered: true } as any);
    } else mark('longtask-unsupported');
  } catch { mark('longtask-unsupported'); }

  // core ready: window.core appears when Stremio's bundle ran; one state round trip through the WASM worker proves init is done.
  const t = setInterval(() => {
    const c = (window as any).core;
    if (!c) return;
    clearInterval(t);
    mark('core-object', true);
    wrapDispatch(c);
    try { Promise.resolve(c.getState('ctx')).then(() => mark('core-ready', true), () => mark('core-ready-error', true)); } catch { mark('core-ready-error', true); }
  }, 10);

  // First poster image loaded (img load events do not bubble: capture).
  document.addEventListener('load', (e) => {
    const el = e.target as Element | null;
    if (el && el.tagName === 'IMG' && el.closest && el.closest(Q_POSTER)) mark('board-first-poster-image', true);
  }, true);
  // Player first frame: 'loadeddata' / 'playing' on <video> (media events do not bubble: capture).
  for (const name of ['loadeddata', 'playing']) {
    document.addEventListener(name, (e) => {
      const el = e.target as Element | null;
      if (!el || el.tagName !== 'VIDEO' || routeKind !== 'player') return;
      if (!done['r:player-' + name]) { done['r:player-' + name] = true; sinceRoute('player:' + name); }
    }, true);
  }

  window.addEventListener('hashchange', onRoute);
  new MutationObserver(check).observe(document.documentElement, { childList: true, subtree: true });
  routeKind = kindOf();
  check();
}

if (__ETV_PERF__) mark('script-start'); // evaluated first: entry.ts imports this module before anything else

/** Called once from entry.ts after boot. No-op outside the perf build. */
export function installPerf(): void {
  if (!__ETV_PERF__) return;
  const w = window as any;
  w.EnhancedTV = w.EnhancedTV || {};
  w.EnhancedTV.perf = (): PerfEntry[] => JSON.parse(JSON.stringify(snapshot()));
  w.EnhancedTV.startupInfo = (): unknown => JSON.parse(JSON.stringify(readStartupInfo())); // perf build only (not on the release facade)
  installObservers();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { mark('dom-content-loaded', true); check(); }, { once: true });
  window.addEventListener('load', () => mark('window-load', true), { once: true });
}
