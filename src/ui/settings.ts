// Enhanced pages injected into Stremio Web's settings (S01, S02, S03, M01-M09, M22-M28, TV page).
// Ported from upstream settingsInjector/settingsBuilder/components with the same selectors and classes,
// rebuilt with text-only DOM construction. Native-looking classes are copied from Stremio's own elements.
import type { InstalledMod, RegistryEntry, UpdateInfo } from '../core';
import {
  ICON_PATHS, NARROW_LIST_ICON, ONE_COLUMN_ICON, TWO_COLUMNS_ICON, WIDE_LIST_ICON, core, fileBase, h, icon24, iconPlugin,
  activeEl, replaceKids, staticHtml, waitForElm,
} from './dom';
import { chooseOption, createToast, showPromptDialog, viewImage } from './overlays';
import { applyTheme } from './theme';
import { loadPlugin, openPluginSettings, unloadPlugin } from './plugins';
import {
  confirmRemove, errorMessage, installFromUrlPrompt, installWithConsent, removeMod,
  REGISTRY_REPO_URL, runUpdate,
} from './modsui';
import { checkForUpdates } from './update';
import { showExternalNotice } from './external';
import { ASPECTS, aspectLabel, GEMINI_KEY, getAspectRatio, setAspectRatio, SUB_FORCED_KEY, SUB_LANGS_KEY, SUB_NO_SDH_KEY } from './player';
import { confirmClose } from './lifecycle';
import { CLOUD_TOKEN_KEY, CLOUD_URL_KEY, cloudBase, cloudCheck } from './cloud';
import { SETTINGS_CSS, SETTINGS_STYLE_ID } from './styles';

export const ENHANCED_ROUTE = '#/settings/enhanced';
const SEL = {
  SETTINGS_CONTENT: '[class*="settings-content-"]',
  NAV_MENU: '[class*="settings-content-"] > nav',
  NAV_GROUP: '[class*="settings-content-"] > nav > div[class*="group-"]',
  SETTINGS_PANE: '[class*="settings-content-"] > [class*="pane-"]',
  SETTINGS_PAGE_CONTAINER: '[class*="settings-content-"] > [class*="pane-"] > [class*="page-container-"]',
  SETTINGS_PAGE: '[class*="settings-content-"] > [class*="pane-"] > [class*="page-container-"] > [class*="page-"]',
  SETTINGS_GROUP: '[class*="page-container-"] > [class*="page-"] > section[class*="group-"]',
} as const;
const LIST_LAYOUT_CATEGORIES = new Set(['themes', 'plugins', 'marketplace']);
const PAGE_IDS = ['themes', 'plugins', 'marketplace', 'player', 'about', 'tv'] as const;

// ---- IMPOSSIBLE rows shown disabled with their reason (SPEC section 2) ------------------------------
interface DisabledRow { id: string; label: string; description?: string; reason: string }
const DISABLED_PLAYER: DisabledRow[] = [
  { id: 'P06', label: 'Thumbnail Preview (ThumbFast)', description: 'Show frame preview thumbnails when hovering or scrubbing the seek bar.', reason: 'Frames come from a second libmpv instance. On webOS the decoded video sits on a hardware plane and a second decoder would compete with playback. Stremio keeps its seek-bar time tooltip.' },
  { id: 'P07', label: 'Chapter Markers on Seek Bar', description: 'Chapter ticks, chapter titles and Alt+Left / Alt+Right chapter skipping.', reason: 'Neither the HTML5 media API nor the luna media calls used by the TV player expose container chapters.' },
  { id: 'P08', label: 'Frame Interpolation (Smooth Motion)', description: 'Blend intermediate frames using mpv temporal interpolation.', reason: 'Motion smoothing is the TV\'s own picture setting (TruMotion), which apps cannot control.' },
  { id: 'P04', label: 'Upscaling & GLSL Shaders (Anime4K, FSRCNNX, ArtCNN, CAS)', description: 'Real-time upscalers and a shader menu.', reason: 'Shaders need mpv\'s GPU render pipeline. webOS composites video on a hardware plane that page WebGL cannot post-process.' },
];
const DISABLED_ABOUT: DisabledRow[] = [
  { id: 'D01', label: 'Discord Rich Presence', reason: 'Discord RPC talks to a local Discord client on the same machine. There is no Discord desktop client on webOS.' },
  { id: 'F15', label: 'Close to system tray', description: 'Minimize to the tray instead of exiting.', reason: 'There is no system tray on webOS. Home suspends the app and the launcher resumes it.' },
  { id: 'F09', label: 'Kill Stremio Service on exit', reason: 'There is no local Stremio Service process on the TV.' },
  { id: 'F13', label: 'Window transparency and custom title bar', reason: 'The app is a fullscreen surface with no window manager and nothing behind it.' },
  { id: 'F12', label: 'Hardware acceleration', description: 'GPU backend, ANGLE and HEVC flags.', reason: 'The app cannot configure the TV GPU. Decoding always runs on the TV hardware pipeline (always on).' },
  { id: 'P13', label: 'External player (VLC, MPV, PotPlayer)', reason: 'There are no third-party player executables on webOS, and no system player that accepts a URL plus subtitles plus start time.' },
  { id: 'F06', label: 'Stremio Service install', description: 'Detect, download and install Stremio Service.', reason: 'Apps cannot install native packages or run executables on webOS. Use a LAN streaming server instead (TV page).' },
  { id: 'F07', label: 'server.js mode (FFmpeg download, start, logs)', reason: 'server.js cannot be redistributed, there is no FFmpeg for the TV SoC and no long-lived Node process.' },
  { id: 'F08', label: 'server.js update check', reason: 'There is no local server.js. Stremio Settings already shows the LAN server version.' },
  { id: 'F11', label: 'Chromium switches (PNA, connection limit, QUIC, DNS)', reason: 'WAM accepts no command-line switches. LAN streaming-server requests are verified on the TV (checklist T9).' },
  { id: 'F14', label: 'Window size and position memory', reason: 'The app is always 1920x1080 fullscreen.' },
  { id: 'F23', label: 'Download and run update installer', reason: 'A web app cannot install an IPK. Updates come through Homebrew Channel (or ares-install from a PC).' },
  { id: 'M17', label: 'Plugin API: shell.setShaderPreset', reason: 'No shaders on webOS (P04). It resolves false.' },
  { id: 'M19', label: 'Plugin API: shell.requestThumbnail', reason: 'No thumbnails on webOS (P06). It resolves null.' },
  { id: 'M20', label: 'Plugin API: downloads (15 functions)', reason: 'No user filesystem, folder picker, disk-space API or local library server for web apps. All 15 functions exist and reject with "Downloads are not available on webOS".' },
];

const KEY_LEGEND: Array<[string, string]> = [
  ['Arrows', 'Move focus. In the player with controls hidden: Left/Right seek, Up/Down show the controls.'],
  ['OK', 'Activate. In the player with controls hidden: play / pause.'],
  ['Back', 'Close the open dialog or menu, leave the player, go back, then the Leave prompt on the Board (the app stays ready in the background).'],
  ['Play / Pause', 'Play / pause (player).'],
  ['Stop', 'Leave the player.'],
  ['Fast-forward / Rewind', 'Seek forward / backward (player).'],
  ['Red', 'Enhanced player panel: aspect ratio, secondary subtitles, stats (player).'],
  ['Green', 'Subtitles menu (player).'],
  ['Yellow', 'Audio menu (player).'],
  ['Blue', 'Stats for Nerds (player).'],
  ['Channel + / -', 'Page up / down in long lists.'],
  ['0 - 9', 'Stremio shortcuts (1-6 open the main tabs, 0 opens search).'],
];

// ---- small builders ----------------------------------------------------------------------------------
const classOf = (el: Element | null | undefined): string => el?.getAttribute('class') ?? '';

function selectedClass(): string {
  for (const item of Array.from(document.querySelectorAll(SEL.NAV_MENU + ' a'))) {
    const found = Array.from(item.classList).find((c) => c.startsWith('selected-'));
    if (found) return found;
  }
  return 'selected-S7SeK';
}

