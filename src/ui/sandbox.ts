// The app never leaves itself (SPEC 9.3 R-SB4): no navigation away from the bundled index.html, no new window or tab,
// no other app. Installed first in installEarly, before Stremio's scripts. Hash routes, history.back() and reload stay.
import { type NoticeKind, showExternalNotice } from './external';
import { stremioRoute } from './update';

/** True when `url` is the document itself or a hash of it (the only navigation the app does). */
function inApp(url: string, raw?: string | null): boolean {
  if (raw !== undefined && raw !== null && raw.charAt(0) === '#') return true;
  try {
    const u = new URL(url, document.baseURI);
    const here = new URL(location.href);
    if (u.protocol !== 'file:' || here.protocol !== 'file:') return false;
    return u.pathname === here.pathname && u.search === here.search && u.hash !== '';
  } catch { return false; }
}

/** Shows what the user needs for a blocked target. */
export function routeExternal(url: string, opts: { download?: boolean; stream?: boolean } = {}): void {
  const s = String(url === undefined || url === null ? '' : url).trim();
  if (/^stremio:/i.test(s) && !opts.download) {
    const route = stremioRoute(s);
    if (route) { location.hash = route; return; }
    void showExternalNotice(s, 'unsupported');
    return;
  }
  const web = /^https?:\/\//i.test(s);
  let kind: NoticeKind;
  if (opts.download || /^(data|blob):/i.test(s)) kind = 'download';
  else if (!web) kind = 'unsupported';
  else kind = opts.stream ? 'stream' : 'link';
  void showExternalNotice(web || kind !== 'download' ? s : '', kind);
}

interface Verdict { block: boolean; hash?: string; url: string; download?: boolean; stream?: boolean }

type LinkEl = HTMLAnchorElement | HTMLAreaElement | SVGAElement;
const XLINK = 'http://www.w3.org/1999/xlink';

/** href of <a>, <area> and SVG <a> (href or xlink:href), as written. */
function linkHref(el: Element): string | null {
  const h = el.getAttribute('href');
  return h !== null ? h : el.getAttributeNS(XLINK, 'href');
}

function judgeAnchor(a: LinkEl): Verdict {
  const raw = linkHref(a);
  let abs = raw || '';
  try { if (raw !== null) abs = new URL(raw, document.baseURI).href; } catch { /* keep raw */ }
  if (raw === null) return { block: false, url: abs };
  const target = (a.getAttribute('target') || '').toLowerCase();
  if (a.hasAttribute('download')) return { block: true, url: abs, download: true };
  if (inApp(abs, raw)) {
    if (target && target !== '_self') {
      let hash = '';
      try { hash = new URL(abs, document.baseURI).hash; } catch { hash = raw; }
      return { block: true, hash: hash || '#', url: abs };
    }
    return { block: false, url: abs };
  }
  const stream = target === '_blank' && Array.from(a.classList).some((c) => /^stream-/.test(c));
  return { block: true, url: raw.trim().toLowerCase().indexOf('stremio:') === 0 ? raw : abs, stream };
}

function act(v: Verdict): void {
  if (v.hash !== undefined) { location.hash = v.hash; return; }
  routeExternal(v.url, { download: v.download, stream: v.stream });
}

function anchorFromEvent(e: Event): LinkEl | null {
  const path = e.composedPath ? e.composedPath() : [];
  for (const n of path) {
    if ((n instanceof HTMLAnchorElement || n instanceof HTMLAreaElement || n instanceof SVGAElement) && linkHref(n) !== null) return n;
    if (n === window) break;
  }
  return null;
}

function formVerdict(f: HTMLFormElement, submitter?: HTMLElement | null): { block: boolean; url: string } {
  let action = f.getAttribute('action');
  const sub = submitter as (HTMLButtonElement | HTMLInputElement | null);
  if (sub && sub.getAttribute && sub.getAttribute('formaction') !== null) action = sub.getAttribute('formaction');
  const target = ((sub && sub.getAttribute && sub.getAttribute('formtarget')) || f.getAttribute('target') || '').toLowerCase();
  let url = '';
  try { url = new URL(action === null ? '' : action, document.baseURI).href; } catch { url = String(action); }
  if (target && target !== '_self') return { block: true, url };
  if (action === null || action === '') return { block: false, url };
  return { block: !inApp(url, action), url };
}

export function installSandbox(): void {
  // 1. window.open: a non-writable, non-configurable replacement that shows the notice and returns null
  const fakeOpen = function open(url?: unknown): null {
    const s = url === undefined || url === null ? '' : String(url);
    if (s && s !== 'about:blank') routeExternal(s);
    return null;
  };
  try { Object.defineProperty(window, 'open', { value: fakeOpen, writable: false, configurable: false, enumerable: true }); } catch { /* already locked */ }

  // 2. clicks (capture, on window): in-app links proceed, the rest is stopped and explained
  const onClick = (e: Event): void => {
    const a = anchorFromEvent(e);
    if (!a) return;
    const v = judgeAnchor(a);
    if (!v.block) return;
    e.preventDefault();
    act(v);
  };
  window.addEventListener('click', onClick, true);
  window.addEventListener('auxclick', onClick, true);

  // 3. anchor.click() / area.click() on elements that were never attached (download helpers)
  for (const proto of [HTMLAnchorElement.prototype, HTMLAreaElement.prototype] as Array<HTMLAnchorElement | HTMLAreaElement>) {
    const origClick = proto.click;
    try {
      Object.defineProperty(proto, 'click', {
        value: function click(this: HTMLAnchorElement | HTMLAreaElement): void {
          if (linkHref(this) !== null) {
            const v = judgeAnchor(this);
            if (v.block) { act(v); return; }
          }
          origClick.call(this);
        },
        writable: true, configurable: true,
      });
    } catch { /* ignore */ }
  }

  // 4. forms
  window.addEventListener('submit', (e) => {
    const f = e.target as HTMLFormElement;
    if (!(f instanceof HTMLFormElement)) return;
    const v = formVerdict(f, (e as SubmitEvent).submitter);
    if (v.block) { e.preventDefault(); routeExternal(v.url); }
  }, true);
  const origSubmit = HTMLFormElement.prototype.submit;
  const origRequest = HTMLFormElement.prototype.requestSubmit;
  try {
    Object.defineProperty(HTMLFormElement.prototype, 'submit', {
      value: function submit(this: HTMLFormElement): void {
        const v = formVerdict(this);
        if (v.block) { routeExternal(v.url); return; }
        origSubmit.call(this);
      }, writable: true, configurable: true,
    });
    if (origRequest) {
      Object.defineProperty(HTMLFormElement.prototype, 'requestSubmit', {
        value: function requestSubmit(this: HTMLFormElement, submitter?: HTMLElement): void {
          const v = formVerdict(this, submitter);
          if (v.block) { routeExternal(v.url); return; }
          origRequest.call(this, submitter as any);
        }, writable: true, configurable: true,
      });
    }
  } catch { /* ignore */ }

  // the core's default EnhancedTV.openExternal only dispatches this event
  window.addEventListener('etv-external-blocked', (e) => {
    const d = (e as CustomEvent).detail;
    routeExternal(String(d && d.url !== undefined ? d.url : ''));
  });
}
