// Update check (F22) and deep links (F04). The TV port cannot install an update itself (F23).
import { core, h } from './dom';
import { dialog, showAlertDialog } from './overlays';
import { errorMessage } from './modsui';
import { showExternalNotice } from './external';
import { hintSpanish } from './profiles';

export const RELEASES_PAGE = 'https://github.com/REVENGE977/stremio-enhanced-community/releases/latest';

const SKIP_KEY = 'enhancedtv.updateSkip';
const tx = (es: string, en: string): string => (hintSpanish() ? es : en);

/** Same flow as upstream Updater.checkForUpdates; release notes are escaped plain text. On the TV the notice is about the
 *  upstream desktop app: it says what that means here (the TV build is reviewed and updated through Homebrew Channel) and
 *  can be silenced for that one version ("Don't show for this version", kept in localStorage enhancedtv.updateSkip). */
export async function checkForUpdates(showNoUpdatePrompt: boolean): Promise<boolean> {
  const c = core();
  try {
    const r = await c.updater.check();
    if (r.hasUpdate) {
      c.logger('Updater').info('Update available: v' + r.latest + ' (current: v' + r.current + ')');
      let skipped = '';
      try { skipped = localStorage.getItem(SKIP_KEY) || ''; } catch { /* ignore */ }
      if (!showNoUpdatePrompt && skipped === r.latest) return true; // silenced for this version at startup; Check For Updates still shows it
      const notes = h('pre', { class: 'etv-source', tabindex: 0, attrs: { 'data-etv-scroll': '1' }, text: r.notes || tx('Sin notas de la versión.', 'No release notes available.') });
      const choice = await dialog<'view' | 'ignore' | 'skip'>({
        id: 'update-available', title: tx('Nueva versión de Stremio Enhanced para PC', 'New Stremio Enhanced desktop version'), wide: true,
        body: [
          h('p', { class: 'etv-modal-text', text: tx('Stremio Enhanced ' + r.latest + ' (PC). Esta app de TV se basa en la ' + r.current + '.', 'Stremio Enhanced ' + r.latest + ' (desktop). This TV app is based on ' + r.current + '.') }),
          h('p', { class: 'etv-modal-text etv-warn', text: tx('Es la versión de escritorio: sus instaladores no sirven en el TV. Lo que aplique al TV se revisa y llega en una versión de esta app, que se actualiza desde Homebrew Channel.', 'This is the desktop version: its installers do not work on the TV. What applies to the TV is reviewed and comes in a release of this app, which updates through Homebrew Channel.') }),
          h('div', { class: 'etv-update-notes', style: 'height:32vh;display:flex;flex-direction:column;' }, notes),
        ],
        buttons: [{ label: tx('Ahora no', 'Not now'), value: 'ignore' }, { label: tx('No mostrar para esta versión', "Don't show for this version"), value: 'skip' }, { label: tx('Ver en GitHub', 'View on GitHub'), value: 'view', primary: true }],
        cancelValue: 'ignore', focusButton: 0,
      });
      if (choice === 'skip') { try { localStorage.setItem(SKIP_KEY, r.latest); } catch { /* ignore */ } }
      if (choice === 'view') await showExternalNotice(RELEASES_PAGE, 'link');
      return true;
    }
    if (showNoUpdatePrompt) {
      await showAlertDialog('info', tx('No hay actualizaciones', 'No update available!'), tx('Esta app de TV está al día con Stremio Enhanced ' + r.current + '.', "You're running the latest version (v" + r.current + ').'), ['OK']);
    }
    return false;
  } catch (e) {
    c.logger('Updater').error('Failed to check for updates: ' + errorMessage(e));
    if (showNoUpdatePrompt) {
      await showAlertDialog('error', tx('No se pudo revisar', 'Update check failed'), tx('No se pudo buscar actualizaciones. Revisa la conexión a internet.', 'Could not check for updates. Please check your internet connection.'), ['OK']);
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
