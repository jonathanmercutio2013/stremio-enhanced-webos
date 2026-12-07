// Mod manager: port of upstream core/ModManager.ts + the localStorage handling of modController/settings, with mods
// kept in IndexedDB (SPEC 4.5) and the install/consent flow of SPEC 6 (download() validates, install() saves).
import { EnhancedError } from './types';
import type {
  ConsentGrant, InstalledMod, MetaData, ModManager, ModType, Net, PendingMod, Prefs, RegistryEntry, UpdateInfo,
} from './types';
import type { ModStore } from './storage';
import { parseMetadata, isNewerVersion } from './meta';
import { sha256Hex, utf8 } from './sha256';
import { createLogger } from './log';

const log = createLogger('ModManager');

export const FILE_EXTENSIONS = { THEME: '.theme.css', PLUGIN: '.plugin.js' } as const;
export const REGISTRY_URL =
  'https://raw.githubusercontent.com/REVENGE977/stremio-enhanced-registry/refs/heads/main/registry.json';
export const KEYS = {
  ENABLED_PLUGINS: 'enabledPlugins',
  CURRENT_THEME: 'currentTheme',
} as const;
const MAX_MOD_BYTES = 2 * 1024 * 1024;
const FILE_NAME_RE = /^[A-Za-z0-9._-]+$/;

export function modTypeOf(fileName: string): ModType | null {
  if (fileName.endsWith(FILE_EXTENSIONS.PLUGIN)) return 'plugin';
  if (fileName.endsWith(FILE_EXTENSIONS.THEME)) return 'theme';
  return null;
}

/** `[A-Za-z0-9._-]` names ending in .plugin.js/.theme.css (and matching `type`). */
export function validateFileName(fileName: string, type: ModType): void {
  const ext = type === 'plugin' ? FILE_EXTENSIONS.PLUGIN : FILE_EXTENSIONS.THEME;
  if (!FILE_NAME_RE.test(fileName) || fileName === ext || fileName.startsWith('.') || !fileName.endsWith(ext)
    || fileName.includes('..')) {
    throw new EnhancedError('INVALID_NAME', 'Invalid file name: it must end with ' + ext + ' and use only A-Z a-z 0-9 . _ -');
  }
}

function basenameOf(u: URL): string {
  const parts = u.pathname.split('/');
  const last = parts[parts.length - 1] || '';
  try { return decodeURIComponent(last); } catch { return last; }
}

function str(v: unknown): string { return typeof v === 'string' ? v : ''; }

