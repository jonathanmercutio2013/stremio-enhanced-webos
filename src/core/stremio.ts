// Stremio bridge: core capture and page patches (S05, S06, P14), port of upstream preload/index.ts + Helpers._eval.
// Uses only window.core / window.services / window.onCoreEvent. It never reads localStorage.profile (SPEC 4.5, 6.4).
import type { StremioBridge } from './types';
import { createLogger } from './log';

const log = createLogger('stremio');

type AnyWin = Window & Record<string, any>;
const w = () => window as unknown as AnyWin;

type CoreFns = { getState: ((model: string) => Promise<any>) | null; dispatch: ((action: object, model?: string) => Promise<void>) | null };
const permanent: CoreFns & { encodeStream: ((s: object) => Promise<string>) | null } = {
  getState: null, dispatch: null, encodeStream: null,
};
const stateListeners = new Set<(args: unknown) => void>();

function capture(live: any) {
  if (!live) return;
  if (typeof live.getState === 'function' && !permanent.getState) permanent.getState = live.getState.bind(live);
  if (typeof live.dispatch === 'function' && !permanent.dispatch) permanent.dispatch = live.dispatch.bind(live);
  if (typeof live.encodeStream === 'function' && !permanent.encodeStream) permanent.encodeStream = live.encodeStream.bind(live);
}

function liveCore(): any {
  const win = w();
  return win.core || (win.services && win.services.core) || null;
}

function defineAccessor(obj: object, prop: string, onSet: (v: unknown) => void, getter?: () => unknown) {
  let value: unknown = (obj as any)[prop];
  try {
    Object.defineProperty(obj, prop, {
      get() { return getter ? getter() : value; },
      set(v) { value = v; onSet(v); },
      configurable: true,
      enumerable: true,
    });
  } catch (e) {
    log.warn('could not trap ' + prop + ': ' + (e as Error).message);
  }
  if (value !== undefined) onSet(value);
}

/** Compat alias (S06): 6.1.3's window.services has no `core`, community plugins call services.core.transport.getState. */
function addCoreAlias(services: any) {
  if (!services || typeof services !== 'object' || 'core' in services) return;
  try {
    Object.defineProperty(services, 'core', {
      enumerable: false,
      configurable: true,
      get() {
        const t = w().core;
        return {
          transport: t,
          getState: (m: string) => (t && t.getState ? t.getState(m) : permanent.getState && permanent.getState(m)),
          dispatch: (a: object, m?: string) => (t && t.dispatch ? t.dispatch(a, m) : permanent.dispatch && permanent.dispatch(a, m)),
        };
      },
    });
  } catch (e) {
    log.warn('could not add services.core alias: ' + (e as Error).message);
  }
}

let installed = false;

/** history patch (S05), core capture (S06), onCoreEvent tap, React DOM guard (P14). Idempotent. */
export function installPagePatches(): void {
  if (installed) return;
  installed = true;
  const win = w();

  // S05: pushState/replaceState -> hashchange
  if (!(win as any).__etvHistoryPatched) {
    (win as any).__etvHistoryPatched = true;
    (['pushState', 'replaceState'] as const).forEach((method) => {
      const original = history[method];
      history[method] = function (this: History, ...args: Parameters<History['pushState']>) {
        const result = original.apply(this, args);
        window.dispatchEvent(new Event('hashchange'));
        return result;
      } as typeof history.pushState;
    });
  }

  // S06: window.core (the transport) and window.services traps
  defineAccessor(win, 'core', (v) => capture(v));
  defineAccessor(win, 'services', (v) => { capture(v && (v as any).core); addCoreAlias(v); });

  // onCoreEvent tap: stremio-web assigns window.onCoreEvent after core init; the worker bridge calls it by path.
  let original: ((ev: any) => unknown) | undefined;
  const wrapper = (ev: any) => {
    if (ev && ev.name === 'NewState') {
      for (const cb of Array.from(stateListeners)) {
        try { cb(ev.args); } catch (e) { log.error('state listener threw: ' + (e as Error).message); }
      }
    }
    return original ? original(ev) : undefined;
  };
  defineAccessor(win, 'onCoreEvent', (v) => { original = typeof v === 'function' ? (v as (ev: any) => unknown) : undefined; },
    () => (original ? wrapper : undefined));

  // P14: React DOM removeChild guard while in the player (port of Helpers.patchReactDom)
  if (!(win as any)._patchedReactDomPage) {
    const originalRemoveChild = Node.prototype.removeChild;
    Node.prototype.removeChild = function <T extends Node>(this: Node, child: T): T {
      if (location.href.includes('#/player') && child && child.parentNode !== this) return child;
      return originalRemoveChild.call(this, child) as T;
    };
    (win as any)._patchedReactDomPage = true;
  }
}

export function createStremioBridge(): StremioBridge {
  const fns = () => {
    const live = liveCore();
    return {
      getState: (live && live.getState) ? live.getState.bind(live) : permanent.getState,
      dispatch: (live && live.dispatch) ? live.dispatch.bind(live) : permanent.dispatch,
      encodeStream: (live && live.encodeStream) ? live.encodeStream.bind(live) : permanent.encodeStream,
    };
  };

  // upstream _eval: retry every 30 ms until getState or dispatch is available
  const whenReady = (): Promise<void> => new Promise((resolve) => {
    const tick = () => {
      const f = fns();
      if (f.getState || f.dispatch) { capture(liveCore()); resolve(); return; }
      setTimeout(tick, 30);
    };
    tick();
  });

  return {
    whenReady,
    async getState<T = any>(model: string): Promise<T> {
      await whenReady();
      const f = fns();
      if (!f.getState) throw new Error('core.getState is not available');
      return f.getState(model) as Promise<T>;
    },
    async dispatch(action: object, model?: string): Promise<void> {
      await whenReady();
      const f = fns();
      if (!f.dispatch) throw new Error('core.dispatch is not available');
      await f.dispatch(action, model);
    },
    async encodeStream(stream: object): Promise<string> {
      await whenReady();
      const f = fns();
      if (!f.encodeStream) throw new Error('core.encodeStream is not available');
      return f.encodeStream(stream);
    },
    onNewState(cb) {
      stateListeners.add(cb);
      return () => { stateListeners.delete(cb); };
    },
    reloadStreamingServer(): void {
      // upstream reloadServer(): after TIMEOUTS.SERVER_RELOAD_DELAY (1500 ms)
      // beta.25: the route is checked again when the reload really happens (after the delay AND after the core is
      // ready). A reload puts streamingServer.settings in 'Loading', and Stremio's player only starts its video if it is
      // not Loading when its load effect runs: a reload landing just after a player opened left it without video
      // (seen with the early core path on Chromium 108; the caller's check only covered the moment it was scheduled).
      const onPlayer = (): boolean => { try { return location.hash.startsWith('#/player'); } catch { return false; } };
      setTimeout(() => {
        if (onPlayer()) return;
        whenReady().then(() => {
          if (onPlayer()) { log.info('Stremio streaming server reload skipped: the player is open.'); return; }
          return this_dispatch().then(() => log.info('Stremio streaming server reload requested.'));
        }).catch((e) => log.warn('streaming server reload failed: ' + (e as Error).message));
      }, 1500);
    },
  };

  function this_dispatch(): Promise<void> {
    return whenReady().then(() => {
      const f = fns();
      if (!f.dispatch) throw new Error('core.dispatch is not available');
      return f.dispatch({ action: 'StreamingServer', args: { action: 'Reload' } });
    });
  }
}
