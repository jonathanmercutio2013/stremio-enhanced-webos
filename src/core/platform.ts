// Platform shim (SPEC 1.7, 3, 4.6): webOS detection, launch params, luna bridge (window.webOS.service shim
// compatible with LG's webOSTV.js request()), keyboard/pointer visibility, external browser, exit, device info.
import type { Platform, StartupInfo } from './types';
import { EnhancedError } from './types';
import { createLogger } from './log';

const log = createLogger('platform');

declare const __ETV_BUILD__: string | undefined;
const BUILD_LABEL: string = typeof __ETV_BUILD__ !== 'undefined' ? String(__ETV_BUILD__) : 'dev';

interface LunaTraceEntry { t: number; uri: string; method: string; ok: boolean; returnValue: unknown; errorCode: unknown }
const TRACE_MAX = 30;
const trace: LunaTraceEntry[] = [];
/** SEC-B2-4: a hostile service must not place large or odd values in the trace. */
function coerceTraceValue(v: unknown): unknown {
  if (v === undefined || v === null) return undefined;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return isFinite(v) ? v : undefined;
  return String(v).slice(0, 32);
}
function pushTrace(e: LunaTraceEntry): void {
  trace.push({ t: e.t, uri: String(e.uri).slice(0, 64), method: String(e.method).slice(0, 64), ok: !!e.ok,
    returnValue: coerceTraceValue(e.returnValue), errorCode: coerceTraceValue(e.errorCode) });
  if (trace.length > TRACE_MAX) trace.splice(0, trace.length - TRACE_MAX);
}

/** webOSTV.js / enact LS2Request rule: failure only if returnValue === false, or errorCode is truthy and not "0". */
export function isLunaFailure(res: any): boolean {
  if (!res || typeof res !== 'object') return false;
  if (res.returnValue === false) return true;
  const c = res.errorCode;
  return !!c && c !== '0';
}

type AnyWin = Window & Record<string, any>;
const w = (): AnyWin => window as unknown as AnyWin;

export interface LunaRequest {
  method?: string;
  parameters?: Record<string, unknown>;
  subscribe?: boolean;
  resubscribe?: boolean;
  onSuccess?: (res: any) => void;
  onFailure?: (err: any) => void;
  onComplete?: (res: any) => void;
}

function bridgeCtor(): (new () => any) | null {
  const win = w();
  return win.WebOSServiceBridge || win.PalmServiceBridge || null;
}

/** webOSTV.js compatible request(): luna://<service> + method + parameters. Returns { cancel() }. */
export function lunaRequest(uri: string, params: LunaRequest = {}): { cancel(): void } {
  const Ctor = bridgeCtor();
  const fail = (code: string, text: string) => {
    const err = { returnValue: false, errorCode: code, errorText: text };
    if (!params.subscribe) pushTrace({ t: Date.now(), uri, method: params.method || '', ok: false, returnValue: false, errorCode: code });
    try { params.onFailure && params.onFailure(err); } catch (e) { log.error('onFailure threw'); }
    try { params.onComplete && params.onComplete(err); } catch (e) { log.error('onComplete threw'); }
  };
  if (!Ctor) {
    // asynchronous like the real bridge
    setTimeout(() => fail('-1', 'No webOS service bridge available'), 0);
    return { cancel() { /* nothing */ } };
  }
  let bridge: any;
  let cancelled = false;
  const subscribe = !!params.subscribe;
  try {
    bridge = new Ctor();
    bridge.onservicecallback = (msg: string) => {
      if (cancelled) return;
      let parsed: any;
      try { parsed = typeof msg === 'string' ? JSON.parse(msg) : msg; } catch { parsed = { returnValue: false, errorCode: '-1', errorText: 'Invalid response' }; }
      const failed = isLunaFailure(parsed);
      if (!subscribe) {
        pushTrace({ t: Date.now(), uri, method: params.method || '', ok: !failed,
          returnValue: parsed ? parsed.returnValue : undefined, errorCode: parsed ? parsed.errorCode : undefined });
      }
      if (failed) {
        try { params.onFailure && params.onFailure(parsed); } catch (e) { log.error('onFailure threw'); }
      } else {
        try { params.onSuccess && params.onSuccess(parsed); } catch (e) { log.error('onSuccess threw'); }
      }
      try { params.onComplete && params.onComplete(parsed); } catch (e) { log.error('onComplete threw'); }
      if (!subscribe) { cancelled = true; try { bridge.cancel(); } catch { /* ignore */ } }
    };
    const parameters = Object.assign({}, params.parameters || {});
    if (subscribe) parameters.subscribe = true;
    if (params.resubscribe) parameters.resubscribe = true;
    const target = params.method ? uri.replace(/\/+$/, '') + '/' + params.method : uri;
    bridge.call(target, JSON.stringify(parameters));
  } catch (e) {
    setTimeout(() => fail('-1', (e as Error).message), 0);
  }
  return { cancel() { cancelled = true; try { bridge && bridge.cancel(); } catch { /* ignore */ } } };
}

