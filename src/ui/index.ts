// UI entry points called from src/entry.ts (SPEC 4.2):
//   installEarly(core): synchronous, before Stremio's scripts: styles, root classes, the plugin API, keys.
//   start(core): on DOMContentLoaded: awaits core.mods.ready(), applies the theme, wires routes.
//   Plugins load on window load, as upstream.
import type { EnhancedCore } from '../core';
import { h, setCore } from './dom';
import { installApi } from './api';
import { installApiPolyfills } from './transpile';
import { installKeys } from './keys';
import { installLifecycle } from './lifecycle';
import { installPlayer } from './player';
import { installStreamInfo } from './streaminfo';
import { installTrailer } from './trailer';
import { installCodecFilter } from './codecfilter';
import { installImageSizeCap } from './imgsize';
import { installTvPick } from './tvpick';
import { installFicha } from './ficha';
import { installSettings } from './settings';
import { applyUserTheme } from './theme';
import { loadEnabledPlugins } from './plugins';
import { installSandbox, routeExternal } from './sandbox';
import { checkForUpdates, installDeepLinks } from './update';
import { checkModUpdates } from './settings';
import { flag, mark, span, timed } from '../perf';
import { NOGAP_CSS, TV_CSS, TV_STYLE_ID } from './styles';

function applyRootClasses(core: EnhancedCore): void {
  const cl = document.documentElement.classList;
  cl.add('etv-tv');
  cl.toggle('etv-perf', core.prefs.getBool('enhancedtv.perfMode', true));
}

/** S07: default settings that are meaningful on TV (SPEC 4.5). */
function initializeUserSettings(core: EnhancedCore): void {
  const defaults: Record<string, string> = {
    enabledPlugins: '[]',
    checkForUpdatesOnStartup: 'true',
    'enhancedtv.uiScale': '1.25',
    'enhancedtv.perfMode': 'true',
  };
  for (const [k, v] of Object.entries(defaults)) {
    if (core.prefs.get(k) === null) core.prefs.set(k, v);
  }
}

function overrideOpenExternal(): void {
  const w = window as any;
  const fn = (url: unknown) => { routeExternal(String(url)); return Promise.resolve(); };
  try {
    if (!w.EnhancedTV) w.EnhancedTV = {};
    w.EnhancedTV.openExternal = fn;
  } catch {
    try { Object.defineProperty(w, 'EnhancedTV', { value: { ...(w.EnhancedTV || {}), openExternal: fn }, configurable: true }); } catch { /* ignore */ }
  }
}

export function installEarly(core: EnhancedCore): void {
  setCore(core);
  installSandbox();
  installImageSizeCap(); // beta.25: TMDB 'original' images asked at w1280 (webOS draws 1920x1080 at most)
  installApiPolyfills();
  if (!document.getElementById(TV_STYLE_ID)) {
    (document.head || document.documentElement).appendChild(h('style', { id: TV_STYLE_ID, text: TV_CSS + NOGAP_CSS }));
  }
  applyRootClasses(core);
  installApi();
  overrideOpenExternal();
  installKeys();
  installLifecycle();
  core.prefs.onChange((key) => { if (key === 'enhancedtv.perfMode') applyRootClasses(core); });
}

export async function start(core: EnhancedCore): Promise<void> {
  const log = core.logger('ui');
  mark('ui-start');
  const endMods = span('mod-store-ready');
  try {
    await core.mods.ready();
  } catch (e) {
    log.error('Mod storage failed to open: ' + e);
  }
  endMods();
  initializeUserSettings(core);
  if (!flag('noThemes')) { try { timed('theme-apply', () => applyUserTheme()); } catch (e) { log.error('Theme failed: ' + e); } }
  timed('install-settings', () => installSettings());
  timed('install-player', () => installPlayer());
  timed('install-stream-info', () => installStreamInfo());
  timed('install-trailer', () => installTrailer());
  timed('install-codec-filter', () => installCodecFilter());
  timed('install-tv-pick', () => installTvPick());
  timed('install-ficha', () => installFicha());
  installDeepLinks();

  const onLoad = () => {
    if (!flag('noPlugins')) { try { timed('plugins-load', () => loadEnabledPlugins()); } catch (e) { log.error('Loading plugins failed: ' + e); } }
    // F10: reload the streaming server connection 1.5 s after load, as upstream.
    // Not while the player route is open: a reload puts streamingServer.settings in 'Loading', and Stremio's player
    // only starts its video when it is not Loading at the moment its load effect runs.
    setTimeout(() => { if (location.hash.startsWith('#/player')) return; try { core.stremio.reloadStreamingServer(); } catch { /* core not ready */ } }, 1500);
    if (core.prefs.getBool('checkForUpdatesOnStartup', true) && !flag('noStartupUpdateChecks')) {
      setTimeout(() => { if (!location.hash.startsWith('#/player')) { const end = span('update-check:enhanced'); void checkForUpdates(false).finally(end); } }, 6000);
      // The startup check is the only unprompted fetch of plugin/theme update URLs, and only when the user enabled it.
      setTimeout(() => { if (!location.hash.startsWith('#/player')) { const end = span('update-check:mods'); void checkModUpdates(false).finally(end); } }, 12000);
    }
  };
  if (document.readyState === 'complete') onLoad();
  else window.addEventListener('load', onLoad, { once: true });
}