function toggleEl(id: string, checked: boolean, onChange: (v: boolean) => void, label: string): HTMLElement {
  const el = h('div', {
    id, class: 'toggle-container-lZfHP button-container-zVLH6' + (checked ? ' checked' : ''), tabindex: 0, role: 'switch',
    title: label, attrs: { 'aria-checked': checked ? 'true' : 'false' }, style: 'outline: none; cursor: pointer;',
  }, h('div', { class: 'toggle-toOWM' }));
  el.addEventListener('click', () => {
    const next = !el.classList.contains('checked');
    el.classList.toggle('checked', next);
    el.setAttribute('aria-checked', next ? 'true' : 'false');
    onChange(next);
  });
  return el;
}

function optionRow(label: string, description: string | null, control: Node | null, extraClass = ''): HTMLElement {
  return h('div', { class: 'enhanced-option' + (extraClass ? ' ' + extraClass : '') },
    h('div', { class: 'enhanced-option-heading' },
      h('div', { class: 'enhanced-option-label', text: label }),
      description ? h('div', { class: 'enhanced-option-description', text: description }) : null),
    control ? h('div', { class: 'enhanced-option-content' }, control) : null);
}

function buttonEl(id: string, label: string, onClick: () => void): HTMLElement {
  return h('div', { id, class: 'enhanced-button button-container-zVLH6 button', tabindex: 0, role: 'button', title: label, text: label, on: { click: onClick } });
}

function disabledRow(row: DisabledRow): HTMLElement {
  const toggle = h('div', { class: 'toggle-container-lZfHP button-container-zVLH6', attrs: { 'aria-checked': 'false', 'aria-disabled': 'true' }, role: 'switch' }, h('div', { class: 'toggle-toOWM' }));
  const el = h('div', {
    class: 'enhanced-option etv-disabled', tabindex: 0, role: 'button', attrs: { 'aria-disabled': 'true', 'data-parity-id': row.id },
    on: { click: () => createToast('etv-unavailable', 'Not available on TV', row.reason, 'info', 6000) },
  },
  h('div', { class: 'enhanced-option-heading' },
    h('div', { class: 'enhanced-option-label', text: row.label }),
    row.description ? h('div', { class: 'enhanced-option-description', text: row.description }) : null,
    h('div', { class: 'enhanced-option-reason', text: 'Not available on TV (' + row.id + '): ' + row.reason })),
  h('div', { class: 'enhanced-option-content' }, toggle));
  return el;
}

function legendEl(): HTMLElement {
  const grid = h('div', { class: 'etv-legend' });
  for (const [k, v] of KEY_LEGEND) {
    grid.appendChild(h('div', { class: 'etv-legend-k', text: k }));
    grid.appendChild(h('div', { class: 'etv-legend-v', text: v }));
  }
  return grid;
}

function subTitle(text: string): HTMLElement { return h('div', { class: 'enhanced-subsection-title', text }); }

// ---- list layout (M28) -------------------------------------------------------------------------------
const COLUMNS_KEY = 'enhanced_list_columns';
const WIDTH_KEY = 'enhanced_list_width';
const listColumns = (): '1' | '2' => (core().prefs.get(COLUMNS_KEY) === '1' ? '1' : '2');
const listWidth = (): 'narrow' | 'wide' => (core().prefs.get(WIDTH_KEY) === 'wide' ? 'wide' : 'narrow');

function syncListLayoutUI(activeCategory?: string): void {
  const page = document.getElementById('enhanced');
  page?.setAttribute('data-list-columns', listColumns());
  const current = activeCategory ?? page?.getAttribute('data-show') ?? '';
  document.querySelector('.enhanced-page-container')?.classList.toggle('enhanced-wide-layout', listWidth() === 'wide' && LIST_LAYOUT_CATEGORIES.has(current));
  const cols = listColumns(), wide = listWidth() === 'wide';
  for (const btn of Array.from(document.querySelectorAll<HTMLElement>('.enhanced-columns-toggle-btn'))) {
    replaceKids(btn, staticHtml(cols === '2' ? TWO_COLUMNS_ICON : ONE_COLUMN_ICON));
    const label = cols === '2' ? 'Switch to 1 column' : 'Switch to 2 columns';
    btn.title = label; btn.setAttribute('aria-label', label); btn.setAttribute('aria-pressed', cols === '1' ? 'true' : 'false');
    btn.classList.toggle('active', cols === '1');
  }
  for (const btn of Array.from(document.querySelectorAll<HTMLElement>('.enhanced-width-toggle-btn'))) {
    replaceKids(btn, staticHtml(wide ? NARROW_LIST_ICON : WIDE_LIST_ICON));
    const label = wide ? 'Switch to narrow list' : 'Switch to wide list';
    btn.title = label; btn.setAttribute('aria-label', label); btn.setAttribute('aria-pressed', wide ? 'true' : 'false');
    btn.classList.toggle('active', wide);
  }
}

function layoutControls(sectionKey: string): HTMLElement {
  const columnsBtn = h('div', { id: 'enhanced-' + sectionKey + '-columns-btn', class: 'enhanced-button button-container-zVLH6 button enhanced-columns-toggle-btn enhanced-icon-button', tabindex: 0, role: 'button' });
  columnsBtn.addEventListener('click', () => { core().prefs.set(COLUMNS_KEY, listColumns() === '2' ? '1' : '2'); syncListLayoutUI(); });
  const widthBtn = h('div', { id: 'enhanced-' + sectionKey + '-width-btn', class: 'enhanced-button button-container-zVLH6 button enhanced-width-toggle-btn enhanced-icon-button', tabindex: 0, role: 'button' });
  widthBtn.addEventListener('click', () => { core().prefs.set(WIDTH_KEY, listWidth() === 'wide' ? 'narrow' : 'wide'); syncListLayoutUI(); });
  return h('div', { class: 'enhanced-layout-controls' }, columnsBtn, widthBtn);
}

// ---- themes (M01-M05) --------------------------------------------------------------------------------
function modInfo(meta: { name: string; version: string; description: string; author: string }): HTMLElement {
  return h('div', { class: 'info-container-AdMB6' },
    h('div', { class: 'name-container-qIAg8', title: meta.name, text: meta.name }),
    h('div', { class: 'version-container-zdPyN', title: meta.version, text: meta.version }),
    h('div', { class: 'description-container-v7Jhe' },
      h('b', { text: 'Description:' }), ' ' + meta.description, h('br'), h('b', { text: 'Author:' }), ' ' + meta.author));
}

const updateCache = new Map<string, UpdateInfo | null>();
/** Shows the Update button from an earlier explicit check. It never fetches (SEC-8). */
function wireUpdate(mod: InstalledMod, btn: HTMLElement): void {
  const key = mod.fileName + '@' + mod.sha256;
  const u = updateCache.get(key) ?? null;
  if (!u) return;
  btn.style.display = 'flex';
  btn.addEventListener('click', () => { void runUpdate(u, mod.type).then((m) => { if (m) { updateCache.delete(key); renderLists(); } }); });
}

let checkingUpdates = false;
/**
 * Explicit update check for every installed plugin and theme (the only code path that fetches a mod's updateUrl).
 * Called by the "Check for updates" buttons and by the startup check when the user enabled it.
 */
export async function checkModUpdates(toast = true): Promise<number> {
  if (checkingUpdates) return 0;
  checkingUpdates = true;
  const c = core();
  let found = 0;
  try {
    for (const mod of [...c.mods.list('plugin'), ...c.mods.list('theme')]) {
      const key = mod.fileName + '@' + mod.sha256;
      try {
        const u = await c.mods.checkUpdate(mod.fileName, { userInitiated: toast });
        updateCache.set(key, u);
        if (u) found++;
      } catch { updateCache.set(key, null); }
    }
  } finally { checkingUpdates = false; }
  renderLists();
  if (toast) createToast('modUpdatesChecked', 'Update check finished', found ? found + ' update(s) available' : 'No plugin or theme updates', 'info', 3500);
  return found;
}

