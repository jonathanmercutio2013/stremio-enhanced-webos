// Read-only view of the core for page scripts (window.EnhancedTV.core). See SEC-3 / SEC-17.
import type { EnhancedCore, Prefs } from './types';
import { parseMetadata, isNewerVersion } from './meta';

/** Deep, frozen copy of plain data (SEC-17): page scripts never get a reference into internal caches. */
export function snapshot<T>(v: T): T {
  if (v === undefined || v === null) return v;
  const copy = JSON.parse(JSON.stringify(v));
  const freeze = (o: any): any => { if (o && typeof o === 'object') { Object.keys(o).forEach((k) => freeze(o[k])); Object.freeze(o); } return o; };
  return freeze(copy);
}

/**
 * SEC-3 / SEC-17: what page scripts (and plugins) can reach as window.EnhancedTV.core. It deliberately has NO way to persist or
 * change code: no mods.download/install/applyUpdate/grantConsent/uninstall/setPluginEnabled/setCurrentTheme, no prefs.set,
 * no net, no updater. Every object it hands out is either a new frozen wrapper with fixed methods (platform, stremio,
 * pluginSettings, prefs, mods) or a frozen deep copy of the data (registry, installed mods, schemas, version), so the page
 * cannot mutate or replace anything the core uses internally. The full core stays in module scope and reaches the UI by import.
 */
export function makeReadOnlyFacade(core: EnhancedCore, prefs: Prefs) {
  const m = core.mods;
  const plat = core.platform;
  return Object.freeze({
    version: snapshot(core.version),
    platform: Object.freeze({
      get isWebOS() { return plat.isWebOS; },
      get chromiumMajor() { return plat.chromiumMajor; },
    }),
    stremio: Object.freeze({
      whenReady: () => core.stremio.whenReady(),
      getState: (model: string) => core.stremio.getState(model).then(snapshot),
      encodeStream: (stream: object) => core.stremio.encodeStream(JSON.parse(JSON.stringify(stream))),
    }),
    pluginSettings: Object.freeze({
      get: (p: string, k: string) => core.pluginSettings.get(p, k).then(snapshot),
      getAll: (p: string) => core.pluginSettings.getAll(p).then(snapshot),
      getSchema: (p: string) => snapshot(core.pluginSettings.getSchema(p)),
    }),
    prefs: Object.freeze({ get: (k: string) => prefs.get(k), getBool: (k: string, d: boolean) => prefs.getBool(k, d) }),
    mods: Object.freeze({
      ready: () => m.ready(),
      list: (t: 'plugin' | 'theme') => snapshot(m.list(t)),
      get: (f: string) => snapshot(m.get(f)),
      isInstalled: (f: string) => m.isInstalled(f),
      fetchRegistry: (force?: boolean) => m.fetchRegistry(force).then(snapshot),
      enabledPlugins: () => snapshot(m.enabledPlugins()),
      currentTheme: () => m.currentTheme(),
    }),
    parseMetadata: (text: string) => snapshot(parseMetadata(text)),
    isNewerVersion: (a: string, b: string) => isNewerVersion(a, b),
  });
}
