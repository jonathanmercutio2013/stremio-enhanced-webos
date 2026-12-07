// Install / update / uninstall flows with the consent steps required by SPEC 6.1. Every string coming from a registry or a mod's metadata is inserted as text.
import type { InstalledMod, ModType, PendingMod, UpdateInfo } from '../core';
import { core, formatBytes, h } from './dom';
import { sanitizeThemeCss } from './theme';
import { transpiledView } from './transpile';
import { createToast, dialog, showAlertDialog, showPromptDialog, viewSource } from './overlays';
import { showExternalNotice } from './external';

export const CONSENT_SENTENCE = 'Plugins run with full access to Stremio Enhanced TV, including your Stremio account session. Only install code you trust.';
export const REGISTRY_REPO_URL = 'https://github.com/REVENGE977/stremio-enhanced-registry';

const ERROR_TEXT: Record<string, string> = {
  NETWORK: 'Network error. Check the connection and try again.',
  CORS_BLOCKED: 'The server does not allow this request from the app (CORS). The TV service is needed to fetch this file.',
  HTTP: 'The server answered with an error.',
  TOO_LARGE: 'The file is larger than the 2 MiB limit.',
  NOT_HTTPS: 'Only https:// URLs are allowed.',
  INVALID_NAME: 'The file name must end in .plugin.js (plugins) or .theme.css (themes) and use only letters, digits, dots, dashes and underscores.',
  INVALID_METADATA: 'The file has no valid metadata comment (@name, @description, @author and @version are required).',
  STORAGE: 'The app could not store the file.',
  NOT_FOUND: 'Not found.',
  SERVICE_UNAVAILABLE: 'The TV helper service is not available (expected on a PC).',
};

export function errorMessage(e: unknown): string {
  const code = (e as { code?: string } | null)?.code;
  const msg = (e as Error | null)?.message || String(e);
  if (code && ERROR_TEXT[code]) return '[' + code + '] ' + ERROR_TEXT[code];
  return code ? '[' + code + '] ' + msg : msg;
}

function kvRows(rows: Array<[string, string | Node]>): HTMLElement {
  const grid = h('div', { class: 'etv-kv' });
  for (const [k, v] of rows) {
    grid.appendChild(h('div', { class: 'etv-kv-k', text: k }));
    grid.appendChild(h('div', { class: 'etv-kv-v' }, typeof v === 'string' ? document.createTextNode(v) : v));
  }
  return grid;
}

/** SEC-9: installing over an installed file name replaces its code. Show both fingerprints. */
function replaceNotice(prev: InstalledMod, next: PendingMod): HTMLElement {
  return h('div', { class: 'etv-warn', id: 'etv-replaces' }, h('div', { text: 'REPLACES AN INSTALLED ' + (next.type === 'plugin' ? 'PLUGIN' : 'THEME') + ': ' + prev.fileName + ' is already installed. Its code will be overwritten by this download.' }),
    h('div', { class: 'etv-kv-v', text: 'Installed: v' + prev.meta.version + ' from ' + (prev.installedFrom || 'unknown source') + '\nSHA-256 ' + prev.sha256 }),
    h('div', { class: 'etv-kv-v', text: 'New:       v' + next.meta.version + ' from ' + next.url + '\nSHA-256 ' + next.sha256 }));
}