function removeBtn(mod: InstalledMod): HTMLElement {
  return h('div', {
    id: mod.fileName + '-remove', class: 'etv-act etv-act-repo button-container-zVLH6', tabindex: 0, role: 'button', title: 'Remove',
    on: { click: () => { void confirmRemove(mod.fileName, mod.meta.name).then((ok) => { if (ok) void removeMod(mod.fileName).then(() => { renderLists(); }); }); } },
  }, h('div', { class: 'label-OnWh2', text: 'Remove' }));
}

function themeItem(mod: InstalledMod): HTMLElement {
  const applied = core().mods.currentTheme() === mod.fileName;
  const btn = h('div', {
    id: mod.fileName, tabindex: 0, role: 'button',
    class: 'etv-act ' + (applied ? 'uninstall-button-container-oV4Yo disabled' : 'install-button-container-yfcq5') + ' button-container-zVLH6',
    on: { click: () => { if (!btn.classList.contains('disabled')) void applyTheme(mod.fileName).then(renderLists); } },
  }, h('div', { class: 'label-OnWh2', text: applied ? 'Applied' : 'Apply' }));
  const update = h('div', { id: mod.fileName + '-update', class: 'etv-act etv-act-update button-container-zVLH6', tabindex: 0, role: 'button', title: 'Update', style: 'display: none;' }, h('div', { class: 'label-OnWh2', text: 'Update' }));
  wireUpdate(mod, update);
  const box = h('div', { name: mod.fileName + '-box' },
    h('div', { class: 'addon-whmdO animation-fade-in addon-container-lC5KN button-container-zVLH6', style: 'margin-bottom: 1rem;' },
      modInfo(mod.meta),
      h('div', { class: 'buttons-container-g0xXr', style: 'width: auto;' }, h('div', { class: 'action-buttons-container-xMVmz' }, btn, update, removeBtn(mod)))));
  return box;
}

function defaultThemeRow(): HTMLElement {
  const applied = core().mods.currentTheme() === 'Default';
  const btn = h('div', {
    id: 'Default', title: 'Default', tabindex: 0, role: 'button',
    class: 'button button-container-zVLH6 etv-act ' + (applied ? 'disabled' : 'install-button-container-yfcq5'),
    on: { click: () => { if (!btn.classList.contains('disabled')) void applyTheme('Default').then(renderLists); } },
    text: applied ? 'Applied' : 'Apply',
  });
  return optionRow('Default', null, btn);
}

function renderThemes(): void {
  const list = document.getElementById('enhanced-themes-list');
  if (!list) return;
  replaceKids(list, defaultThemeRow());
  for (const mod of core().mods.list('theme')) {
    if (mod.meta.name.toLowerCase() === 'default') continue;
    list.appendChild(themeItem(mod));
  }
  syncListLayoutUI();
}

// ---- plugins (M06-M09) ------------------------------------------------------------------------------
const GEAR_PATH = 'M464 250C464 247.333 463 245 461 243L455 240L429 236L426 234L424 231L423 222V218L425 216L448 203L453 198V190L449 179C448.333 177 446.667 175.333 444 174C442 172.667 439.667 172.333 437 173L412 178L408 177L406 175L401 167C400.404 165.878 400.18 164.595 400.359 163.337C400.539 162.079 401.114 160.91 402 160L419 141L421 134C421.667 131.333 421 129 419 127L412 118C410.409 115.878 408.04 114.475 405.414 114.1C402.789 113.725 400.122 114.409 398 116L376 129C375.065 129.916 373.809 130.429 372.5 130.429C371.191 130.429 369.935 129.916 369 129L362 122L360 120V116L369 91.9998C370.096 89.7279 370.292 87.1258 369.551 84.7151C368.809 82.3043 367.183 80.2628 365 78.9998L355 72.9998C353 70.9998 350.667 70.6665 348 71.9998C345.333 72.6665 343 73.9998 341 75.9998L325 95.9998L323 97.9998H319L310 93.9998L307 91.9998L306 88.9998V62.9998C306.667 60.3332 306 57.9998 304 55.9998C302.667 53.3332 300.667 51.9998 298 51.9998L286 49.9998C284 49.3332 281.667 49.6665 279 50.9998L275 56.9998L266 81.9998L264 84.9998H251C249.667 85.6665 248.667 85.3332 248 83.9998L246 81.9998L237 56.9998C237 54.9998 235.667 52.9998 233 50.9998L226 49.9998L214 51.9998C211.333 51.9998 209.333 53.3332 208 55.9998C206 57.9998 205.333 60.3332 206 62.9998V88.9998L205 91.9998L202 93.9998L193 97.9998C190.333 98.6665 188.333 97.9998 187 95.9998L170 75.9998C169.333 73.9998 167.333 72.6665 164 71.9998C162 71.3332 159.667 71.6665 157 72.9998L147 78.9998L142 83.9998V91.9998L152 116V119C152 121 151.333 122 150 122L143 128C142.606 128.525 142.113 128.968 141.548 129.302C140.983 129.637 140.357 129.857 139.707 129.95C139.057 130.042 138.395 130.006 137.759 129.843C137.123 129.68 136.525 129.394 136 129L114 115L107 114L100 117L93.0001 126C91.1679 127.869 90.1416 130.382 90.1416 133C90.1416 135.617 91.1679 138.131 93.0001 140L111 160L112 163L111 166L106 175L104 177H100L75.0001 173C72.612 172.335 70.0619 172.58 67.8446 173.689C65.6273 174.797 63.9008 176.69 63.0001 179L59.0001 190V197C60.3335 200.333 62.0001 202.333 64.0001 203L87.0001 216L89.0001 218V223L87.0001 231L86.0001 234L83.0001 236L57.0001 240C54.5249 240.249 52.2312 241.411 50.5671 243.26C48.9029 245.109 47.9877 247.512 48.0001 250V262C47.9877 264.488 48.9029 266.89 50.5671 268.74C52.2312 270.589 54.5249 271.751 57.0001 272L83.0001 276L86.0001 278L87.0001 281L89.0001 290V294L87.0001 296L64.0001 309L59.0001 314V322L63.0001 333C63.6668 335 65.3335 336.667 68.0001 338C70.0001 339.333 72.3335 339.667 75.0001 339L100 334L104 335L106 337L111 345C111.733 346.02 112.127 347.244 112.127 348.5C112.127 349.756 111.733 350.98 111 352L94.0001 372C92.306 373.689 91.2736 375.929 91.0901 378.314C90.9066 380.7 91.5843 383.072 93.0001 385L100 394C101.591 396.122 103.96 397.524 106.586 397.899C109.211 398.274 111.878 397.591 114 396L136 383C137.061 382.204 138.394 381.863 139.707 382.05C141.02 382.238 142.204 382.939 143 384L150 390C151.333 390.667 152 391.667 152 393V396L143 420C141.904 422.272 141.708 424.874 142.45 427.285C143.191 429.695 144.817 431.737 147 433L157 439C158.111 439.739 159.359 440.248 160.67 440.497C161.98 440.746 163.328 440.73 164.632 440.451C165.937 440.171 167.173 439.633 168.266 438.869C169.36 438.105 170.289 437.129 171 436L187 416L192 414L202 418L205 420L206 423V449C205.333 451.667 206 454 208 456C209.333 458.667 211.333 460 214 460L226 462C228.34 462.158 230.67 461.565 232.649 460.305C234.628 459.046 236.153 457.187 237 455L246 430L248 428C249.333 426.667 250.333 426.333 251 427H261L264 428L266 430L275 455C275.667 457 277 458.667 279 460C280.333 462 282.333 462.667 285 462H287L298 460C301.333 459.333 303.333 458 304 456C306 454 307 451.667 307 449L306 423L307 420L310 418L319 415C322.333 414.333 324.333 414.667 325 416L342 436C343.418 438.012 345.528 439.431 347.927 439.985C350.325 440.538 352.844 440.188 355 439L365 433L370 428V420L360 396V393L362 390L369 384L373 382L376 383L398 396C400.667 398 403 398.667 405 398C407.667 398 410 396.667 412 394L419 385C421 383.667 422 381.667 422 379C422 376.333 421 374 419 372L402 352L400 349L401 345L406 337L409 335L412 334L437 339C438.246 339.477 439.575 339.699 440.909 339.655C442.242 339.61 443.553 339.299 444.765 338.74C445.976 338.181 447.064 337.385 447.963 336.399C448.862 335.413 449.555 334.258 450 333L453 322V314L449 309L426 296L423 294V289L425 281L426 278L429 276L455 272C457.475 271.751 459.769 270.589 461.433 268.74C463.097 266.89 464.013 264.488 464 262V250Z';

