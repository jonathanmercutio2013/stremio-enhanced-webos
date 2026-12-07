// Storage adapters (SPEC 4.5).
//  * Prefs: localStorage with upstream key names.
//  * ModStore: IndexedDB `enhancedtv` v1 { mods: keyPath fileName, pluginSettings: keyPath plugin },
//    with a localStorage fallback (`enhancedtv.mod.<fileName>`, `enhancedtv.settings.<plugin>`) only when IndexedDB
//    cannot be opened.
import { EnhancedError } from './types';
import type { InstalledMod, Prefs } from './types';
import { createLogger } from './log';

const log = createLogger('storage');

export const DB_NAME = 'enhancedtv';
export const DB_VERSION = 1;
export const LS_MOD_PREFIX = 'enhancedtv.mod.';
export const LS_SETTINGS_PREFIX = 'enhancedtv.settings.';

// ---------------------------------------------------------------------------------------------------------------
// Prefs (localStorage)
// ---------------------------------------------------------------------------------------------------------------
function ls(): Storage | null {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null; // access can throw (privacy modes)
  }
}

export function createPrefs(): Prefs {
  const listeners = new Set<(key: string) => void>();
  const memory = new Map<string, string>(); // only used if localStorage is unusable
  const emit = (key: string) => {
    for (const cb of Array.from(listeners)) {
      try { cb(key); } catch (e) { log.error('pref listener failed: ' + (e as Error).message); }
    }
  };
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('storage', (e: StorageEvent) => { if (e.key) emit(e.key); });
  }
  const prefs: Prefs = {
    get(key: string): string | null {
      const s = ls();
      if (s) {
        try { return s.getItem(key); } catch { /* fall through */ }
      }
      return memory.has(key) ? (memory.get(key) as string) : null;
    },
    set(key: string, v: string): void {
      const value = String(v);
      const s = ls();
      let stored = false;
      if (s) {
        try { s.setItem(key, value); stored = true; } catch (e) {
          log.warn('localStorage write failed for ' + key + ': ' + (e as Error).message);
        }
      }
      if (!stored) memory.set(key, value);
      emit(key);
    },
    getBool(key: string, def: boolean): boolean {
      const v = prefs.get(key);
      if (v === null) return def;
      return v === 'true';
    },
    onChange(cb: (key: string) => void): () => void {
      listeners.add(cb);
      return () => { listeners.delete(cb); };
    },
  };
  return prefs;
}

// ---------------------------------------------------------------------------------------------------------------
// ModStore
// ---------------------------------------------------------------------------------------------------------------
export interface SettingsRecord { plugin: string; values: Record<string, unknown>; }

export interface ModStore {
  readonly backend: 'indexeddb' | 'localstorage';
  open(): Promise<void>;
  allMods(): Promise<InstalledMod[]>;
  putMod(mod: InstalledMod): Promise<void>;
  deleteMod(fileName: string): Promise<void>;
  getSettings(plugin: string): Promise<Record<string, unknown> | null>;
  putSettings(plugin: string, values: Record<string, unknown>): Promise<void>;
  deleteSettings(plugin: string): Promise<void>;
}

function storageError(what: string, e: unknown): EnhancedError {
  const err = e as { name?: string; message?: string } | undefined;
  const quota = err && (err.name === 'QuotaExceededError' || /quota/i.test(err.message || ''));
  return new EnhancedError('STORAGE', what + (quota ? ': storage quota exceeded' : ': ' + ((err && err.message) || String(e))));
}

function reqResult<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('transaction aborted'));
  });
}

class IdbModStore implements ModStore {
  readonly backend = 'indexeddb' as const;
  constructor(private db: IDBDatabase) {}