/** Plugin consent (6.1): default focus Cancel, View Source loops back to the consent. */
async function pluginConsent(p: PendingMod, fromUrl: boolean): Promise<boolean> {
  for (;;) {
    const badge = h('span', { class: 'etv-badge ' + (p.inRegistry ? 'etv-badge-ok' : 'etv-badge-bad'), text: p.inRegistry ? 'In registry' : 'Not in registry' });
    const body: Array<Node | string> = [
      h('div', { class: 'etv-warn etv-danger', id: 'etv-consent-sentence', text: CONSENT_SENTENCE }),
    ];
    if (!p.inRegistry) {
      body.push(h('div', { class: 'etv-warn', id: 'etv-not-in-registry', text: 'NOT IN THE REGISTRY: this code has not been reviewed by the community registry, so it has not been confirmed safe. It is recommended to read the source code before installing.' }));
    } else if (fromUrl) {
      body.push(h('div', { class: 'etv-warn', id: 'etv-not-in-registry', text: 'You typed this URL instead of picking the plugin from the Marketplace. Check that it is the code you expect.' }));
    }
    const prevMod = core().mods.get(p.fileName);
    if (prevMod) body.push(replaceNotice(prevMod, p));
    body.push(kvRows([
      ['Name', p.meta.name], ['Author', p.meta.author], ['Version', p.meta.version],
      ['Source URL', p.url], ['SHA-256', p.sha256], ['Size', formatBytes(p.bytes)], ['Registry', badge],
    ]));
    const r = await dialog<'install' | 'source' | 'cancel'>({
      id: 'consent', title: 'Install plugin "' + p.meta.name + '"?', body, wide: true,
      buttons: [{ label: 'Install', value: 'install', primary: true }, { label: 'View Source', value: 'source' }, { label: 'Cancel', value: 'cancel' }],
      cancelValue: 'cancel', focusButton: 2,
    });
    if (r === 'source') { await viewSource({ title: p.meta.name + ' (' + p.fileName + ')', source: p.source, transpiled: p.type === 'plugin' ? () => transpiledView(p.source) : undefined, openUrl: p.url, onOpenExternal: (u) => { void showExternalNotice(u, 'link'); } }); continue; }
    return r === 'install';
  }
}

/** Themes get a lighter confirm: name, URL, SHA-256, and what the CSS tries to load from the network. */
async function themeConfirm(p: PendingMod): Promise<boolean> {
  const chk = sanitizeThemeCss(p.source);
  const body: Array<Node | string> = [];
  if (chk.blocked.length) {
    body.push(h('div', { class: 'etv-warn', id: 'etv-theme-remote', text: 'This theme references remote resources. They are BLOCKED and will not load (themes may not fetch live code or beacon to other hosts): ' + chk.blocked.join(' | ') }));
  }
  const prev = core().mods.get(p.fileName);
  if (prev) body.push(replaceNotice(prev, p));
  body.push(kvRows([['Name', p.meta.name], ['Author', p.meta.author], ['Version', p.meta.version], ['Source URL', p.url], ['SHA-256', p.sha256], ['Size', formatBytes(p.bytes)]]));
  return dialog<boolean>({
    id: 'consent-theme', title: 'Install theme "' + p.meta.name + '"?', wide: true, body,
    buttons: [{ label: 'Install', value: true, primary: true }, { label: 'Cancel', value: false }],
    cancelValue: false, focusButton: 1,
  });
}

/** Download, ask for consent, install. Returns the installed mod, or null (cancelled or failed). */
export async function installWithConsent(url: string, type: ModType, fromUrl: boolean): Promise<InstalledMod | null> {
  const c = core();
  let pending: PendingMod;
  try {
    pending = await c.mods.download(url, type);
  } catch (e) {
    c.logger('install').error('Download failed: ' + errorMessage(e));
    createToast('modInstallFail', 'Install failed', errorMessage(e), 'fail', 6000);
    return null;
  }
  if (type === 'theme' && sanitizeThemeCss(pending.source).css === null) {
    createToast('modInstallFail', 'Theme rejected', 'The CSS hides remote references (image-set/src or escaped @import/url). Themes may not load remote resources.', 'fail', 8000);
    return null;
  }
  const ok = type === 'plugin' ? await pluginConsent(pending, fromUrl) : await themeConfirm(pending);
  if (!ok) return null;
  try {
    const mod = await c.mods.install(pending, c.mods.grantConsent(pending));
    createToast('modInstalled', type === 'plugin' ? 'Plugin installed' : 'Theme installed', mod.meta.name, 'success');
    return mod;
  } catch (e) {
    createToast('modInstallFail', 'Install failed', errorMessage(e), 'fail', 6000);
    return null;
  }
}

