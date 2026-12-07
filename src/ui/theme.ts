// Theme application (M02, M03, M04). A theme is a <style id="activeTheme"> with the stored CSS,
// kept as the LAST element of <head> so it overrides Stremio's and Enhanced's styles.
import { core } from './dom';
import { showAlertDialog } from './overlays';

/** CSS with comments removed and escapes decoded: what the CSS parser will actually see. */
function normalizeCss(s: string): string {
  return s.replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_m, hx: string) => { try { return String.fromCodePoint(parseInt(hx, 16)); } catch { return ''; } })
    .replace(/\\([\s\S])/g, '$1');
}
const REMOTE = '(?:https?:|ftp:|file:|blob:|javascript:|\\/\\/)';
const IMPORT_RE = /@import\b[^;{}]*;?/gi;
const URL_RE = new RegExp('url\\(\\s*([\'"]?)\\s*' + REMOTE + '[^)]*\\)', 'gi');
const UNSANITIZABLE_RE = new RegExp('(?:-webkit-)?image-set\\(\\s*[\'"]\\s*' + REMOTE + '|\\bsrc\\(\\s*[\'"]?\\s*' + REMOTE, 'i');

export interface ThemeCheck { css: string | null; blocked: string[] }
/**
 * SEC-4: a theme must not load live remote code (@import) or beacon through url(). Remote @import and remote url()
 * are replaced by nothing / an empty data: URL; data:, relative and fragment URLs stay. A theme that hides remote
 * references behind CSS escapes or image-set() is rejected (css === null).
 */
export function sanitizeThemeCss(css: string): ThemeCheck {
  const blocked: string[] = [];
  const note = (t: string) => { const v = t.replace(/\s+/g, ' ').trim().slice(0, 120); if (v && !blocked.includes(v) && blocked.length < 8) blocked.push(v); };
  const norm = normalizeCss(css);
  if (UNSANITIZABLE_RE.test(norm)) return { css: null, blocked: ['image-set() or src() with a remote URL'] };
  for (const m of norm.match(IMPORT_RE) || []) note(m);
  for (const m of remoteUrls(norm)) note(m);
  if (blocked.length === 0) return { css, blocked };
  const out = replaceRemoteUrls(css.replace(IMPORT_RE, '/* blocked @import */'));
  const again = normalizeCss(out);
  if (/@import/i.test(again) || remoteUrls(again).length > 0) return { css: null, blocked };
  return { css: out, blocked };
}

/**
 * Fonts only (the CSP font-src allowlist): an https url() inside an @font-face block whose host is a font CDN the
 * CSP also allows. A font file cannot run code; any other remote url() is neutralized.
 */
const FONT_HOSTS = ['fonts.gstatic.com', 'cdn.jsdelivr.net'];
const FONT_FACE_RE = /@font-face\s*\{[^}]*\}/gi;
function fontRanges(s: string): Array<[number, number]> {
  const r: Array<[number, number]> = [];
  FONT_FACE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = FONT_FACE_RE.exec(s))) r.push([m.index, m.index + m[0].length]);
  return r;
}
function allowedFont(url: string, at: number, ranges: Array<[number, number]>): boolean {
  if (!ranges.some((r) => at >= r[0] && at < r[1])) return false;
  const m = /^url\(\s*['"]?\s*(https:[^'")\s]+)/i.exec(url);
  if (!m) return false;
  try { const u = new URL(m[1]); return u.protocol === 'https:' && FONT_HOSTS.indexOf(u.hostname) >= 0; } catch { return false; }
}
function remoteUrls(s: string): string[] {
  const ranges = fontRanges(s);
  const out: string[] = [];
  URL_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = URL_RE.exec(s))) { if (!allowedFont(m[0], m.index, ranges)) out.push(m[0]); }
  return out;
}
function replaceRemoteUrls(s: string): string {
  const ranges = fontRanges(s);
  return s.replace(URL_RE, (m: string, _q: string, off: number) => (allowedFont(m, off, ranges) ? m : 'url("data:,")'));
}

export function applyThemeCss(fileName: string): void {
  document.getElementById('activeTheme')?.remove();
  if (fileName === 'Default') return;
  const mod = core().mods.get(fileName);
  if (!mod || mod.type !== 'theme') return;
  const style = document.createElement('style');
  style.id = 'activeTheme';
  style.setAttribute('data-theme-file', fileName);
  const chk = sanitizeThemeCss(mod.source);
  if (chk.css === null) { core().logger('theme').error('Theme rejected: it hides remote references (' + fileName + ')'); return; }
  if (chk.blocked.length) core().logger('theme').warn('Blocked ' + chk.blocked.length + ' remote reference(s) in ' + fileName);
  style.textContent = chk.css;
  document.head.appendChild(style);
}

let keepLastObserver: MutationObserver | null = null;
function keepThemeLast(): void {
  if (keepLastObserver) return;
  keepLastObserver = new MutationObserver(() => {
    const el = document.getElementById('activeTheme');
    if (el && document.head.lastElementChild !== el) document.head.appendChild(el);
  });
  keepLastObserver.observe(document.head, { childList: true });
}

/** Startup (SPEC M03): apply the stored theme; fall back to Default when it no longer exists. */
export function applyUserTheme(): void {
  const c = core();
  const cur = c.mods.currentTheme();
  if (!cur || cur === 'Default') { document.getElementById('activeTheme')?.remove(); return; }
  const mod = c.mods.get(cur);
  if (!mod || mod.type !== 'theme') { c.mods.setCurrentTheme('Default'); return; }
  applyThemeCss(cur);
  keepThemeLast();
}

/** window.StremioEnhancedAPI.applyTheme (upstream applyThemeAPI semantics). */
export async function applyTheme(theme: string): Promise<void> {
  const c = core();
  const log = c.logger('applyTheme');
  log.info('Attempting to apply ' + theme);
  if (theme !== 'Default') {
    const mod = c.mods.get(theme);
    if (!mod || mod.type !== 'theme') { log.error('Theme file not found: ' + theme); return; }
    const reqs = mod.meta.requirements || [];
    if (reqs.length > 0) {
      const enabled = c.mods.enabledPlugins();
      const missing = reqs.filter((r) => !enabled.includes(r));
      if (missing.length > 0) {
        const list = missing.map((p) => '• ' + p).join('\n');
        await showAlertDialog('warning', 'Missing Required Plugins',
          'The theme "' + (mod.meta.name || theme) + '" requires the following plugins to be installed and enabled first:\n\n' + list, ['OK']);
        log.warn('Aborted applying ' + theme + '. Missing: ' + missing.join(', '));
        return;
      }
    }
  }
  c.mods.setCurrentTheme(theme);
  applyThemeCss(theme);
  keepThemeLast();
  log.info(theme + ' applied!');
}
