// window.StremioEnhancedAPI (SPEC 4.7): the flat object with exactly upstream's keys. Impossible
// features resolve or reject as the parity matrix says and never throw synchronously.
import { core, fileBase } from './dom';
import { showAlertDialog, showPromptDialog } from './overlays';
import { applyTheme } from './theme';
import {
  collectStats, mpvGetProperty, pluginMpv, pluginPlayer, setAspectRatio, getAspectRatio,
} from './player';

const NO_DL = 'Downloads are not available on webOS';
const rejectDl = (): Promise<never> => Promise.reject(new Error(NO_DL));

const BACKEND_INFO = { available: false, backend: 'webos-html5', description: 'Stremio Enhanced TV uses the TV media pipeline (WebOsVideo) instead of libmpv.' };

function pluginLog(level: 'info' | 'warn' | 'error', plugin: string, message: unknown): void {
  const prefix = '[plugin:' + String(plugin) + ']';
  const text = typeof message === 'string' ? message : String(message);
  if (level === 'info') console.info(prefix, text);
  else if (level === 'warn') console.warn(prefix, text);
  else console.error(prefix, text);
}

export function buildApi(): Record<string, unknown> {
  const c = () => core();
  const api: Record<string, unknown> = {
    // logging (M14)
    info: (plugin: string, message: unknown) => pluginLog('info', plugin, message),
    warn: (plugin: string, message: unknown) => pluginLog('warn', plugin, message),
    error: (plugin: string, message: unknown) => pluginLog('error', plugin, message),

    // plugin settings (M11)
    getSetting: (plugin: string, key: string) => c().pluginSettings.get(plugin, key),
    getSettings: (plugin: string) => c().pluginSettings.getAll(plugin),
    saveSetting: (plugin: string, key: string, value: unknown) => c().pluginSettings.save(plugin, key, value),
    registerSettings: async (plugin: string, schema: unknown) => {
      let r: true;
      try {
        r = await c().pluginSettings.registerSchema(plugin, schema);
      } catch (e) {
        c().logger('settingsAPI').error('Invalid plugin options schema provided by ' + plugin + '. Registration failed.');
        throw e;
      }
      const btn = document.getElementById(plugin + '.plugin.js-settings');
      if (btn) btn.style.display = 'flex';
      return r;
    },
    getRegisteredSettings: (plugin: string) => Promise.resolve(c().pluginSettings.getSchema(plugin)),
    clearRegisteredSettings: (plugin: string) => Promise.resolve(c().pluginSettings.clearSchema(plugin)),
    onSettingsSaved: (plugin: string, cb: (s: any) => void) => {
      if (typeof cb === 'function') c().pluginSettings.onSaved(plugin, cb);
    },

    // dialogs (M12, M13)
    showAlert: (alertType: string, title: string, message: string, buttons: string[]) => showAlertDialog(alertType, title, message, buttons),
    showPrompt: (promptId: string, title: string, message: string, defaultValue = '') => showPromptDialog(promptId, title, message, defaultValue),

    // themes
    applyTheme: (theme: string) => applyTheme(String(theme)),

    // hardware acceleration (F12): always on, resolves true
    setHardwareAcceleration: (_enabled: boolean) => Promise.resolve(true),
    getHardwareAcceleration: () => Promise.resolve(true),

    // external player (P13)
    launchExternalPlayer: () => Promise.resolve({ success: false, error: 'External players are not available on webOS' }),
    getExternalPlayerPaths: () => Promise.resolve({ vlc: null, mpv: null, potplayer: null }),

    // embedded mpv (P01/P04/P06/P07/P08): not available, clean stubs
    isAvailable: () => false,
    getBackendInfo: () => Promise.resolve({ ...BACKEND_INFO }),
    command: (...args: unknown[]) => { if (typeof args[0] === 'string') pluginMpv.command(args[0], ...args.slice(1)); },
    setProperty: (prop: string, value: unknown) => pluginMpv.set(prop, value),
    getProperty: (prop: string) => mpvGetProperty(prop),
    stop: () => pluginMpv.command('stop'),
    getPlaybackStats: () => Promise.resolve(collectStats()),
    getChapters: () => Promise.resolve([]),
    getPlayerPrefs: () => Promise.resolve({ thumbnailPreview: false, chapterMarkers: false, shaderPreset: 'off', shaderPresets: [], frameInterpolation: false, aspectRatio: getAspectRatio() }),
    setShaderPreset: (_id: string) => Promise.resolve({ success: false, preset: 'off', shaderPresets: [], error: 'Shaders are not available on webOS' }),
    setThumbnailPreview: (_enabled: boolean) => Promise.resolve(false),
    setChapterMarkers: (_enabled: boolean) => Promise.resolve(false),
    setFrameInterpolation: (_enabled: boolean) => Promise.resolve(false),
    setAspectRatio: (ratio: string) => Promise.resolve(setAspectRatio(String(ratio), false)),
    requestThumbnail: (_time: number, _maxWidth?: number) => { /* no thumbnails on webOS */ },
    onChaptersUpdated: (_cb: unknown) => () => {},
    onThumbnailReady: (_cb: unknown) => () => {},

    // mpv / shell / player objects (M15-M19)
    mpv: pluginMpv,
    shell: {
      setShaderPreset: (_id: string) => Promise.resolve(false),
      getPlaybackStats: () => Promise.resolve(collectStats()),
      requestThumbnail: (_time: number, _maxWidth?: number) => Promise.resolve(null),
    },
    player: pluginPlayer,

    // downloads (M20): all 15 exist and reject; onDownloadProgress is a no-op
    enqueueDownloads: rejectDl,
    getDownloads: rejectDl,
    retryDownload: rejectDl,
    getAllDownloaded: rejectDl,
    scanImportable: rejectDl,
    importDownloaded: rejectDl,
    getDiskSpace: rejectDl,
    getDownloaded: rejectDl,
    deleteDownloaded: rejectDl,
    getLibraryServerUrl: rejectDl,
    chooseDownloadFolder: rejectDl,
    cancelDownload: rejectDl,
    showDownload: rejectDl,
    getDownloadsPath: rejectDl,
    onDownloadProgress: (_cb: unknown) => { /* no downloads on webOS */ },
  };
  void fileBase;
  return api;
}

export function installApi(): void {
  Object.defineProperty(window, 'StremioEnhancedAPI', { value: buildApi(), writable: true, configurable: true, enumerable: true });
}