/** M05 / M09: "Install from URL" (prompt with VKB, https only). */
export async function installFromUrlPrompt(type: ModType): Promise<InstalledMod | null> {
  const ext = type === 'plugin' ? '.plugin.js' : '.theme.css';
  const url = await showPromptDialog('install-' + type + '-url', 'Install ' + type + ' from URL', 'Enter the https:// URL of a ' + ext + ' file.', 'https://');
  if (url === null) return null;
  const trimmed = url.trim();
  if (!trimmed || trimmed === 'https://') return null;
  return installWithConsent(trimmed, type, true);
}

/** M22: update flow. Shows old -> new hash (SPEC 6.1); non-registry plugin updates keep upstream's warning verbatim. */
export async function runUpdate(u: UpdateInfo, type: ModType): Promise<InstalledMod | null> {
  const c = core();
  const old = c.mods.get(u.fileName);
  const hashLines = 'SHA-256 (installed): ' + (old ? old.sha256 : 'unknown') + '\nSHA-256 (update):    ' + u.sha256;
  // SEC-2: only an update the core verified against the registry (same download URL and bytes) skips the warning
  const notRegistry = !u.verified;
  for (;;) {
    let choice: number;
    if (notRegistry) {
      const msg = "This update for " + u.installed.name + " version (v" + u.next.version + ") isn't submitted to the registry (Community Marketplace) yet, and thus has not been confirmed safe.\n\nAre you sure you want to update? It's recommended to read the source code of the update before updating.";
      choice = await dialog<number>({
        id: 'update-confirm', title: 'Confirm Update', kind: 'warning', wide: true,
        body: [h('p', { class: 'etv-modal-text etv-pre', text: msg }), h('p', { class: 'etv-modal-text etv-kv-v', text: hashLines })],
        buttons: [{ label: 'Yes', value: 0, primary: true }, { label: 'No', value: 1 }, { label: 'View Source Code', value: 2 }],
        cancelValue: 1, focusButton: 1,
      });
    } else {
      choice = await dialog<number>({
        id: 'update-confirm', title: 'Update ' + u.installed.name + '?', wide: true,
        body: [h('p', { class: 'etv-modal-text', text: 'v' + u.installed.version + ' to v' + u.next.version }), h('p', { class: 'etv-modal-text etv-kv-v', text: hashLines })],
        buttons: [{ label: 'Update', value: 0, primary: true }, { label: 'Cancel', value: 1 }, { label: 'View Source Code', value: 2 }],
        cancelValue: 1, focusButton: 1,
      });
    }
    if (choice === 2) {
      await viewSource({ title: u.next.name + ' v' + u.next.version, source: u.source, transpiled: type === 'plugin' ? () => transpiledView(u.source) : undefined, openUrl: u.updateUrl, onOpenExternal: (url) => { void showExternalNotice(url, 'link'); } });
      continue;
    }
    if (choice !== 0) return null;
    try {
      const mod = await c.mods.applyUpdate(u, c.mods.grantConsent(u));
      createToast('modUpdated', 'Updated', mod.meta.name + ' v' + mod.meta.version, 'success');
      return mod;
    } catch (e) {
      createToast('modUpdateFail', 'Update failed', errorMessage(e), 'fail', 6000);
      return null;
    }
  }
}

/** Remove an installed mod (M26 semantic: the core cleans enabledPlugins / currentTheme / settings). */
export async function removeMod(fileName: string): Promise<void> {
  const c = core();
  const mod = c.mods.get(fileName);
  const wasTheme = mod?.type === 'theme';
  const wasCurrent = c.mods.currentTheme() === fileName;
  await c.mods.uninstall(fileName);
  document.getElementById(fileName)?.remove();
  if (wasTheme && wasCurrent) document.getElementById('activeTheme')?.remove();
}

export async function confirmRemove(fileName: string, name: string): Promise<boolean> {
  return dialog<boolean>({
    id: 'remove-mod', title: 'Remove "' + name + '"?',
    body: [h('p', { class: 'etv-modal-text', text: fileName + ' and its saved settings will be deleted.' })],
    buttons: [{ label: 'Remove', value: true, danger: true }, { label: 'Cancel', value: false, primary: true }],
    cancelValue: false, focusButton: 1,
  });
}

export { showAlertDialog };
