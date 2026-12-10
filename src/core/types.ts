// Contract types (SPEC 4.6). Binding: do not change without the PM.
export type ModType = 'plugin' | 'theme';
export interface MetaData { name: string; description: string; author: string; version: string;
  updateUrl?: string; source?: string; license?: string; homepage?: string; requirements?: string[]; }
export interface RegistryEntry { name: string; description: string; author: string; version?: string;
  preview?: string; download: string; repo?: string; }
export interface InstalledMod { fileName: string; type: ModType; source: string; meta: MetaData;
  installedFrom: string | null; registryVersion: string | null; sha256: string; installedAt: number; updatedAt: number; }
export interface PendingMod { fileName: string; type: ModType; source: string; meta: MetaData;
  url: string; sha256: string; bytes: number; inRegistry: boolean; registryVersion: string | null; }
export interface UpdateInfo { fileName: string; installed: MetaData; next: MetaData; source: string;
  sha256: string; updateUrl: string; registryVersion: string | null; inRegistry: boolean;
  /** true only when the update bytes were downloaded from the registry's own download URL for this mod (SEC-2). */
  verified: boolean; }
/** Opaque, single-use proof that the user consented to one specific PendingMod/UpdateInfo (SEC-3). Only `mods.grantConsent` makes one. */
export interface ConsentGrant { readonly __etvConsent: true; }
export type ErrorCode = 'NETWORK' | 'CORS_BLOCKED' | 'HTTP' | 'TOO_LARGE' | 'NOT_HTTPS' | 'INVALID_NAME'
  | 'INVALID_METADATA' | 'STORAGE' | 'NOT_FOUND' | 'SERVICE_UNAVAILABLE' | 'EXTERNAL_BLOCKED';
export class EnhancedError extends Error {
  code: ErrorCode;
  constructor(code: ErrorCode, message?: string) {
    super(message || code);
    this.name = 'EnhancedError';
    this.code = code;
  }
}

export interface StartupInfo {
  path: 'early' | 'fallback' | null;
  reason: 'unavailable' | 'xhr' | 'size' | 'compile' | 'timeout' | null;
  earlyStartMs: number | null; workerReadyMs: number | null; readMs: number | null; compileMs: number | null;
  moduleAtMs: number | null; wasmBytes: number | null; initWaitMs: number | null; coreReadyMs: number | null;
  domContentLoadedMs: number | null;
}
export interface Platform {
  readonly isWebOS: boolean; readonly chromiumMajor: number | null;
  deepLink(): string | null;
  onRelaunch(cb: (deepLink: string | null) => void): void;
  onKeyboardVisibility(cb: (v: boolean) => void): void; isKeyboardVisible(): boolean;
  onPointerVisibility(cb: (v: boolean) => void): void;
  /** Always rejects with EnhancedError('EXTERNAL_BLOCKED'): nothing ever leaves the app (SPEC 9.3). The UI shows a notice instead. */
  openExternal(url: string): Promise<void>; exit(): void;
  /** Last 30 one-shot luna responses (no parameters, no payloads). For the TV Diagnostics page (SPEC 9.2). */
  lunaTrace(): ReadonlyArray<{ t: number; uri: string; method: string; ok: boolean; returnValue: unknown; errorCode: unknown }>;
  /** Build label shown in Diagnostics, e.g. '1.3.0-beta.2' (esbuild define __ETV_BUILD__). */
  readonly buildLabel: string;
  deviceInfo(): Promise<{ modelName?: string; sdkVersion?: string; firmwareVersion?: string; chromium?: string; uhd?: boolean }>;
  /** Calls webOSSystem/PalmSystem.deactivate() if present (must run inside a trusted key/click handler). true = called. Never throws. */
  minimize(): boolean;
  /** Frozen, whitelisted snapshot of the early-compile status and startup timings (SPEC 10.2.3). */
  startupInfo(): Readonly<StartupInfo>;
}
export interface Prefs { get(key: string): string | null; set(key: string, v: string): void;
  getBool(key: string, def: boolean): boolean; onChange(cb: (key: string) => void): () => void; }
export interface ModManager {
  ready(): Promise<void>;
  list(type: ModType): InstalledMod[];
  get(fileName: string): InstalledMod | null; isInstalled(fileName: string): boolean;
  fetchRegistry(force?: boolean): Promise<{ plugins: RegistryEntry[]; themes: RegistryEntry[] }>;
  download(url: string, type: ModType): Promise<PendingMod>;
  /** `grant` must come from grantConsent(p), called by the consent dialog after the user said yes. */
  install(p: PendingMod, grant: ConsentGrant): Promise<InstalledMod>;
  /** Call only after the user confirmed `target` (a PendingMod from download() or an UpdateInfo from checkUpdate()). Single use. */
  grantConsent(target: PendingMod | UpdateInfo): ConsentGrant;
  uninstall(fileName: string): Promise<void>;
  /** Fetches the mod's updateUrl. `userInitiated: true` always fetches. Otherwise it only runs when the
   *  'checkForUpdatesOnStartup' pref is on, and at most once per mod per session (the result is cached). */
  checkUpdate(fileName: string, o?: { userInitiated?: boolean }): Promise<UpdateInfo | null>;
  applyUpdate(u: UpdateInfo, grant: ConsentGrant): Promise<InstalledMod>;
  enabledPlugins(): string[]; setPluginEnabled(fileName: string, on: boolean): void;
  currentTheme(): string; setCurrentTheme(fileNameOrDefault: string): void;
  onChange(cb: () => void): () => void;
}
export interface PluginSettingsStore {
  get(plugin: string, key: string): Promise<unknown>; getAll(plugin: string): Promise<Record<string, unknown>>;
  save(plugin: string, key: string, value: unknown): Promise<boolean>;
  onSaved(plugin: string, cb: (all: Record<string, unknown>) => void): void;
  registerSchema(plugin: string, schema: unknown): Promise<true>;
  getSchema(plugin: string): unknown[] | null; clearSchema(plugin: string): boolean;
}
export interface StremioBridge { whenReady(): Promise<void>; getState<T = any>(model: string): Promise<T>;
  dispatch(action: object, model?: string): Promise<void>; encodeStream(stream: object): Promise<string>;
  onNewState(cb: (args: unknown) => void): () => void; reloadStreamingServer(): void; }
export interface Updater { check(): Promise<{ current: string; latest: string; hasUpdate: boolean; notes: string }>; }
export interface Net { fetchText(url: string, o?: { timeoutMs?: number; maxBytes?: number }):
  Promise<{ status: number; finalUrl: string; text: string; sha256: string; via: 'direct' | 'service' }>; }
export interface Logger { info(m: string): void; warn(m: string): void; error(m: string): void; }
export interface EnhancedCore {
  readonly version: { port: '1.3.12'; enhanced: '1.3.0'; stremioWeb: '6.1.3' };
  boot(): void; platform: Platform; prefs: Prefs; mods: ModManager; pluginSettings: PluginSettingsStore;
  stremio: StremioBridge; updater: Updater; net: Net;
  parseMetadata(text: string): MetaData | null; isNewerVersion(a: string, b: string): boolean;
  logger(scope: string): Logger;
}
