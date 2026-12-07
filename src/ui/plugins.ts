// Plugin runtime (M10): the scoped wrapper from upstream modController.loadPlugin, executed in page
// context with a sourceURL, crash isolation by try/catch. Plus the plugin settings modal (M11).
import { core, h } from './dom';
import { chooseOption, createToast, pushOverlay } from './overlays';
import { prepareSource } from './transpile';
import { span } from '../perf';

const PLUGIN_EXT = '.plugin.js';
const baseName = (fileName: string): string => fileName.split(PLUGIN_EXT)[0];

/** The scoped wrapper text of upstream, with the plugin name as a safely quoted literal. */
function buildScopedScript(fileName: string, source: string): string {
  const base = JSON.stringify(baseName(fileName));
  const nameLit = JSON.stringify(fileName);
  return `
(function() {
    const _playerUnsubs = new Map();
    const _scopedPlayer = {
        on: (event, cb) => {
            const unsub = window.StremioEnhancedAPI.player.on(event, cb);
            let map = _playerUnsubs.get(event);
            if (!map) {
                map = new Map();
                _playerUnsubs.set(event, map);
            }
            map.set(cb, unsub);
            return () => {
                map.delete(cb);
                unsub();
            };
        },
        once: (event, cb) => {
            const unsub = window.StremioEnhancedAPI.player.once(event, (payload) => {
                const pm = _playerUnsubs.get(event);
                if (pm) pm.delete(cb);
                cb(payload);
            });
            let map = _playerUnsubs.get(event);
            if (!map) {
                map = new Map();
                _playerUnsubs.set(event, map);
            }
            map.set(cb, unsub);
            return () => {
                map.delete(cb);
                unsub();
            };
        },
        off: (event, cb) => {
            const map = _playerUnsubs.get(event);
            const unsub = map && map.get(cb);
            if (unsub) {
                map.delete(cb);
                unsub();
            }
        },
        getState: () => window.StremioEnhancedAPI.player.getState()
    };

    const StremioEnhancedAPI = {
        logger: {
            info: (message) => window.StremioEnhancedAPI.info(${base}, message),
            warn: (message) => window.StremioEnhancedAPI.warn(${base}, message),
            error: (message) => window.StremioEnhancedAPI.error(${base}, message)
        },
        getSetting: (key) => window.StremioEnhancedAPI.getSetting(${base}, key),
        saveSetting: (key, value) => window.StremioEnhancedAPI.saveSetting(${base}, key, value),
        registerSettings: (schema) => window.StremioEnhancedAPI.registerSettings(${base}, schema),
        onSettingsSaved: (callback) => window.StremioEnhancedAPI.onSettingsSaved(${base}, callback),

        showAlert: window.StremioEnhancedAPI.showAlert,
        enqueueDownloads: window.StremioEnhancedAPI.enqueueDownloads,
        getDownloads: window.StremioEnhancedAPI.getDownloads,
        retryDownload: window.StremioEnhancedAPI.retryDownload,
        getAllDownloaded: window.StremioEnhancedAPI.getAllDownloaded,
        scanImportable: window.StremioEnhancedAPI.scanImportable,
        importDownloaded: window.StremioEnhancedAPI.importDownloaded,
        getDiskSpace: window.StremioEnhancedAPI.getDiskSpace,
        cancelDownload: window.StremioEnhancedAPI.cancelDownload,
        showDownload: window.StremioEnhancedAPI.showDownload,
        getDownloadsPath: window.StremioEnhancedAPI.getDownloadsPath,
        chooseDownloadFolder: window.StremioEnhancedAPI.chooseDownloadFolder,
        getDownloaded: window.StremioEnhancedAPI.getDownloaded,
        deleteDownloaded: window.StremioEnhancedAPI.deleteDownloaded,
        getLibraryServerUrl: window.StremioEnhancedAPI.getLibraryServerUrl,
        onDownloadProgress: window.StremioEnhancedAPI.onDownloadProgress,
        mpv: window.StremioEnhancedAPI.mpv,
        shell: window.StremioEnhancedAPI.shell,
        player: _scopedPlayer,
        showPrompt: (title, message, defaultValue) => window.StremioEnhancedAPI.showPrompt(${base}, title, message, defaultValue)
    };

    try {
${source}
    } catch (err) {
        console.error('[ModController] Plugin crashed: ' + ${nameLit}, err);
    }
})();
//# sourceURL=enhanced-plugin/${fileName.replace(/[^A-Za-z0-9._-]/g, '_')}
`;
}

export function loadPlugin(fileName: string): void {
  if (document.getElementById(fileName)) return;
  const c = core();
  const mod = c.mods.get(fileName);
  if (!mod || mod.type !== 'plugin' || !mod.source) {
    c.logger('ModController').error('Plugin file not found or empty: ' + fileName);
    return;
  }
  // REG-79: the stored ORIGINAL is what consent showed and what the hash covers; on engines that cannot parse it,
  // the code to run is derived from it here (never stored).
  let code: string;
  const endTranspile = span('plugin:' + fileName + ':prepare');
  try { code = prepareSource(mod.source, mod.sha256).code; endTranspile(); } catch {
    endTranspile();
    c.logger('ModController').error('Plugin ' + fileName + ' needs a newer TV engine (its syntax cannot run here)');
    createToast('pluginEngine-' + fileName, 'This plugin needs a newer TV engine', fileName + ' was not loaded.', 'fail', 6000);
    return;
  }
  const script = document.createElement('script');
  script.id = fileName;
  script.textContent = buildScopedScript(fileName, code);
  const endRun = span('plugin:' + fileName + ':run');
  document.body.appendChild(script);
  endRun();
  if (!c.mods.enabledPlugins().includes(fileName)) c.mods.setPluginEnabled(fileName, true);
  c.logger('ModController').info('Plugin ' + fileName + ' loaded!');
}

