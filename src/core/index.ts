// Core contract (SPEC 4.2/4.6). The frontend imports ONLY from this file.
import { EnhancedError } from './types';
import type { EnhancedCore, Platform } from './types';
import { createLogger } from './log';
import { createPrefs, openModStore } from './storage';
import type { ModStore } from './storage';
import { createNet } from './net';
import { createPlatform, installWebOSShim } from './platform';
import { createModManager } from './modManager';
import { createPluginSettings } from './pluginSettings';
import { createStremioBridge, installPagePatches } from './stremio';
import { createUpdater } from './updater';
import { parseMetadata, isNewerVersion } from './meta';
import { makeReadOnlyFacade } from './facade';

export * from './types';
export { EnhancedError };

const log = createLogger('core');

const prefs = createPrefs();
const net = createNet();

let storePromise: Promise<ModStore> | null = null;
const getStore = (): Promise<ModStore> => {
  if (!storePromise) storePromise = openModStore();
  return storePromise;
};

const mods = createModManager({ openStore: getStore, prefs, net });
const pluginSettings = createPluginSettings(
  async () => { await mods.ready(); return getStore(); },
  (plugin) => mods.isInstalled(plugin + '.plugin.js'),
);
mods.setPurgeHook((base) => pluginSettings.purge(base));

let platformInstance: Platform | null = null;
const lazyPlatform = (): Platform => {
  if (!platformInstance) platformInstance = createPlatform();
  return platformInstance;
};

const UI_SCALES = [1, 1.25, 1.5];

function uiScale(): number {
  const v = Number(prefs.get('enhancedtv.uiScale'));
  return UI_SCALES.includes(v) ? v : 1.25;
}

const stremio = createStremioBridge();
const updater = createUpdater(net);

let booted = false;

const core: EnhancedCore = {
  version: { port: '1.3.11', enhanced: '1.3.0', stremioWeb: '6.1.3' },

  /** Synchronous, idempotent. Runs in <head> before Stremio's scripts (SPEC 4.2). */
  boot(): void {
    if (booted) return;
    booted = true;
    installPagePatches();            // history patch, core/services/onCoreEvent traps, React DOM guard
    installWebOSShim();              // window.webOS.service.request over the luna bridge
    lazyPlatform();                  // starts keyboard/pointer/relaunch listeners

    // S07: defaults for the keys that matter on TV (only if unset)
    const defaults: Record<string, string> = {
      enabledPlugins: '[]',
      checkForUpdatesOnStartup: 'true',
      'enhancedtv.uiScale': '1.25',
      'enhancedtv.perfMode': 'true',
    };
    for (const [k, v] of Object.entries(defaults)) {
      if (prefs.get(k) === null) prefs.set(k, v);
    }

    // window.EnhancedTV is a plain, writable object: the UI layer replaces openExternal with its in-app notice (SPEC 9.3);
    // stremio-web's P7/P8 patches call openExternal / uiScale / reapplyScale at use time.
    const win = window as unknown as Record<string, any>;
    const existing = (win.EnhancedTV || {}) as Record<string, unknown>;
    win.EnhancedTV = Object.assign(existing, {
      openExternal: existing.openExternal || ((url: string) => {
        // SPEC 9.3 R-SB1: never launches anything; the UI listens for this event and shows the notice.
        try { window.dispatchEvent(new CustomEvent('etv-external-blocked', { detail: { url: String(url) } })); } catch (e) { log.warn('external blocked event failed'); }
      }),
      uiScale,
      reapplyScale: existing.reapplyScale || (() => { /* replaced by the interfaceScale patch (P8) */ }),
      core: makeReadOnlyFacade(core, prefs),
    });

    mods.ready().catch((e) => log.error('mod store could not be opened: ' + ((e as Error).message || 'unknown')));
  },

  get platform(): Platform { return lazyPlatform(); },
  prefs,
  mods,
  pluginSettings,
  stremio,
  updater,
  net,
  parseMetadata,
  isNewerVersion,
  logger: createLogger,
};

export default core;