  static openDb(timeoutMs = 8000): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const idb = globalThis.indexedDB;
      if (!idb) { reject(new Error('indexedDB unavailable')); return; }
      let settled = false;
      const timer = setTimeout(() => { if (!settled) { settled = true; reject(new Error('indexedDB open timed out')); } }, timeoutMs);
      let req: IDBOpenDBRequest;
      try { req = idb.open(DB_NAME, DB_VERSION); } catch (e) { clearTimeout(timer); reject(e); return; }
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('mods')) db.createObjectStore('mods', { keyPath: 'fileName' });
        if (!db.objectStoreNames.contains('pluginSettings')) db.createObjectStore('pluginSettings', { keyPath: 'plugin' });
      };
      req.onsuccess = () => {
        clearTimeout(timer);
        if (settled) { req.result.close(); return; }
        settled = true;
        const db = req.result;
        db.onversionchange = () => db.close();
        resolve(db);
      };
      req.onerror = () => { clearTimeout(timer); if (!settled) { settled = true; reject(req.error); } };
      req.onblocked = () => { /* wait for the timeout */ };
    });
  }

  async open(): Promise<void> { /* opened by the factory */ }

  async allMods(): Promise<InstalledMod[]> {
    try {
      const tx = this.db.transaction('mods', 'readonly');
      const all = await reqResult(tx.objectStore('mods').getAll());
      return all as InstalledMod[];
    } catch (e) { throw storageError('Could not read installed mods', e); }
  }
  async putMod(mod: InstalledMod): Promise<void> {
    try {
      const tx = this.db.transaction('mods', 'readwrite');
      tx.objectStore('mods').put(mod);
      await txDone(tx);
    } catch (e) { throw storageError('Could not save mod', e); }
  }
  async deleteMod(fileName: string): Promise<void> {
    try {
      const tx = this.db.transaction('mods', 'readwrite');
      tx.objectStore('mods').delete(fileName);
      await txDone(tx);
    } catch (e) { throw storageError('Could not delete mod', e); }
  }
  async getSettings(plugin: string): Promise<Record<string, unknown> | null> {
    try {
      const tx = this.db.transaction('pluginSettings', 'readonly');
      const rec = (await reqResult(tx.objectStore('pluginSettings').get(plugin))) as SettingsRecord | undefined;
      return rec && rec.values && typeof rec.values === 'object' ? rec.values : null;
    } catch (e) { throw storageError('Could not read plugin settings', e); }
  }
  async putSettings(plugin: string, values: Record<string, unknown>): Promise<void> {
    try {
      const tx = this.db.transaction('pluginSettings', 'readwrite');
      tx.objectStore('pluginSettings').put({ plugin, values });
      await txDone(tx);
    } catch (e) { throw storageError('Could not save plugin settings', e); }
  }
  async deleteSettings(plugin: string): Promise<void> {
    try {
      const tx = this.db.transaction('pluginSettings', 'readwrite');
      tx.objectStore('pluginSettings').delete(plugin);
      await txDone(tx);
    } catch (e) { throw storageError('Could not delete plugin settings', e); }
  }
}

class LocalStorageModStore implements ModStore {
  readonly backend = 'localstorage' as const;
  async open(): Promise<void> { /* nothing */ }
  private s(): Storage {
    const s = ls();
    if (!s) throw new EnhancedError('STORAGE', 'No storage available');
    return s;
  }
  async allMods(): Promise<InstalledMod[]> {
    const s = this.s();
    const out: InstalledMod[] = [];
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k && k.startsWith(LS_MOD_PREFIX)) {
        try { out.push(JSON.parse(s.getItem(k) as string)); } catch { log.warn('skipping unreadable mod record'); }
      }
    }
    return out;
  }
  async putMod(mod: InstalledMod): Promise<void> {
    try { this.s().setItem(LS_MOD_PREFIX + mod.fileName, JSON.stringify(mod)); } catch (e) { throw storageError('Could not save mod', e); }
  }
  async deleteMod(fileName: string): Promise<void> { this.s().removeItem(LS_MOD_PREFIX + fileName); }
  async getSettings(plugin: string): Promise<Record<string, unknown> | null> {
    const raw = this.s().getItem(LS_SETTINGS_PREFIX + plugin);
    if (raw === null) return null;
    try {
      const v = JSON.parse(raw);
      return v && typeof v === 'object' ? v : null;
    } catch { return null; }
  }
  async putSettings(plugin: string, values: Record<string, unknown>): Promise<void> {
    try { this.s().setItem(LS_SETTINGS_PREFIX + plugin, JSON.stringify(values)); } catch (e) { throw storageError('Could not save plugin settings', e); }
  }
  async deleteSettings(plugin: string): Promise<void> { this.s().removeItem(LS_SETTINGS_PREFIX + plugin); }
}

/** IndexedDB first; localStorage fallback if the database cannot be opened. */
export async function openModStore(): Promise<ModStore> {
  try {
    const db = await IdbModStore.openDb();
    return new IdbModStore(db);
  } catch (e) {
    log.warn('IndexedDB unavailable, falling back to localStorage: ' + ((e as Error) && (e as Error).message));
    return new LocalStorageModStore();
  }
}