export function unloadPlugin(fileName: string): void {
  document.getElementById(fileName)?.remove();
  const c = core();
  c.mods.setPluginEnabled(fileName, false);
  c.logger('ModController').info('Plugin ' + fileName + ' unloaded!');
}

/** M30: on window load, as upstream. */
export function loadEnabledPlugins(): void {
  const c = core();
  for (const fileName of c.mods.enabledPlugins()) {
    const mod = c.mods.get(fileName);
    if (mod && mod.type === 'plugin') loadPlugin(fileName);
  }
}

// ---- plugin settings modal (M11) -------------------------------------------------------------------
interface SchemaItem { key: string; type: 'input' | 'toggle' | 'select'; label: string; description?: string; defaultValue?: unknown; options?: Array<{ label: string; value: unknown }> }

export async function openPluginSettings(fileName: string): Promise<void> {
  const c = core();
  const base = baseName(fileName);
  const schema = c.pluginSettings.getSchema(base) as SchemaItem[] | null;
  if (!schema) { c.logger('ModController').warn('No schema found for ' + base); return; }

  const values: Record<string, unknown> = {};
  const original: Record<string, unknown> = {};
  for (const s of schema) {
    let v: unknown;
    try { v = await c.pluginSettings.get(base, s.key); } catch { v = undefined; }
    if (v === undefined || v === null) v = s.defaultValue;
    values[s.key] = v;
    original[s.key] = v;
  }

  const rows: HTMLElement[] = [];
  const heading = (s: SchemaItem) => h('div', { class: 'enhanced-option-heading' },
    h('div', { class: 'enhanced-option-label', text: s.label }),
    s.description ? h('div', { class: 'enhanced-option-description', text: s.description }) : null);

  for (const s of schema) {
    let control: HTMLElement;
    if (s.type === 'toggle') {
      const on = values[s.key] === true || values[s.key] === 'true';
      control = h('div', {
        class: 'toggle-container-lZfHP plugin-setting-toggle' + (on ? ' checked' : ''),
        tabindex: 0, role: 'switch', attrs: { 'data-key': s.key, 'aria-checked': on ? 'true' : 'false' },
      }, h('div', { class: 'toggle-toOWM' }));
      control.addEventListener('click', () => {
        const next = !control.classList.contains('checked');
        control.classList.toggle('checked', next);
        control.setAttribute('aria-checked', next ? 'true' : 'false');
        values[s.key] = next;
      });
    } else if (s.type === 'input') {
      const input = h('input', {
        class: 'search-input-bAgAh text-input-hnLiz plugin-setting-input etv-input', type: 'text', tabindex: 0,
        placeholder: s.label, attrs: { 'data-key': s.key, autocorrect: 'off', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', size: 1 },
      });
      input.value = values[s.key] === undefined || values[s.key] === null ? '' : String(values[s.key]);
      input.addEventListener('input', () => { values[s.key] = input.value; });
      control = h('label', { class: 'search-bar-k7MXd search-bar-container-p4tSt etv-input-label' }, input);
    } else {
      const opts = s.options || [];
      const labelFor = (v: unknown) => (opts.find((o) => o.value === v) || { label: v === undefined || v === null ? '' : String(v) }).label;
      const val = h('div', { class: 'etv-select-value', text: labelFor(values[s.key]) });
      control = h('div', { class: 'etv-select-btn plugin-setting-select', tabindex: 0, role: 'button', attrs: { 'data-key': s.key, 'aria-haspopup': 'listbox' } }, val);
      control.addEventListener('click', () => {
        void chooseOption<string>({
          title: s.label,
          options: opts.map((o, i) => ({ label: o.label, value: String(i) })),
          selected: String(opts.findIndex((o) => o.value === values[s.key])),
        }).then((idx) => {
          if (idx === undefined) return;
          const o = opts[Number(idx)];
          if (o) { values[s.key] = o.value; val.textContent = o.label; }
        });
      });
    }
    rows.push(h('div', { class: 'enhanced-option' }, heading(s), h('div', { class: 'enhanced-option-content' }, control)));
  }

  let remove: () => void = () => {};
  let closed = false;
  const saveAndClose = () => {
    if (closed) return;
    closed = true;
    for (const s of schema) {
      if (values[s.key] !== original[s.key] && values[s.key] !== undefined) void c.pluginSettings.save(base, s.key, values[s.key]);
    }
    remove();
  };
  const closeBtn = h('div', { class: 'etv-btn etv-btn-primary', tabindex: 0, role: 'button', title: 'Save & Close', id: base.replace(/[^A-Za-z0-9]/g, '') + '-settings-modal-close-btn', on: { click: saveAndClose } }, h('div', { class: 'etv-btn-label', text: 'Close' }));
  const modalId = base.replace(/[^A-Za-z0-9]/g, '') + '-settings-modal';
  const el = h('div', { class: 'etv-modal-backdrop', id: modalId, attrs: { 'data-etv-overlay': 'plugin-settings' } },
    h('div', { class: 'etv-modal etv-modal-wide', role: 'dialog', attrs: { 'aria-modal': 'true', 'aria-label': base + ' Settings' } },
      h('div', { class: 'etv-modal-content' },
        h('div', { class: 'etv-modal-title', text: base + ' Settings' }),
        h('div', { class: 'etv-modal-body etv-modal-body-scroll' }, ...rows),
        h('div', { class: 'etv-modal-buttons' }, closeBtn))));
  remove = pushOverlay({ id: 'plugin-settings', el, cancel: saveAndClose, modal: true, initialFocus: rows[0]?.querySelector<HTMLElement>('[tabindex]') || closeBtn });
}