/** Promise form for one-shot luna calls. */
export function lunaCall<T = any>(uri: string, method: string, parameters: Record<string, unknown> = {}): Promise<T> {
  return new Promise((resolve, reject) => {
    lunaRequest(uri, { method, parameters, onSuccess: resolve, onFailure: reject });
  });
}

export function hasLunaBridge(): boolean { return bridgeCtor() !== null; }

/** Installs window.webOS.service.request if missing (LG's webOSTV.js is not bundled). Always installed: the bridge is
 *  looked up lazily at call time. */
export function installWebOSShim(): void {
  const win = w();
  const webOS = (win.webOS = win.webOS || {});
  if (!webOS.service || typeof webOS.service.request !== 'function') {
    webOS.service = Object.assign(webOS.service || {}, { request: lunaRequest });
  }
}

function launchParamsRaw(): any {
  const win = w();
  const sys = win.webOSSystem || win.PalmSystem;
  if (!sys) return null;
  const lp = sys.launchParams;
  if (typeof lp === 'string' && lp) {
    try { return JSON.parse(lp); } catch { return null; }
  }
  return lp && typeof lp === 'object' ? lp : null;
}

function linkFromParams(p: any): string | null {
  if (!p || typeof p !== 'object') return null;
  for (const k of ['url', 'contentTarget', 'target']) {
    const v = p[k];
    if (typeof v === 'string') {
      const t = v.trim();
      if (t && t.length <= 4096 && /^[a-z][a-z0-9+.-]*:/i.test(t)) return t;
    }
  }
  return null;
}

const NUM_FIELDS = ['earlyStartMs', 'workerReadyMs', 'readMs', 'compileMs', 'moduleAtMs', 'wasmBytes', 'initWaitMs', 'coreReadyMs'] as const;
const PATHS = ['early', 'fallback'];
const REASONS = ['unavailable', 'xhr', 'size', 'compile', 'timeout'];
/** Finite, non-negative number -> integer; anything else (strings, NaN, objects) -> null. */
function intOrNull(v: unknown): number | null {
  return typeof v === 'number' && isFinite(v) && v >= 0 ? Math.round(v) : null;
}

/** SPEC 10.2.3: frozen, whitelisted copy of window.__etvEarly (plugins can write to it; nothing but these fields and values gets out). */
export function readStartupInfo(): Readonly<StartupInfo> {
  const out: StartupInfo = { path: null, reason: null, earlyStartMs: null, workerReadyMs: null, readMs: null, compileMs: null,
    moduleAtMs: null, wasmBytes: null, initWaitMs: null, coreReadyMs: null, domContentLoadedMs: null };
  try {
    const raw = w().__etvEarly;
    if (raw && typeof raw === 'object') {
      for (const k of NUM_FIELDS) out[k] = intOrNull(raw[k]);
      if (PATHS.indexOf(raw.path) >= 0) out.path = raw.path;
      if (REASONS.indexOf(raw.reason) >= 0) out.reason = raw.reason;
    }
  } catch { /* leave the nulls */ }
  try {
    const nav = (performance.getEntriesByType('navigation') as PerformanceNavigationTiming[])[0];
    if (nav) out.domContentLoadedMs = nav.domContentLoadedEventStart > 0 ? intOrNull(nav.domContentLoadedEventStart) : null;
  } catch { /* ignore */ }
  return Object.freeze(out);
}