let reloadWarningShown = false;
function showReloadWarning(): void {
  if (document.getElementById('plugin-reload-warning')) return;
  const container = document.querySelector('#enhanced > [data-category="plugins"]');
  if (!container) return;
  container.appendChild(h('div', { id: 'plugin-reload-warning' },
    h('span', { text: 'Reload is required to disable plugins.' }),
    h('div', { id: 'plugin-reload-btn', class: 'enhanced-button button-container-zVLH6 button', tabindex: 0, role: 'button', text: 'Reload now', on: { click: () => location.reload() } })));
  reloadWarningShown = true;
}

function pluginItem(mod: InstalledMod): HTMLElement {
  const c = core();
  const on = c.mods.enabledPlugins().includes(mod.fileName);
  const base = fileBase(mod.fileName);
  const gear = h('div', {
    id: mod.fileName + '-settings', title: 'Plugin settings', tabindex: 0, role: 'button',
    class: 'nav-tab-button-tW6qT nav-tab-button-container-dYhs0 button-container-zVLH6 etv-act etv-act-icon',
    style: c.pluginSettings.getSchema(base) ? 'display: flex;' : 'display: none;',
    on: { click: () => { void openPluginSettings(mod.fileName); } },
  }, staticHtml('<svg class="icon-TzPrK" viewBox="0 0 512 512"><path d="' + GEAR_PATH + '" style="fill: currentcolor;"></path></svg>'));
  const toggle = h('div', {
    class: 'toggle-container-lZfHP button-container-zVLH6 plugin' + (on ? ' checked' : ''), name: mod.fileName, tabindex: 0, role: 'switch',
    title: mod.meta.name, attrs: { 'aria-checked': on ? 'true' : 'false' }, style: 'outline: none;',
  }, h('div', { class: 'toggle-toOWM' }));
  toggle.addEventListener('click', () => {
    const next = !toggle.classList.contains('checked');
    toggle.classList.toggle('checked', next);
    toggle.setAttribute('aria-checked', next ? 'true' : 'false');
    if (next) loadPlugin(mod.fileName);
    else {
      unloadPlugin(mod.fileName); c.pluginSettings.clearSchema(base);
      // unloadPlugin may already have re-rendered the list (BUG-8): hide the gear that is in the DOM now
      gear.style.display = 'none';
      const live = document.getElementById(mod.fileName + '-settings');
      if (live) live.style.display = 'none';
      showReloadWarning();
    }
  });
  const update = h('div', { id: mod.fileName + '-update', class: 'etv-act etv-act-update button-container-zVLH6', tabindex: 0, role: 'button', title: 'Update', style: 'display: none;' }, h('div', { class: 'label-OnWh2', text: 'Update' }));
  wireUpdate(mod, update);
  return h('div', { name: mod.fileName + '-box' },
    h('div', { class: 'addon-whmdO animation-fade-in addon-container-lC5KN button-container-zVLH6', style: 'margin-bottom: 1rem;' },
      modInfo(mod.meta),
      h('div', { class: 'buttons-container-g0xXr', style: 'width: auto;' }, h('div', { class: 'action-buttons-container-xMVmz' }, gear, toggle, update, removeBtn(mod)))));
}

function renderPlugins(): void {
  const list = document.getElementById('enhanced-plugins-list');
  if (!list) return;
  replaceKids(list);
  const plugins = core().mods.list('plugin');
  if (plugins.length === 0) list.appendChild(h('div', { class: 'enhanced-note', text: 'No plugins installed. Use "Install plugin from URL" or the Marketplace.' }));
  for (const mod of plugins) list.appendChild(pluginItem(mod));
  syncListLayoutUI();
}

function toggleAllPlugins(): void {
  const c = core();
  const shouldEnableAll = c.mods.enabledPlugins().length === 0;
  for (const mod of c.mods.list('plugin')) {
    const on = c.mods.enabledPlugins().includes(mod.fileName);
    if (shouldEnableAll && !on) loadPlugin(mod.fileName);
    else if (!shouldEnableAll && on) { unloadPlugin(mod.fileName); c.pluginSettings.clearSchema(fileBase(mod.fileName)); }
  }
  renderPlugins();
  if (!shouldEnableAll) showReloadWarning();
}

// ---- marketplace (M23-M27) --------------------------------------------------------------------------
const baseNameOfUrl = (u: string): string => { const p = u.split('?')[0].split('/'); return p[p.length - 1] || ''; };