function normalizeRegistry(raw: unknown): { plugins: RegistryEntry[]; themes: RegistryEntry[] } {
  const take = (list: unknown): RegistryEntry[] => {
    if (!Array.isArray(list)) return [];
    const out: RegistryEntry[] = [];
    for (const it of list) {
      if (!it || typeof it !== 'object') continue;
      const o = it as Record<string, unknown>;
      const download = str(o.download);
      if (!download || !/^https:\/\//i.test(download)) continue;
      const entry: RegistryEntry = {
        name: str(o.name), description: str(o.description), author: str(o.author), download,
      };
      if (typeof o.version === 'string') entry.version = o.version;
      if (typeof o.preview === 'string' && /^https:\/\//i.test(o.preview)) entry.preview = o.preview;
      if (typeof o.repo === 'string') entry.repo = o.repo;
      out.push(entry);
    }
    return out;
  };
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return { plugins: take(r.plugins), themes: take(r.themes) };
}

/** Canonical form for URL equality: scheme, host, port, path and query as the URL parser normalizes them; the fragment is ignored. */
export function canonicalUrl(url: string): string | null {
  try { const u = new URL(url); u.hash = ''; return u.protocol === 'https:' ? u.href : null; } catch { return null; }
}

/** SEC-1: a registry entry matches only when its download URL equals the full URL (not just the file name). */
export function findRegistryEntry(list: RegistryEntry[], url: string): RegistryEntry | null {
  const want = canonicalUrl(url);
  if (!want) return null;
  for (const e of list) if (canonicalUrl(e.download) === want) return e;
  return null;
}

const BOM = String.fromCharCode(0xfeff);

/** SEC-5: the text that is displayed, hashed, stored and executed is one and the same string (BOM removed, invalid UTF-8 refused). */
async function codeText(res: { text: string; sha256: string }): Promise<{ text: string; sha256: string; bytes: number }> {
  let text = res.text;
  if (res.sha256 && res.sha256 !== await sha256Hex(utf8(text))) {
    throw new EnhancedError('INVALID_METADATA', 'The file is not valid UTF-8 text');
  }
  if (text.startsWith(BOM)) text = text.slice(1);
  const raw = utf8(text);
  return { text, sha256: await sha256Hex(raw), bytes: raw.length };
}

export interface ModManagerInternal extends ModManager {
  /** hook used by the plugin settings store to purge values on uninstall */
  setPurgeHook(fn: (pluginBaseName: string) => Promise<void>): void;
}

export function createModManager(opts: {
  openStore: () => Promise<ModStore>;
  prefs: Prefs;
  net: Net;
}): ModManagerInternal {
  const { prefs, net } = opts;
  const cache = new Map<string, InstalledMod>();
  const listeners = new Set<() => void>();
  let store: ModStore | null = null;
  let readyPromise: Promise<void> | null = null;
  let registryCache: { plugins: RegistryEntry[]; themes: RegistryEntry[] } | null = null;
  let registryInflight: Promise<{ plugins: RegistryEntry[]; themes: RegistryEntry[] }> | null = null;
  let purgeHook: ((p: string) => Promise<void>) | null = null;
  let loaded = false;
  // SEC-3: only objects produced by download()/checkUpdate() can be installed, and only with a single-use grant
  // made for that exact object and content hash. These maps are module-private: page scripts cannot reach them.
  const issued = new WeakMap<object, { kind: 'install' | 'update'; fileName: string; sha256: string }>();
  const grants = new WeakMap<object, { target: object; sha256: string; used: boolean }>();
  const updateChecks = new Map<string, Promise<UpdateInfo | null>>();
  async function consume(target: object, grant: ConsentGrant, kind: 'install' | 'update', source: string): Promise<void> {
    const info = issued.get(target);
    const g = grant && typeof grant === 'object' ? grants.get(grant as object) : undefined;
    if (!info || info.kind !== kind) throw new EnhancedError('NOT_FOUND', 'Not a downloaded item: install is only possible from download()/checkUpdate() results');
    if (!g || g.used || g.target !== target) throw new EnhancedError('NOT_FOUND', 'Consent is required: no valid single-use consent grant');
    g.used = true;
    const now = await sha256Hex(utf8(source));
    if (now !== info.sha256 || now !== g.sha256) throw new EnhancedError('INVALID_METADATA', 'The content changed after it was shown for consent');
  }

  const emit = () => {
    for (const cb of Array.from(listeners)) {
      try { cb(); } catch (e) { log.error('change listener threw: ' + (e as Error).message); }
    }
  };

  async function needStore(): Promise<ModStore> {
    await mm.ready();
    return store as ModStore;
  }

  function normalizeRecord(rec: any): InstalledMod | null {
    if (!rec || typeof rec.fileName !== 'string' || typeof rec.source !== 'string') return null;
    const type = modTypeOf(rec.fileName);
    if (!type) return null;
    const meta: MetaData | null = rec.meta && typeof rec.meta === 'object' && rec.meta.name ? rec.meta : parseMetadata(rec.source);
    if (!meta) return null;
    return {
      fileName: rec.fileName,
      type,
      source: rec.source,
      meta,
      installedFrom: typeof rec.installedFrom === 'string' ? rec.installedFrom : null,
      registryVersion: typeof rec.registryVersion === 'string' ? rec.registryVersion : null,
      sha256: typeof rec.sha256 === 'string' ? rec.sha256 : '',
      installedAt: Number(rec.installedAt) || 0,
      updatedAt: Number(rec.updatedAt) || 0,
    };
  }

  function readEnabled(): string[] {
    const raw = prefs.get(KEYS.ENABLED_PLUGINS);
    if (!raw) return [];
    try {
      const v = JSON.parse(raw);
      return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
    } catch { return []; }
  }

  function writeEnabled(list: string[]) {
    prefs.set(KEYS.ENABLED_PLUGINS, JSON.stringify(Array.from(new Set(list))));
  }

  async function registry(): Promise<{ plugins: RegistryEntry[]; themes: RegistryEntry[] }> {
    return mm.fetchRegistry();
  }

  async function registryInfo(url: string, type: ModType): Promise<{ inRegistry: boolean; registryVersion: string | null }> {
    try {
      const reg = await registry();
      const e = findRegistryEntry(type === 'plugin' ? reg.plugins : reg.themes, url);
      return e ? { inRegistry: true, registryVersion: e.version ?? null } : { inRegistry: false, registryVersion: null };
    } catch (e) {
      log.warn('registry unavailable while matching a download: ' + ((e as EnhancedError).code || (e as Error).message));
      return { inRegistry: false, registryVersion: null };
    }
  }

  async function doCheckUpdate(fileName: string): Promise<UpdateInfo | null> {
    await mm.ready();
    const inst = cache.get(fileName);
    if (!inst) return null;
    const installed = inst.meta;
    if (!installed.updateUrl || installed.updateUrl === 'none') return null;
    try {
      const res = await net.fetchText(installed.updateUrl, { maxBytes: MAX_MOD_BYTES });
      const code = await codeText(res);
      const next = parseMetadata(code.text);
      if (!next) {
        log.warn('Failed to check for updates for ' + inst.type + ' ' + installed.name + '. The provided updateUrl leads to content with invalid metadata.');
        return null;
      }
      if (!isNewerVersion(next.version, installed.version)) return null;
      log.info('New update found for ' + inst.type + ' ' + installed.name + ' (v' + installed.version + ' -> v' + next.version + ')');
      // SEC-2: registry-verified only if these bytes came from the registry's own download URL (full URL equality),
      // never because the file claims the registry's version number.
      const reg = await registryInfo(installed.updateUrl, inst.type);
      const info: UpdateInfo = Object.freeze({
        fileName, installed: Object.freeze({ ...installed }), next: Object.freeze(next), source: code.text,
        sha256: code.sha256, updateUrl: installed.updateUrl,
        registryVersion: reg.registryVersion, inRegistry: reg.inRegistry, verified: reg.inRegistry,
      });
      issued.set(info, { kind: 'update', fileName, sha256: code.sha256 });
      return info;
    } catch (e) {
      log.error('Error checking updates for ' + fileName + ': ' + ((e as Error).message || 'unknown'));
      return null;
    }
  }

  const mm: ModManagerInternal = {
    setPurgeHook(fn) { purgeHook = fn; },

    ready(): Promise<void> {
      if (!readyPromise) {
        readyPromise = (async () => {
          store = await opts.openStore();
          await store.open();
          const all = await store.allMods();
          cache.clear();
          for (const rec of all) {
            const n = normalizeRecord(rec);
            if (n) cache.set(n.fileName, n);
            else log.warn('ignoring an unreadable mod record');
          }
          loaded = true;
          // upstream applyUserTheme(): a theme that no longer exists falls back to Default
          const cur = prefs.get(KEYS.CURRENT_THEME);
          if (cur && cur !== 'Default' && !cache.has(cur)) prefs.set(KEYS.CURRENT_THEME, 'Default');
          if (!cur) prefs.set(KEYS.CURRENT_THEME, 'Default');
        })().catch((e) => { readyPromise = null; throw e; });
      }
      return readyPromise;
    },

    list(type) {
      return Array.from(cache.values()).filter((m) => m.type === type)
        .sort((a, b) => a.fileName.localeCompare(b.fileName));
    },
    get(fileName) { return cache.get(fileName) || null; },
    isInstalled(fileName) { return cache.has(fileName); },

    async fetchRegistry(force = false) {
      if (!force && registryCache) return registryCache;
      if (!force && registryInflight) return registryInflight;
      const p = (async () => {
        const res = await net.fetchText(REGISTRY_URL, { maxBytes: 1024 * 1024 });
        let raw: unknown;
        try { raw = JSON.parse(res.text); } catch { throw new EnhancedError('INVALID_METADATA', 'The registry is not valid JSON'); }
        const norm = normalizeRegistry(raw);
        registryCache = norm;
        return norm;
      })();
      registryInflight = p;
      try { return await p; } finally { if (registryInflight === p) registryInflight = null; }
    },

    async download(url, type): Promise<PendingMod> {
      let u: URL;
      try { u = new URL(url); } catch { throw new EnhancedError('NOT_HTTPS', 'Invalid URL'); }
      if (u.protocol !== 'https:') throw new EnhancedError('NOT_HTTPS', 'Only https: URLs are allowed');
      const fileName = basenameOf(u);
      validateFileName(fileName, type);
      log.info('Downloading ' + type + ' ' + fileName);
      const res = await net.fetchText(u.href, { maxBytes: MAX_MOD_BYTES });
      const code = await codeText(res);
      if (code.bytes > MAX_MOD_BYTES) throw new EnhancedError('TOO_LARGE', 'The file is larger than 2 MiB');
      const meta = parseMetadata(code.text);
      if (!meta) throw new EnhancedError('INVALID_METADATA', 'The file has no valid metadata block (@name @description @author @version)');
      const reg = await registryInfo(u.href, type);
      const pending: PendingMod = Object.freeze({
        fileName, type, source: code.text, meta: Object.freeze(meta), url: u.href,
        sha256: code.sha256, bytes: code.bytes, inRegistry: reg.inRegistry, registryVersion: reg.registryVersion,
      });
      issued.set(pending, { kind: 'install', fileName, sha256: code.sha256 });
      return pending;
    },

    grantConsent(target): ConsentGrant {
      const info = issued.get(target as object);
      if (!info) throw new EnhancedError('NOT_FOUND', 'Not a downloaded item');
      const grant = Object.freeze({ __etvConsent: true as const });
      grants.set(grant, { target: target as object, sha256: info.sha256, used: false });
      return grant;
    },

    async install(p, grant): Promise<InstalledMod> {
      const s = await needStore();
      await consume(p, grant, 'install', p.source);
      validateFileName(p.fileName, p.type);
      const meta = parseMetadata(p.source);
      if (!meta) throw new EnhancedError('INVALID_METADATA', 'The file has no valid metadata block');
      if (utf8(p.source).length > MAX_MOD_BYTES) throw new EnhancedError('TOO_LARGE', 'The file is larger than 2 MiB');
      const now = Date.now();
      const prev = cache.get(p.fileName);
      const rec: InstalledMod = {
        fileName: p.fileName, type: p.type, source: p.source, meta,
        installedFrom: p.url || null, registryVersion: p.registryVersion ?? null,
        sha256: p.sha256,
        installedAt: prev ? prev.installedAt : now, updatedAt: now,
      };
      await s.putMod(rec);
      cache.set(rec.fileName, rec);
      emit();
      return rec;
    },

    async uninstall(fileName) {
      const s = await needStore();
      const type = modTypeOf(fileName);
      await s.deleteMod(fileName);
      cache.delete(fileName);
      if (type === 'plugin') {
        // M26: remove from enabledPlugins and drop its settings
        const enabled = readEnabled();
        if (enabled.includes(fileName)) writeEnabled(enabled.filter((f) => f !== fileName));
        const base = fileName.slice(0, -FILE_EXTENSIONS.PLUGIN.length);
        try { if (purgeHook) await purgeHook(base); else await s.deleteSettings(base); } catch (e) {
          log.warn('could not remove plugin settings: ' + (e as Error).message);
        }
      } else if (type === 'theme' && prefs.get(KEYS.CURRENT_THEME) === fileName) {
        prefs.set(KEYS.CURRENT_THEME, 'Default');
      }
      emit();
    },

    checkUpdate(fileName, o): Promise<UpdateInfo | null> {
      // SEC-8: fetch only on an explicit user action; otherwise only when the startup-check pref is on, once per mod per session.
      const userInitiated = !!(o && o.userInitiated);
      if (!userInitiated) {
        if (!prefs.getBool('checkForUpdatesOnStartup', true)) return Promise.resolve(null);
        const hit = updateChecks.get(fileName);
        if (hit) return hit;
      }
      const p = doCheckUpdate(fileName);
      updateChecks.set(fileName, p);
      return p;
    },

    async applyUpdate(u, grant): Promise<InstalledMod> {
      const s = await needStore();
      await consume(u, grant, 'update', u.source);
      const prev = cache.get(u.fileName);
      if (!prev) throw new EnhancedError('NOT_FOUND', 'The mod is not installed');
      const next = parseMetadata(u.source);
      if (!next) throw new EnhancedError('INVALID_METADATA', 'The update has no valid metadata block');
      if (utf8(u.source).length > MAX_MOD_BYTES) throw new EnhancedError('TOO_LARGE', 'The file is larger than 2 MiB');
      const rec: InstalledMod = {
        ...prev, source: u.source, meta: next,
        registryVersion: u.registryVersion ?? null,
        sha256: u.sha256,
        updatedAt: Date.now(),
      };
      await s.putMod(rec);
      cache.set(rec.fileName, rec);
      emit();
      return rec;
    },

    enabledPlugins() { return readEnabled(); },

    setPluginEnabled(fileName, on) {
      const list = readEnabled();
      const has = list.includes(fileName);
      if (on && !has) writeEnabled([...list, fileName]);
      else if (!on && has) writeEnabled(list.filter((f) => f !== fileName));
      else return;
      emit();
    },

    currentTheme() { return prefs.get(KEYS.CURRENT_THEME) || 'Default'; },

    setCurrentTheme(fileNameOrDefault) {
      if (fileNameOrDefault !== 'Default') {
        if (loaded && !cache.has(fileNameOrDefault)) throw new EnhancedError('NOT_FOUND', 'The theme is not installed');
        if (modTypeOf(fileNameOrDefault) !== 'theme') throw new EnhancedError('INVALID_NAME', 'Not a theme file');
      }
      prefs.set(KEYS.CURRENT_THEME, fileNameOrDefault);
      emit();
    },

    onChange(cb) {
      listeners.add(cb);
      return () => { listeners.delete(cb); };
    },
  };
  return mm;
}