export function createPlatform(): Platform {
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
  const win = w();
  const isWebOS = !!(win.webOSSystem || win.PalmSystem) || /Web0S|webOS/i.test(ua);
  const m = /Chrom(?:e|ium)\/(\d+)/.exec(ua);
  const chromiumMajor = m ? parseInt(m[1], 10) : null;

  let kbVisible = false;
  const kbCbs: Array<(v: boolean) => void> = [];
  const ptrCbs: Array<(v: boolean) => void> = [];
  const relaunchCbs: Array<(deepLink: string | null) => void> = [];
  const fire = <T,>(cbs: Array<(v: T) => void>, v: T) => {
    for (const cb of cbs.slice()) { try { cb(v); } catch (e) { log.error('platform listener threw'); } }
  };

  document.addEventListener('keyboardStateChange', (e: Event) => {
    const d = (e as CustomEvent).detail;
    kbVisible = !!(d && d.visibility);
    fire(kbCbs, kbVisible);
  });
  document.addEventListener('cursorStateChange', (e: Event) => {
    const d = (e as CustomEvent).detail;
    fire(ptrCbs, !!(d && d.visibility));
  });
  document.addEventListener('webOSRelaunch', (e: Event) => {
    // B3-BUG-5: appinfo has handlesRelaunch:true, so webOS only fires this event on a launcher press and expects the app to
    // bring itself forward. Nothing else does: activate() first, synchronously, before any link handling or callbacks.
    try { const sys = w().webOSSystem || w().PalmSystem; if (sys && typeof sys.activate === 'function') sys.activate(); } catch { /* ignore */ }
    const d = (e as CustomEvent).detail;
    // B3-BUG-4: a relaunch link comes only from the event detail. launchParams keeps the previous launch link, so using it as a
    // fallback re-opened a stale deep link on a bare relaunch (the TV sends {displayAffinity:0} there, a link launch sends the link).
    const link = d && typeof d === 'object' ? linkFromParams(d) : null;
    fire(relaunchCbs, link);
  });

  return {
    isWebOS,
    chromiumMajor,
    deepLink: () => linkFromParams(launchParamsRaw()),
    onRelaunch: (cb) => { relaunchCbs.push(cb); },
    onKeyboardVisibility: (cb) => { kbCbs.push(cb); },
    isKeyboardVisible: () => kbVisible,
    onPointerVisibility: (cb) => { ptrCbs.push(cb); },
    openExternal(url: string): Promise<void> {
      // SPEC 9.3 R-SB1: nothing ever launches a browser, opens a window or navigates away.
      return Promise.reject(new EnhancedError('EXTERNAL_BLOCKED', 'External links are blocked: ' + String(url).slice(0, 200)));
    },
    lunaTrace: () => trace.slice(),
    buildLabel: BUILD_LABEL,
    exit(): void {
      try { window.close(); } catch { /* ignore */ }
    },
    minimize(): boolean {
      // SPEC 10.3: only meaningful inside a trusted key/click handler (webOS ignores it otherwise). Never throws.
      try {
        const sys = w().webOSSystem || w().PalmSystem;
        if (sys && typeof sys.deactivate === 'function') { sys.deactivate(); return true; }
      } catch { /* treated as not minimized */ }
      return false;
    },
    startupInfo: readStartupInfo,
    async deviceInfo() {
      const info: { modelName?: string; sdkVersion?: string; firmwareVersion?: string; chromium?: string; uhd?: boolean } = {};
      if (chromiumMajor !== null) info.chromium = String(chromiumMajor);
      if (hasLunaBridge() && isWebOS) {
        try {
          const r = await lunaCall('luna://com.webos.service.tv.systemproperty', 'getSystemInfo', {
            keys: ['modelName', 'sdkVersion', 'firmwareVersion', 'UHD'],
          });
          if (r && typeof r.modelName === 'string') info.modelName = r.modelName;
          if (r && typeof r.sdkVersion === 'string') info.sdkVersion = r.sdkVersion;
          if (r && typeof r.firmwareVersion === 'string') info.firmwareVersion = r.firmwareVersion;
          if (r && (r.UHD === 'true' || r.UHD === true)) info.uhd = true; else if (r && (r.UHD === 'false' || r.UHD === false)) info.uhd = false;
        } catch { /* optional */ }
      }
      return info;
    },
  };
}