function safeImgUrl(u: string | undefined): string | null { return u && /^https?:\/\//i.test(u) ? u : null; }

function marketplaceCard(entry: RegistryEntry, type: 'Plugin' | 'Theme'): HTMLElement {
  const c = core();
  const file = baseNameOfUrl(entry.download);
  const installed = c.mods.isInstalled(file);
  const preview = safeImgUrl(entry.preview);
  const logo = h('div', { class: 'marketplace-logo-box', style: 'width: 96px; height: 96px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,0.35); border-radius: 8px; overflow: hidden; padding: 4px; box-sizing: border-box;' });
  if (preview) {
    const img = h('img', { class: 'logo-WrsGF', src: preview, alt: entry.name + ' Preview', style: 'border-radius: 4px; cursor: zoom-in;' });
    img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
    const viewer = h('div', { tabindex: 0, role: 'button', title: 'View full image', style: 'display:flex;align-items:center;justify-content:center;width:100%;height:100%;cursor:zoom-in;', on: { click: () => { void viewImage(preview, entry.name + ' Preview'); } } }, img);
    logo.appendChild(viewer);
  } else {
    logo.appendChild(staticHtml(icon24(type === 'Theme' ? ICON_PATHS.THEME : ICON_PATHS.PLUGIN).replace('class="icon"', 'class="icon" style="width:48px;height:48px"')));
  }
  const actionBtn = h('div', {
    tabindex: 0, role: 'button', title: installed ? 'Uninstall' : 'Install', attrs: { 'data-link': entry.download, 'data-type': type },
    class: (installed ? 'uninstall-button-container-oV4Yo' : 'install-button-container-yfcq5') + ' modActionBtn etv-act',
  }, h('div', { class: 'label-OnWh2', text: installed ? 'Uninstall' : 'Install' }));
  actionBtn.addEventListener('click', () => {
    const willInstall = actionBtn.getAttribute('title') === 'Install';
    const label = actionBtn.querySelector('.label-OnWh2') as HTMLElement;
    actionBtn.style.pointerEvents = 'none';
    const done = () => { actionBtn.style.pointerEvents = ''; syncMarketplaceInstalledState(); };
    if (willInstall) {
      label.textContent = 'Installing...';
      void installWithConsent(entry.download, type.toLowerCase() as 'plugin' | 'theme', false).then(done, done);
    } else {
      label.textContent = 'Uninstalling...';
      void removeMod(file).then(() => { createToast('modRemoved', 'Removed', entry.name, 'info'); done(); }, (e) => { createToast('modRemoveFail', 'Remove failed', errorMessage(e), 'fail', 5000); done(); });
    }
  });
  const repo = entry.repo && /^https?:\/\//i.test(entry.repo)
    ? h('div', { class: 'etv-act etv-act-repo marketplace-repo-btn', tabindex: 0, role: 'button', title: 'Open repository', on: { click: () => { void showExternalNotice(entry.repo as string, 'link'); } } }, h('span', { text: 'Open repository' }))
    : null;
  return h('div', { name: entry.name + '-box', class: 'marketplace-item-card animation-fade-in', style: 'width: 100%; box-sizing: border-box; margin: 0; display: flex; flex-direction: column; justify-content: space-between; gap: 16px; padding: 22px 26px; border-radius: 12px; background-color: rgba(255,255,255,0.05); border: 2px solid rgba(255,255,255,0.08);' },
    h('div', { class: 'marketplace-card-body', style: 'display: flex; align-items: flex-start; gap: 20px; min-width: 0;' }, logo,
      h('div', { class: 'marketplace-info-container', style: 'flex: 1; min-width: 0;' },
        h('div', { class: 'etv-wrap12', style: 'display:flex;align-items:baseline;flex-wrap:wrap;gap:12px;margin-bottom:8px;' },
          h('span', { class: 'marketplace-title etv-t', title: entry.name, text: entry.name }),
          h('span', { style: 'font-size:22px;color:rgba(255,255,255,0.55);white-space:nowrap;', text: 'v' + (entry.version || '1.0.0') }),
          h('span', { style: 'font-size:20px;text-transform:uppercase;font-weight:700;padding:2px 12px;border-radius:6px;background:rgba(115,91,242,0.25);color:#c4b6fa;border:1px solid rgba(115,91,242,0.4);white-space:nowrap;', text: type })),
        h('div', { style: 'font-size:24px;color:rgba(255,255,255,0.8);line-height:1.4;word-break:break-word;' },
          h('div', { style: 'margin-bottom:6px;' }, h('b', { text: 'Description:' }), ' ' + entry.description),
          h('div', null, h('b', { text: 'Author:' }), ' ' + entry.author)))),
    h('div', { class: 'marketplace-buttons-container', style: 'display:flex;align-items:center;flex-wrap:wrap;gap:14px;padding-top:14px;border-top:1px solid rgba(255,255,255,0.08);' },
      h('div', { class: 'action-buttons-container-xMVmz' }, actionBtn), repo));
}

export function syncMarketplaceInstalledState(): void {
  const c = core();
  for (const btn of Array.from(document.querySelectorAll<HTMLElement>('#mods-list .modActionBtn'))) {
    const link = btn.getAttribute('data-link') || '';
    if (!link) continue;
    const installed = c.mods.isInstalled(baseNameOfUrl(link));
    const label = btn.querySelector('.label-OnWh2') as HTMLElement | null;
    btn.classList.toggle('install-button-container-yfcq5', !installed);
    btn.classList.toggle('uninstall-button-container-oV4Yo', installed);
    btn.setAttribute('title', installed ? 'Uninstall' : 'Install');
    if (label) label.textContent = installed ? 'Uninstall' : 'Install';
  }
}

function applyMarketplaceFilter(): void {
  const input = document.getElementById('marketplace-search-input') as HTMLInputElement | null;
  const q = (input?.value || '').trim().toLowerCase();
  for (const card of Array.from(document.querySelectorAll<HTMLElement>('#mods-list .marketplace-item-card'))) {
    const match = !q || (card.textContent || '').toLowerCase().includes(q);
    card.style.display = match ? '' : 'none';
  }
}

async function renderMarketplace(force = false): Promise<void> {
  const container = document.getElementById('enhanced-marketplace-content');
  if (!container) return;
  if (!force && container.getAttribute('data-loaded') === 'true') { syncMarketplaceInstalledState(); return; }
  if (container.getAttribute('data-loading') === 'true') return;
  container.setAttribute('data-loading', 'true');
  container.removeAttribute('data-loaded');

  const input = h('input', {
    id: 'marketplace-search-input', class: 'search-input-bAgAh', type: 'text', tabindex: 0, placeholder: 'Search themes and plugins...',
    attrs: { size: 1, autocorrect: 'off', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false' },
  });
  input.addEventListener('input', applyMarketplaceFilter);
  const search = h('label', { class: 'marketplace-search', title: 'Search themes/plugins' }, input,
    staticHtml('<svg viewBox="0 0 512 512"><path d="M456.882 415.8l-93.791-89.45c22.605-28.67 34.784-63.57 34.686-99.44 0-91.54-78.142-166.07-174.125-166.07s-174.125 74.53-174.125 166.17c0 91.54 78.142 166.07 174.125 166.07 37.586 0 74.161-11.61 104.256-33.08l93.79 89.45c3.535 3.04 7.91 5.05 12.604 5.79 4.696 0.74 9.515 0.18 13.887-1.61 4.374-1.79 8.117-4.74 10.788-8.49 2.671-3.76 4.157-8.17 4.284-12.7 0.108-6.11-2.165-12.04-6.379-16.64m-357.62-188.79c-0.01-29.43 11.453-57.8 32.162-79.61 20.709-21.82 49.183-35.49 79.884-38.39 30.7-2.9 61.433 5.2 86.221 22.72 24.787 17.52 41.858 43.2 47.891 72.05 6.034 28.86 0.598 58.83-15.249 84.07s-40.972 43.96-70.489 52.53c-29.518 8.55-61.317 6.33-89.213-6.24s-49.895-34.57-61.718-61.75c-6.258-14.38-9.483-29.81-9.488-45.38" style="fill: currentcolor;"></path></svg>'));
  const submit = h('div', { class: 'enhanced-link', tabindex: 0, role: 'button', title: 'Submit your themes and plugins here', style: 'margin-bottom: 20px; text-align: center;', on: { click: () => { void showExternalNotice(REGISTRY_REPO_URL, 'link'); } } },
    h('span', { class: 'enhanced-link-label', text: 'Submit your themes and plugins here' }));
  const modsList = h('div', { id: 'mods-list' }, h('div', { id: 'marketplace-loading', class: 'enhanced-note', style: 'text-align:center;', text: 'Loading community plugins & themes...' }));
  replaceKids(container, h('div', { class: 'marketplace-inline-view', style: 'width:100%;box-sizing:border-box;' }, search, submit, modsList));

  try {
    const reg = await core().mods.fetchRegistry(force);
    if (!document.body.contains(modsList)) return;
    replaceKids(modsList);
    if (reg.plugins.length === 0 && reg.themes.length === 0) {
      modsList.appendChild(h('div', { class: 'enhanced-note', style: 'text-align:center;', text: 'No plugins or themes found in the community registry.' }));
      container.setAttribute('data-loaded', 'true');
      return;
    }
    for (const p of reg.plugins) modsList.appendChild(marketplaceCard(p, 'Plugin'));
    for (const t of reg.themes) modsList.appendChild(marketplaceCard(t, 'Theme'));
    container.setAttribute('data-loaded', 'true');
    applyMarketplaceFilter();
  } catch (e) {
    core().logger('ModBrowser').error('Failed to load community marketplace: ' + errorMessage(e));
    if (!document.body.contains(modsList)) return;
    replaceKids(modsList, h('div', { class: 'enhanced-note', style: 'text-align:center;color:#ff8f8f;' },
      h('div', { text: 'Failed to load community marketplace: ' + errorMessage(e) }),
      h('div', { id: 'marketplace-retry-btn', class: 'enhanced-button button-container-zVLH6 button', tabindex: 0, role: 'button', text: 'Retry', style: 'margin-top: 20px;', on: { click: () => { void renderMarketplace(true); } } })));
  } finally {
    container.removeAttribute('data-loading');
  }
}

// ---- category content ---------------------------------------------------------------------------------
function buildThemes(cat: HTMLElement): void {
  const toolbar = h('div', { class: 'enhanced-option enhanced-toolbar-row' },
    h('div', { class: 'enhanced-option-content' }, buttonEl('installthemeurlBtn', 'Install theme from URL', () => { void installFromUrlPrompt('theme').then((m) => { if (m) renderLists(); }); }),
      buttonEl('checkthemeupdatesBtn', 'Check for updates', () => { void checkModUpdates(); })),
    layoutControls('themes'));
  cat.appendChild(toolbar);
  cat.appendChild(h('div', { id: 'enhanced-themes-list' }));
}

function buildPlugins(cat: HTMLElement): void {
  const toolbar = h('div', { class: 'enhanced-option enhanced-toolbar-row' },
    h('div', { class: 'enhanced-option-content' },
      buttonEl('installpluginurlBtn', 'Install plugin from URL', () => { void installFromUrlPrompt('plugin').then((m) => { if (m) renderLists(); }); }),
      buttonEl('toggleallpluginsBtn', 'Toggle All Plugins', toggleAllPlugins),
      buttonEl('checkpluginupdatesBtn', 'Check for updates', () => { void checkModUpdates(); })),
    layoutControls('plugins'));
  cat.appendChild(toolbar);
  cat.appendChild(h('div', { id: 'enhanced-plugins-list' }));
}

function buildMarketplace(cat: HTMLElement): void {
  cat.appendChild(h('div', { class: 'enhanced-option enhanced-toolbar-row' },
    h('div', { class: 'enhanced-option-heading' }, h('div', { class: 'enhanced-option-label', text: 'View Layout' })), layoutControls('marketplace')));
  cat.appendChild(h('div', { id: 'enhanced-marketplace-content' }));
}

function aspectOptionRow(): HTMLElement {
  const val = h('div', { class: 'etv-select-value', text: aspectLabel() });
  const btn = h('div', { id: 'aspectratioSelect', class: 'etv-select-btn', tabindex: 0, role: 'button', attrs: { 'aria-haspopup': 'listbox' } }, val);
  btn.addEventListener('click', () => {
    void chooseOption({ title: 'Video Aspect Ratio', options: ASPECTS.map((a) => ({ label: a.label, value: a.id })), selected: getAspectRatio() })
      .then((v) => { if (v) { setAspectRatio(v, false); val.textContent = aspectLabel(); } });
  });
  window.addEventListener('etv-aspect-changed', () => { val.textContent = aspectLabel(); });
  return optionRow('Video Aspect Ratio', 'Override the video aspect ratio or crop to fill. During playback press the Red key for the Enhanced panel, or Shift+A on a keyboard, to cycle presets live.', btn);
}

const SUB_LANGS = [{ label: 'All', value: 'all' }, { label: 'Only Spanish and English', value: 'es-en' }];
function subtitleLanguagesRow(): HTMLElement {
  const current = () => SUB_LANGS.find((o) => o.value === core().prefs.get(SUB_LANGS_KEY)) || SUB_LANGS[0];
  const val = h('div', { class: 'etv-select-value', text: current().label });
  const btn = h('div', { id: 'subtitleLangsSelect', class: 'etv-select-btn', tabindex: 0, role: 'button', attrs: { 'aria-haspopup': 'listbox' } }, val);
  btn.addEventListener('click', () => {
    void chooseOption({ title: 'Subtitle languages', options: SUB_LANGS, selected: current().value })
      .then((v) => { if (v) { core().prefs.set(SUB_LANGS_KEY, v); val.textContent = current().label; } });
  });
  return optionRow('Subtitle languages', 'Which languages the subtitles menu lists. "Only Spanish and English" leaves every other language out and picks Latin American Spanish first, then Spanish from Spain, then English. It applies to the next title you play.', btn);
}

/** beta.34: the viewer's own Gemini key, kept on this TV only. The field never shows the saved key, only its last 4 characters. */
function geminiKeyRow(): HTMLElement {
  const c = core();
  const status = () => { const k = String(c.prefs.get(GEMINI_KEY) || ''); return k ? 'Key saved (ends in ' + k.slice(-4) + ')' : 'No key'; };
  const val = h('div', { class: 'etv-select-value', text: status() });
  const setBtn = h('div', { id: 'etv-gemini-key-btn', class: 'etv-select-btn', tabindex: 0, role: 'button' }, val);
  setBtn.addEventListener('click', () => {
    void showPromptDialog('gemini-key', 'Gemini API key', 'Paste or type your own key from aistudio.google.com (Get API key). A free key is enough. It is kept on this TV only and sent only to Google when a subtitle is translated.', '')
      .then((v) => {
        const k = String(v || '').trim();
        if (!k) return;
        if (!/^[A-Za-z0-9._-]{30,100}$/.test(k)) { createToast('geminiKeyBad', 'Gemini API key', 'That does not look like a Gemini key.', 'fail'); return; }
        c.prefs.set(GEMINI_KEY, k);
        val.textContent = status();
      });
  });
  const clearBtn = buttonEl('etv-gemini-key-clear', 'Remove key', () => { c.prefs.set(GEMINI_KEY, ''); val.textContent = status(); });
  return optionRow('Translate subtitles with AI', 'When a title has no Spanish subtitle, or none that could be checked or re-timed for this release, the English one is translated with Google Gemini, re-timed to the video and added to the menu as "Español (IA)". It needs your own Gemini API key. The last 10 translations are kept on the TV, so watching again does not use your quota.',
    h('div', { class: 'enhanced-option-content' }, setBtn, clearBtn));
}

function cloudRow(): HTMLElement {
  const c = core();
  const status = () => (cloudBase() && c.prefs.get(CLOUD_TOKEN_KEY) ? 'Set up (' + cloudBase().replace(/^https:\/\//, '').slice(0, 40) + ')' : 'Not set up');
  const val = h('div', { class: 'etv-select-value', text: status() });
  const setBtn = h('div', { id: 'etv-cloud-btn', class: 'etv-select-btn', tabindex: 0, role: 'button' }, val);
  setBtn.addEventListener('click', () => {
    void showPromptDialog('cloud-url', 'Your server address', 'The https address of your own etv-cloud server (see docs/CLOUD.md in the project).', String(c.prefs.get(CLOUD_URL_KEY) || ''))
      .then((u) => {
        const url = String(u || '').trim().replace(/\/+$/, '');
        if (!url) return null;
        if (!/^https:\/\/[A-Za-z0-9.-]+(:\d+)?(\/[A-Za-z0-9._~\/-]*)?$/.test(url)) { createToast('cloudBad', 'Your server', 'The address must start with https://', 'fail'); return null; }
        return showPromptDialog('cloud-key', 'Your server key', 'The key you set on your server (ETV_KEY). It is kept on this TV only.', '').then((k) => {
          const key = String(k || '').trim();
          if (!/^[A-Za-z0-9._~-]{20,200}$/.test(key)) { createToast('cloudBad', 'Your server', 'That key is too short.', 'fail'); return; }
          c.prefs.set(CLOUD_URL_KEY, url);
          c.prefs.set(CLOUD_TOKEN_KEY, key);
          val.textContent = status();
          void cloudCheck().then((r) => createToast('cloudCheck', 'Your server', r === 'ok' ? 'Connected.' : r === 'bad-key' ? 'The server did not accept the key.' : 'Could not reach the server.', r === 'ok' ? 'success' : 'fail'));
        });
      });
  });
  const clearBtn = buttonEl('etv-cloud-clear', 'Remove', () => { c.prefs.set(CLOUD_URL_KEY, ''); c.prefs.set(CLOUD_TOKEN_KEY, ''); val.textContent = status(); });
  return optionRow('Your own server (optional)', 'A small server of your own (Cloudflare free plan) that keeps the AI translations for all your TVs and finds sagas and similar titles with TMDB. Without it, sagas come from Wikidata and similar titles from Stremio\'s catalog.',
    h('div', { class: 'enhanced-option-content' }, setBtn, clearBtn));
}

function buildPlayer(cat: HTMLElement): void {
  const c = core();
  cat.appendChild(subTitle('Playback & Overlay'));
  cat.appendChild(aspectOptionRow());
  cat.appendChild(subtitleLanguagesRow());
  cat.appendChild(subTitle('Subtitles'));
  cat.appendChild(optionRow('Hide hearing-impaired notes', 'Removes sound descriptions such as [door creaks] or (SIGHS) and speaker names from external subtitles. Applies the next time a subtitle is chosen.',
    toggleEl('etv-sdh-toggle', c.prefs.getBool(SUB_NO_SDH_KEY, true), (v) => c.prefs.set(SUB_NO_SDH_KEY, v ? 'true' : 'false'), 'Hide hearing-impaired notes')));
  cat.appendChild(optionRow('Dubbed films', 'When the audio is Spanish, picks the forced subtitle (only the lines spoken in another language) if the file or an addon has one. A subtitle you pick by hand is never changed.',
    toggleEl('etv-forced-toggle', c.prefs.getBool(SUB_FORCED_KEY, true), (v) => c.prefs.set(SUB_FORCED_KEY, v ? 'true' : 'false'), 'Dubbed films')));
  cat.appendChild(geminiKeyRow());
  cat.appendChild(cloudRow());
  cat.appendChild(optionRow('Secondary subtitles', 'Show a second subtitle line (for example a translation) at the top of the picture. Open the Enhanced player panel with the Red key while playing and pick an addon or external subtitle track. Embedded tracks cannot be shown in parallel because the TV pipeline renders exactly one.', null));
  cat.appendChild(optionRow('Stats for Nerds', 'During playback press the Blue key to toggle live resolution, dropped frames, buffer, rate and stream details. The I key stays Stremio\'s own info menu.', null));
  cat.appendChild(subTitle('Remote keys'));
  cat.appendChild(legendEl());
  cat.appendChild(subTitle('Not available on TV'));
  for (const r of DISABLED_PLAYER) cat.appendChild(disabledRow(r));
}

function buildAbout(cat: HTMLElement): void {
  const c = core();
  cat.appendChild(h('h4', { class: 'enhanced-heading-block' },
    'Developed By: ', h('a', { href: 'https://github.com/REVENGE977', title: 'REVENGE977', class: 'etv-link', tabindex: 0, on: { click: (e: Event) => { e.preventDefault(); void showExternalNotice('https://github.com/REVENGE977', 'link'); } } }, 'REVENGE977'),
    h('br'), 'Version: v' + c.version.port,
    h('br'), 'TV port (unofficial), based on Stremio Enhanced ' + c.version.enhanced + ' (MIT) and Stremio Web ' + c.version.stremioWeb + ' (GPL-2.0).'));
  cat.appendChild(optionRow('Check for updates on startup', null,
    toggleEl('checkForUpdatesOnStartup', c.prefs.getBool('checkForUpdatesOnStartup', true), (v) => c.prefs.set('checkForUpdatesOnStartup', v ? 'true' : 'false'), 'Check for updates on startup')));
  cat.appendChild(h('div', { class: 'enhanced-option' }, h('div', { class: 'enhanced-option-content' }, buttonEl('checkforupdatesBtn', 'Check For Updates', () => { void checkForUpdates(true); }))));
  cat.appendChild(optionRow('Remote inspector (DevTools)', 'On a PC with the LG webOS CLI and the TV in developer mode run: ares-inspect --app io.unofficial.stremioenhancedtv', null));
  cat.appendChild(subTitle('Not available on TV'));
  for (const r of DISABLED_ABOUT) cat.appendChild(disabledRow(r));
}

function buildTv(cat: HTMLElement): void {
  const c = core();
  const scaleLabels: Record<string, string> = { '1': '100%', '1.25': '125% (default)', '1.5': '150%' };
  const curScale = () => { const v = c.prefs.get('enhancedtv.uiScale'); return v && scaleLabels[v] ? v : '1.25'; };
  const scaleVal = h('div', { class: 'etv-select-value', text: scaleLabels[curScale()] });
  const scaleBtn = h('div', { id: 'etv-scale-btn', class: 'etv-select-btn', tabindex: 0, role: 'button', attrs: { 'aria-haspopup': 'listbox' } }, scaleVal);
  scaleBtn.addEventListener('click', () => {
    void chooseOption<string>({ title: 'TV UI scale', options: Object.keys(scaleLabels).map((k) => ({ label: scaleLabels[k], value: k })), selected: curScale() })
      .then((v) => {
        if (!v) return;
        c.prefs.set('enhancedtv.uiScale', v);
        scaleVal.textContent = scaleLabels[v];
        const et = (window as any).EnhancedTV;
        if (et && typeof et.reapplyScale === 'function') et.reapplyScale();
      });
  });
  cat.appendChild(subTitle('Display'));
  cat.appendChild(optionRow('TV UI scale', 'Device-local size of the whole interface. It does not change the Interface scale setting that syncs with your Stremio account.', scaleBtn));
  cat.appendChild(optionRow('Performance mode', 'Turns off blur effects and non-essential transitions and animations. Recommended on TVs.',
    toggleEl('etv-perf-toggle', c.prefs.getBool('enhancedtv.perfMode', true), (v) => { c.prefs.set('enhancedtv.perfMode', v ? 'true' : 'false'); document.documentElement.classList.toggle('etv-perf', v); }, 'Performance mode')));

  cat.appendChild(subTitle('Streaming server'));
  cat.appendChild(optionRow('Streaming server', 'There is no streaming server on the TV. Debrid and HTTP streams play directly. For torrents, run Stremio Service on a PC or NAS on your network and enter its address (for example http://192.168.1.20:11470) in Stremio\'s own Settings, Streaming, Streaming server URL.',
    buttonEl('etv-open-streaming', 'Open streaming server setting', () => { location.hash = '#/settings/streaming'; })));

  cat.appendChild(subTitle('Remote keys'));
  cat.appendChild(legendEl());

  cat.appendChild(subTitle('App'));
  cat.appendChild(h('div', { class: 'enhanced-option' }, h('div', { class: 'enhanced-option-content' },
    buttonEl('etv-reload-btn', 'Reload app', () => location.reload()),
    buttonEl('etv-exit-btn', 'Close app completely', () => confirmClose()))));

  cat.appendChild(subTitle('Diagnostics'));
  const diag = h('div', { id: 'etv-diag', class: 'etv-diag', text: 'Loading...' });
  cat.appendChild(diag);
  void collectDiagnostics().then((t) => { diag.textContent = t; });
}

/** SPEC 10.2.3: one text line from the frozen, whitelisted startupInfo(). Seconds with one decimal, or an em dash when missing. */
function startupLine(): string {
  try {
    const i = core().platform.startupInfo();
    const sec = (ms: number | null): string => (typeof ms === 'number' && isFinite(ms) ? (ms / 1000).toFixed(1) + ' s' : '—');
    let head: string;
    if (i.path === 'early') head = 'early compile (read ' + sec(i.readMs) + ', compile ' + sec(i.compileMs) + ')';
    else if (i.path === 'fallback') head = 'inline fallback (reason: ' + (i.reason || '—') + ')';
    else head = '—';
    return 'Startup: ' + head + ' · core ready ' + sec(i.coreReadyMs) + ' · page ready ' + sec(i.domContentLoadedMs);
  } catch { return 'Startup: —'; }
}

async function collectDiagnostics(): Promise<string> {
  const c = core();
  const lines: string[] = [];
  try {
    const d = await c.platform.deviceInfo();
    lines.push('Model: ' + (d.modelName || 'n/a'));
    lines.push('webOS SDK: ' + (d.sdkVersion || 'n/a') + (d.firmwareVersion ? '  Firmware: ' + d.firmwareVersion : ''));
    lines.push('Chromium (service): ' + (d.chromium || 'n/a'));
  } catch { lines.push('Device info: unavailable'); }
  lines.push('Chromium (user agent): ' + (c.platform.chromiumMajor ?? 'n/a'));
  lines.push('webOS runtime: ' + (c.platform.isWebOS ? 'yes' : 'no (PC)'));
  lines.push('App version: ' + c.version.port + ' (Enhanced ' + c.version.enhanced + ', Stremio Web ' + c.version.stremioWeb + ')');
  lines.push('Build: ' + (c.platform.buildLabel || 'n/a'));
  lines.push(startupLine());
  let idb = 'unavailable (localStorage fallback)';
  try {
    if (typeof indexedDB !== 'undefined' && typeof (indexedDB as any).databases === 'function') {
      const dbs: Array<{ name?: string }> = await (indexedDB as any).databases();
      idb = dbs.some((x) => x.name === 'enhancedtv') ? 'OK (enhancedtv)' : 'available, enhancedtv not created yet';
    } else if (typeof indexedDB !== 'undefined') idb = 'available';
  } catch { /* keep default */ }
  lines.push('IndexedDB: ' + idb);
  // last 10 one-shot luna responses (no parameters, no payloads), newest last
  try {
    const trace = c.platform.lunaTrace().slice(-10);
    lines.push('Luna calls (last ' + trace.length + '):');
    if (!trace.length) lines.push('  none yet');
    for (const t of trace) {
      const when = new Date(t.t).toTimeString().slice(0, 8);
      lines.push('  ' + when + ' ' + String(t.uri).replace(/^luna:\/\//, '') + ' ' + t.method + ' ok=' + t.ok + ' returnValue=' + String(t.returnValue) + ' errorCode=' + String(t.errorCode));
    }
  } catch { lines.push('Luna calls: unavailable'); }
  return lines.join('\n');
}

// ---- page shell, nav, route ---------------------------------------------------------------------------
function injectStyles(): void {
  if (document.getElementById(SETTINGS_STYLE_ID)) return;
  document.head.appendChild(h('style', { id: SETTINGS_STYLE_ID, text: SETTINGS_CSS }));
}

const NAV_ITEMS: Array<{ id: (typeof PAGE_IDS)[number]; label: string; icon: string; title: string }> = [
  { id: 'themes', label: 'Themes', icon: icon24(ICON_PATHS.THEME), title: 'Themes' },
  { id: 'plugins', label: 'Plugins', icon: iconPlugin(), title: 'Plugins' },
  { id: 'marketplace', label: 'Marketplace', icon: icon24(ICON_PATHS.MARKETPLACE), title: 'Community Marketplace' },
  { id: 'player', label: 'Player', icon: icon24(ICON_PATHS.PLAYER), title: 'Player' },
  { id: 'tv', label: 'TV', icon: icon24(ICON_PATHS.TV), title: 'TV' },
  { id: 'about', label: 'About', icon: icon24(ICON_PATHS.ABOUT), title: 'About' },
];

function buildSection(): boolean {
  const pane = document.querySelector(SEL.SETTINGS_PANE);
  const stremioPage = document.querySelector(SEL.SETTINGS_PAGE);
  if (!pane || !stremioPage) return false;
  const stremioContainer = document.querySelector(SEL.SETTINGS_PAGE_CONTAINER);
  const stremioHead = stremioPage.firstElementChild;
  const headSample = stremioPage.querySelector('[class*="head-"]') || stremioHead;
  const container = h('div', { class: classOf(stremioContainer) + ' enhanced-page-container' });
  const page = h('div', { id: 'enhanced', class: classOf(stremioPage) });
  const heading = h('h1', { class: classOf(headSample?.querySelector('h1')), text: 'Stremio Enhanced' });
  page.appendChild(h('div', { class: classOf(headSample) }, heading));
  const sample = document.querySelector(SEL.SETTINGS_GROUP);
  const builders: Record<string, (cat: HTMLElement) => void> = { themes: buildThemes, plugins: buildPlugins, marketplace: buildMarketplace, player: buildPlayer, tv: buildTv, about: buildAbout };
  for (const item of NAV_ITEMS) {
    const cat = h('div', { class: classOf(sample) + ' enhanced-category', attrs: { 'data-category': item.id } });
    cat.appendChild(h('div', { class: classOf(sample?.firstElementChild) }, h('h2', { class: classOf(sample?.querySelector('h2')), text: item.title })));
    builders[item.id](cat);
    page.appendChild(cat);
  }
  container.appendChild(page);
  pane.appendChild(container);
  return true;
}

function buildNav(): boolean {
  const nav = document.querySelector(SEL.NAV_MENU);
  const groups = Array.from(document.querySelectorAll(SEL.NAV_GROUP));
  const sampleGroup = groups[0];
  const sampleItem = sampleGroup?.querySelector('a');
  if (!nav || !sampleGroup || !sampleItem) return false;
  const group = h('div', { class: classOf(sampleGroup), attrs: { 'data-enhanced-nav': '' } }, h('div', { class: classOf(sampleGroup.firstElementChild), text: 'Stremio Enhanced' }));
  const itemClass = Array.from(sampleItem.classList).filter((x) => !x.startsWith('selected-')).join(' ');
  const iconClass = classOf(sampleItem.querySelector('svg'));
  const labelClass = classOf(sampleItem.querySelector('div'));
  for (const item of NAV_ITEMS) {
    const link = h('a', { class: itemClass, href: ENHANCED_ROUTE + '/' + item.id, title: item.title, attrs: { 'data-enhanced-item': item.id } });
    const svg = staticHtml(item.icon);
    if (iconClass) svg.setAttribute('class', iconClass);
    link.appendChild(svg);
    link.appendChild(h('div', { class: labelClass, text: item.label }));
    group.appendChild(link);
  }
  nav.insertBefore(group, groups[groups.length - 1]);
  return true;
}

let lastShown = '';
/** The pane keeps its scroll offset when the visible Enhanced page changes: start every page at the top. */
function resetScroll(): void {
  let el: HTMLElement | null = document.getElementById('enhanced');
  while (el) { if (el.scrollTop > 0) el.scrollTop = 0; el = el.parentElement; }
}

export function updateRoute(): void {
  const apply = (): boolean => {
    const content = document.querySelector(SEL.SETTINGS_CONTENT);
    if (!content) return false;
    const match = location.hash.match(/^#\/settings\/enhanced(?:\/([a-z]+))?/);
    const current = match ? (match[1] && (PAGE_IDS as readonly string[]).includes(match[1]) ? match[1] : 'themes') : '';
    const selected = selectedClass();
    content.classList.toggle('enhanced-open', !!match);
    document.getElementById('enhanced')?.setAttribute('data-show', current);
    if (current !== lastShown) { lastShown = current; resetScroll(); }
    syncListLayoutUI(current);
    for (const link of Array.from(document.querySelectorAll('[data-enhanced-item]'))) {
      link.classList.toggle(selected, link.getAttribute('data-enhanced-item') === current);
    }
    if (match) {
      for (const link of Array.from(document.querySelectorAll(SEL.NAV_MENU + ' a:not([data-enhanced-item])'))) link.classList.remove(selected);
      if (current === 'marketplace') void renderMarketplace();
      renderLists();
    }
    return !!match;
  };
  if (apply()) requestAnimationFrame(() => { apply(); });
}

let buildingSince = 0;
let building = false;

export function checkSettings(): void {
  if (!location.hash.startsWith('#/settings')) return;
  updateRoute();
  if (document.getElementById('enhanced') && document.querySelector('[data-enhanced-nav]')) return;
  if (building || Date.now() - buildingSince < 3000) return;
  building = true;
  buildingSince = Date.now();
  document.getElementById('enhanced')?.closest('.enhanced-page-container')?.remove();
  document.querySelector('[data-enhanced-nav]')?.remove();
  core().logger('Settings').info("Adding 'Enhanced' sections...");
  void Promise.all([waitForElm(SEL.SETTINGS_PAGE), waitForElm(SEL.NAV_GROUP)]).then(() => {
    injectStyles();
    if (!document.getElementById('enhanced')) buildSection();
    if (!document.querySelector('[data-enhanced-nav]')) buildNav();
    updateRoute();
  }).catch((e) => core().logger('Settings').error('Failed to add Enhanced pages: ' + e)).finally(() => { building = false; });
}

export function renderLists(): void {
  if (!document.getElementById('enhanced-themes-list') && !document.getElementById('enhanced-plugins-list')) return;
  const prev = activeEl() as HTMLElement | null;
  const inLists = !!prev && !!prev.closest('#enhanced-themes-list, #enhanced-plugins-list');
  const key = inLists ? { id: prev!.id, name: prev!.getAttribute('name'), plugin: prev!.classList.contains('plugin') } : null;
  renderThemes();
  renderPlugins();
  if (reloadWarningShown && !document.getElementById('plugin-reload-warning')) reloadWarningShown = false;
  if (key) {
    const next = (key.id && document.getElementById(key.id)) || (key.plugin && key.name ? document.querySelector<HTMLElement>('.plugin[name="' + key.name.replace(/"/g, '') + '"]') : null);
    (next as HTMLElement | null)?.focus({ preventScroll: true });
  }
}

export function installSettings(): void {
  window.addEventListener('hashchange', checkSettings);
  core().mods.onChange(() => { renderLists(); syncMarketplaceInstalledState(); });
  if (location.hash.startsWith('#/settings')) checkSettings();
}
