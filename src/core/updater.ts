// Updater (F22): compares the upstream Enhanced release against the last upstream version reviewed for the TV (SPEC 1.4, 2.1).
// 1.3.1 (2026-12-13) reviewed for beta.23: desktop-only changes (Discord, external players, tray, mpv, windows, Flatpak);
// its mpv command allowlist is already how the TV plugin shim works (pause/time-pos/volume/mute/speed only).
import { EnhancedError } from './types';
import type { Net, Updater } from './types';
import { isNewerVersion } from './meta';
import { createLogger } from './log';

const log = createLogger('Updater');

export const BASE_VERSION = '1.3.1';
// CORS-enabled equivalent of the desktop URL (github.com/.../raw/main/version 301-redirects without ACAO)
export const VERSION_CHECK_URL =
  'https://raw.githubusercontent.com/REVENGE977/stremio-enhanced-community/main/version';
export const RELEASES_API = 'https://api.github.com/repos/REVENGE977/stremio-enhanced-community/releases/latest';
const VERSION_RE = /^v?\d+(\.\d+){0,3}$/;

export function createUpdater(net: Net): Updater {
  async function getLatestVersion(): Promise<string> {
    const res = await net.fetchText(VERSION_CHECK_URL, { maxBytes: 1024 });
    const version = res.text.trim();
    if (!VERSION_RE.test(version)) throw new EnhancedError('INVALID_METADATA', 'The version file is not a version number');
    log.info('Latest version available: v' + version.replace(/^v/, ''));
    return version.replace(/^v/, '');
  }

  async function getReleaseNotes(): Promise<string> {
    try {
      const res = await net.fetchText(RELEASES_API, { maxBytes: 512 * 1024 });
      const data = JSON.parse(res.text) as { body?: unknown };
      return typeof data.body === 'string' && data.body ? data.body : 'No release notes available.';
    } catch (e) {
      log.error('Failed to fetch release notes: ' + ((e as Error).message || 'unknown'));
      return 'Could not load release notes.';
    }
  }

  return {
    async check() {
      const latest = await getLatestVersion(); // throws on failure (UI shows "Update check failed")
      const hasUpdate = isNewerVersion(latest, BASE_VERSION);
      // notes are only shown in the update modal, so only fetched when there is an update (as upstream)
      const notes = hasUpdate ? await getReleaseNotes() : '';
      return { current: BASE_VERSION, latest, hasUpdate, notes };
    },
  };
}
