// Update check (F22) and deep links (F04). The TV port cannot install an update itself (F23).
import { core, h } from './dom';
import { dialog, showAlertDialog } from './overlays';
import { errorMessage } from './modsui';
import { showExternalNotice } from './external';

export const RELEASES_PAGE = 'https://github.com/REVENGE977/stremio-enhanced-community/releases/latest';

/** Same flow as upstream Updater.checkForUpdates; release notes are escaped plain text. */
export async function checkForUpdates(showNoUpdatePrompt: boolean): Promise<boolean> {
  const c = core();
  try {
    const r = await c.updater.check();
    if (r.hasUpdate) {
      c.logger('Updater').info('Update available: v' + r.latest + ' (current: v' + r.current + ')');
      const notes = h('pre', { class: 'etv-source', tabindex: 0, attrs: { 'data-etv-scroll': '1' }, text: r.notes || 'No release notes available.' });
      const choice = await dialog<'view' | 'ignore'>({
        id: 'update-available', title: 'Update Available for Stremio Enhanced!', wide: true,
        body: [
          h('p', { class: 'etv-modal-text', text: 'Update ' + r.latest + ': ' + r.current + ' -> ' + r.latest }),
          h('p', { class: 'etv-modal-text etv-warn', text: 'This TV port cannot install updates by itself: it must be rebuilt and installed again from a PC (ares-install). The upstream desktop installers do not apply to webOS.' }),
          h('div', { class: 'etv-update-notes', style: 'height:32vh;display:flex;flex-direction:column;' }, notes),
        ],
        buttons: [{ label: 'Ignore', value: 'ignore' }, { label: 'View on GitHub', value: 'view', primary: true }],
        cancelValue: 'ignore', focusButton: 1,
      });
      if (choice === 'view') await showExternalNotice(RELEASES_PAGE, 'link');
      return true;
    }
    if (showNoUpdatePrompt) {
      await showAlertDialog('info', 'No update available!', "You're running the latest version (v" + r.current + ').', ['OK']);
    }
    return false;
  } catch (e) {
    c.logger('Updater').error('Failed to check for updates: ' + errorMessage(e));
    if (showNoUpdatePrompt) {
      await showAlertDialog('error', 'Update check failed', 'Could not check for updates. Please check your internet connection.', ['OK']);
    }
    return false;
  }
}

// ---- deep links (F04) ----------------------------------------------------------------------------
const ROUTE_RE = /^\/(detail|discover|library|search|board|calendar|addons|player|settings)(\/|$)/;
const SAFE_PATH = /^[A-Za-z0-9/_%:.\-?=&+~!*'(),;@]*$/;

/** Maps a stremio:// (or addon manifest) link to an in-app hash route, or null when it has no app route. */
export function stremioRoute(url: string | null): string | null {
  if (!url) return null;
  const log = core().logger('DeepLink');
  try {
    const clean = url.trim();
    if (/\/manifest\.json(\?.*)?$/i.test(clean) && /^(stremio|https?):\/\//i.test(clean)) {
      log.info('Addon manifest deep link');
      return '#/addons?addon=' + encodeURIComponent(clean);
    }
    const m = clean.match(/^stremio:\/\/([^/?#]*)([^?#]*)((?:\?[^#]*)?)/i);
    if (!m) return null;
    const path = (m[1] ? '/' + m[1] : '') + m[2];
    if (!ROUTE_RE.test(path) || !SAFE_PATH.test(path + m[3])) { log.warn('Ignored deep link with unsupported target'); return null; }
    return path === '/board' || path === '/board/' ? '#/' : '#' + path + m[3];
  } catch (e) {
    log.error('Invalid deep link: ' + e);
    return null;
  }
}

export function handleDeepLink(url: string | null): void {
  const route = stremioRoute(url);
  if (route) location.hash = route;
}

export function installDeepLinks(): void {
  const c = core();
  handleDeepLink(c.platform.deepLink());
  c.platform.onRelaunch((url) => handleDeepLink(url));
}
