// Plugin settings store: port of upstream controllers/api/SettingsApiController.ts + preload/api/settings.ts
// (validation) with values in IndexedDB instead of <name>.plugin.json. Return/reject semantics are kept.
import type { PluginSettingsStore } from './types';
import type { ModStore } from './storage';
import { createLogger } from './log';

const log = createLogger('pluginSettings');

type Values = Record<string, unknown>;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** Port of upstream isValidPluginSchema (preload/api/settings.ts). */
export function isValidPluginSchema(schema: unknown): boolean {
  if (!Array.isArray(schema)) return false;
  return schema.every((item: any) => {
    if (typeof item !== 'object' || item === null) return false;
    if (typeof item.key !== 'string' || item.key.trim() === '') return false;
    if (typeof item.label !== 'string') return false;
    const validTypes = ['input', 'toggle', 'select'];
    if (!validTypes.includes(item.type)) return false;
    if (item.description !== undefined && typeof item.description !== 'string') return false;
    if (item.type === 'select') {
      if (!Array.isArray(item.options)) return false;
      const validOptions = item.options.every((opt: any) =>
        typeof opt === 'object' && opt !== null && typeof opt.label === 'string' && 'value' in opt);
      if (!validOptions) return false;
    }
    return true;
  });
}

export interface PluginSettingsInternal extends PluginSettingsStore {
  /** Removes stored values and schema of a plugin (used on uninstall, M26). */
  purge(plugin: string): Promise<void>;
}

/**
 * @param getStore  resolves the opened ModStore (after mods.ready())
 * @param hasPlugin true when `<plugin>.plugin.js` is installed (upstream: "Plugin file not found.")
 */
export function createPluginSettings(
  getStore: () => Promise<ModStore>,
  hasPlugin: (plugin: string) => boolean,
): PluginSettingsInternal {
  const schemas = new Map<string, unknown[]>();
  const callbacks = new Map<string, (all: Values) => void>();
  const cache = new Map<string, Values>();
  const chains = new Map<string, Promise<unknown>>();

  const missing = (plugin: string) => new Error('No config found (' + plugin + '.plugin.json)!');

  // serialize read-modify-write per plugin
  function enqueue<T>(plugin: string, job: () => Promise<T>): Promise<T> {
    const prev = chains.get(plugin) || Promise.resolve();
    const next = prev.then(job, job);
    chains.set(plugin, next.catch(() => undefined));
    return next;
  }

  async function load(plugin: string): Promise<Values | null> {
    if (cache.has(plugin)) return cache.get(plugin) as Values;
    const store = await getStore();
    const v = await store.getSettings(plugin);
    if (v) cache.set(plugin, v);
    return v;
  }

  async function create(plugin: string): Promise<Values> {
    const store = await getStore();
    const empty: Values = {};
    await store.putSettings(plugin, empty);
    cache.set(plugin, empty);
    return empty;
  }

  const api: PluginSettingsInternal = {
    get(plugin, key) {
      return enqueue(plugin, async () => {
        const cfg = await load(plugin);
        if (!cfg) {
          log.warn('No config found for plugin ' + plugin);
          await create(plugin);
          throw missing(plugin);
        }
        return Object.prototype.hasOwnProperty.call(cfg, key) ? (cfg[key] ?? null) : null;
      });
    },

    getAll(plugin) {
      return enqueue(plugin, async () => {
        const cfg = await load(plugin);
        if (!cfg) {
          log.warn('No config found for plugin ' + plugin);
          await create(plugin);
          throw missing(plugin);
        }
        return JSON.parse(JSON.stringify(cfg)) as Values;
      });
    },

    save(plugin, key, value) {
      if (typeof plugin !== 'string' || typeof key !== 'string' || FORBIDDEN_KEYS.has(key)) return Promise.resolve(false);
      return enqueue(plugin, async () => {
        let cfg = await load(plugin);
        if (!cfg) {
          log.info('No config found for plugin ' + plugin + '. Creating new config with setting ' + key + '.');
          cfg = {};
        }
        const next: Values = JSON.parse(JSON.stringify({ ...cfg, [key]: value === undefined ? null : value }));
        const store = await getStore();
        await store.putSettings(plugin, next);
        cache.set(plugin, next);
        const cb = callbacks.get(plugin);
        if (cb) {
          try { cb(JSON.parse(JSON.stringify(next))); } catch (e) { log.error('onSettingsSaved callback threw: ' + (e as Error).message); }
        }
        return true;
      });
    },

    onSaved(plugin, cb) {
      // upstream removeAllListeners(channel) then on(channel): the new callback replaces the previous one
      callbacks.set(plugin, cb);
    },

    registerSchema(plugin, schema) {
      if (typeof plugin !== 'string' || !isValidPluginSchema(schema)) {
        log.error('Invalid plugin options schema provided by ' + String(plugin) + '. Registration failed.');
        return Promise.reject(new Error('Invalid plugin options schema. Ensure it follows the correct structure.'));
      }
      if (!hasPlugin(plugin)) {
        log.error('Plugin file not found for registering options: ' + plugin + '.plugin.js');
        return Promise.reject(new Error('Plugin file not found.'));
      }
      return enqueue(plugin, async () => {
        if (!(await load(plugin))) {
          log.info('No config found for plugin ' + plugin + '. Creating new config.');
          await create(plugin);
        }
        if (schemas.has(plugin)) {
          // upstream rejects with a string here
          throw 'Plugin ' + plugin + ' already has a settings schema registered!'; // eslint-disable-line no-throw-literal
        }
        schemas.set(plugin, JSON.parse(JSON.stringify(schema)) as unknown[]);
        return true as const;
      });
    },

    getSchema(plugin) {
      return schemas.get(plugin) || null;
    },

    clearSchema(plugin) {
      return schemas.delete(plugin);
    },

    async purge(plugin) {
      await enqueue(plugin, async () => {
        const store = await getStore();
        await store.deleteSettings(plugin);
        cache.delete(plugin);
        schemas.delete(plugin);
        callbacks.delete(plugin);
      });
    },
  };
  return api;
}
