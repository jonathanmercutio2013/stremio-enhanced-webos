// In-app notice for every link that would leave the app (SPEC 9.3 R-SB2). Nothing ever opens a browser, tab or page:
// the notice shows the address as text plus a QR code to scan with a phone.
import { h } from './dom';
import { dialog } from './overlays';
import { qrcodegen } from './vendor/qrcodegen';

export type NoticeKind = 'link' | 'stream' | 'download' | 'unsupported';

const MAX_TEXT = 600;
const MAX_QR_BYTES = 1000;
const WARNING_RE = /^https:\/\/www\.stremio\.com\/warning#(.+)$/i;

let noticeOpen = false;

/** Stremio's unverified-site wrapper hides the real target in the hash: show and encode the decoded target. */
export function unwrapWarning(url: string): { url: string; wrapped: boolean } {
  const m = WARNING_RE.exec(url.trim());
  if (!m) return { url, wrapped: false };
  try {
    const decoded = decodeURIComponent(m[1]);
    if (/^https?:\/\//i.test(decoded)) return { url: decoded, wrapped: true };
  } catch { /* keep the wrapper */ }
  return { url, wrapped: false };
}

function utf8Length(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) { n += 4; i++; } else n += 3;
  }
  return n;
}

/** SVG QR code: black on white, 4-module quiet zone, error correction M, at least 280 px. */
export function qrSvg(text: string): SVGElement {
  const qr = qrcodegen.QrCode.encodeText(text, qrcodegen.QrCode.Ecc.MEDIUM);
  const border = 4;
  const dim = qr.size + border * 2;
  let d = '';
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) {
      if (qr.getModule(x, y)) d += 'M' + (x + border) + ',' + (y + border) + 'h1v1h-1z';
    }
  }
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 ' + dim + ' ' + dim);
  svg.setAttribute('xmlns', ns);
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'QR code of the address');
  svg.setAttribute('class', 'etv-qr');
  svg.setAttribute('style', 'display:block;width:300px;height:300px;min-width:280px;min-height:280px;flex:none;background:#fff;');
  const bg = document.createElementNS(ns, 'rect');
  bg.setAttribute('width', String(dim)); bg.setAttribute('height', String(dim)); bg.setAttribute('fill', '#ffffff');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', d); path.setAttribute('fill', '#000000');
  svg.appendChild(bg); svg.appendChild(path);
  return svg;
}

/** Removes bidi controls, zero-width and control characters, which can reorder or hide text. */
export function cleanText(s: string): string {
  return s.replace(/[\u0000-\u001F\u007F-\u009F\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, '');
}

/** Host in its ASCII (punycode) form and whether the URL carries a user name or password. */
function hostInfo(url: string): { host: string; userinfo: boolean } | null {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return { host: u.hostname + (u.port ? ':' + u.port : ''), userinfo: !!(u.username || u.password) };
  } catch { return null; }
}

const isWeb = (u: string): boolean => /^https?:\/\//i.test(u);

/**
 * Shows the notice. Only one is shown at a time: requests made while it is open are ignored. Focus goes to OK and
 * returns to the element that was focused before (overlays.ts does that).
 */
export function showExternalNotice(rawUrl: string, kind: NoticeKind = 'link'): Promise<void> {
  if (noticeOpen) return Promise.resolve();
  const raw = String(rawUrl === undefined || rawUrl === null ? '' : rawUrl);
  const { url, wrapped } = unwrapWarning(raw);
  let k: NoticeKind = kind;
  if (k === 'link' && !isWeb(url)) k = 'unsupported';
  const web = isWeb(url);

  let title = 'Web page not available on the TV';
  let first = 'This link opens a web page. Stremio Enhanced TV never leaves the app. To open it, scan the code or type the address on your phone or computer:';
  if (k === 'stream') {
    title = 'This source opens a web page';
    first = "This source opens a web page and can't play in the app. Stremio Enhanced TV never leaves the app. To open it, scan the code or type the address on your phone or computer:";
  } else if (k === 'download') {
    title = 'Not available on the TV';
    first = 'Downloads and external players are not available on the TV.' + (web ? ' To open this address, scan the code or type it on your phone or computer:' : '');
  } else if (k === 'unsupported') {
    title = 'Link not available on the TV';
    first = "This link can't be opened on the TV.";
  }

  const showText = k !== 'download' || web;
  const info = web ? hostInfo(url) : null;
  // shown text: no user name / password, no bidi or control characters; the QR still encodes the real address
  let shown = cleanText(url);
  if (web) shown = shown.replace(/^(https?:\/\/)[^/?#]*@/i, '$1');
  const text = shown.length > MAX_TEXT ? shown.slice(0, MAX_TEXT) + '… (truncated)' : shown;
  const body: Array<Node | string> = [];
  const right: Node[] = [h('p', { class: 'etv-modal-text', id: 'etv-notice-text', text: first })];
  if (wrapped) right.push(h('p', { class: 'etv-modal-text', text: 'Stremio marks this site as unverified.' }));
  if (showText && info) right.push(h('p', { class: 'etv-modal-text', id: 'etv-notice-host', style: "font-family:Consolas,'Courier New',monospace;font-size:32px;font-weight:700;word-break:break-all;", text: 'Site: ' + info.host }));
  if (showText && info && info.userinfo) right.push(h('p', { class: 'etv-modal-text', id: 'etv-notice-userinfo', text: 'This address contains a user name or password. It is hidden here but is part of the QR code.' }));
  if (showText && url) right.push(h('p', { class: 'etv-modal-text etv-kv-v', id: 'etv-notice-url', attrs: { 'data-etv-url': '1' }, style: "font-family:Consolas,'Courier New',monospace;font-size:22px;", text }));
  if (showText && shown.length > MAX_TEXT && utf8Length(url) <= MAX_QR_BYTES) right.push(h('p', { class: 'etv-modal-text', text: 'The text above is cut short. The QR code holds the full address.' }));

  let qr: SVGElement | null = null;
  if (web && (k === 'link' || k === 'stream' || k === 'download')) {
    if (utf8Length(url) <= MAX_QR_BYTES) {
      try { qr = qrSvg(url); } catch { qr = null; }
    }
    if (!qr) right.push(h('p', { class: 'etv-modal-text', id: 'etv-notice-noqr', text: 'This address is too long for a QR code. Type it on your phone or computer.' }));
  }
  if (qr) {
    const left = h('div', { class: 'etv-notice-qr', style: 'flex:none;margin-right:36px;padding:10px;background:#fff;border-radius:12px;' }, qr as unknown as Node);
    body.push(h('div', { class: 'etv-notice-row', style: 'display:flex;align-items:flex-start;flex-wrap:wrap;' }, left, h('div', { style: 'flex:1;min-width:360px;' }, ...right)));
  } else {
    body.push(...right);
  }

  noticeOpen = true;
  return dialog<boolean>({
    id: 'external-notice', title, body, wide: true, kind: 'info',
    buttons: [{ label: 'OK', value: true, primary: true, id: 'etv-notice-ok' }],
    cancelValue: true, focusButton: 0,
  }).then(() => { noticeOpen = false; });
}
