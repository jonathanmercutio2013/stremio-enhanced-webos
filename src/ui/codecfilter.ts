// Source pre-filter and compatibility order by TV model (beta.15, order in beta.16). LG removed DTS decoding from its 2020, 2021 and 2022 TVs, restored it in
// 2023 and 2024, and removed it again in 2025. On a TV that cannot decode it, sources whose only audio is DTS are
// hidden from the source list, with a note and a "Show" button (nothing is blocked: the user can show them). The addon
// and its results are not changed. The year comes from the webOS SDK version (webOS 5 = 2020 ... webOS 10 = 2025),
// else from the Chromium version. Unknown (not a TV): nothing is hidden.
// beta.16: within each provider, sources this TV handles worse go to the end, keeping the addon's order otherwise:
// 4K sources on a Full HD TV (getSystemInfo UHD = false), AV1 on TVs before 2020, DTS-only sources when shown. Done with
// CSS `order` (the group is a flex column), so React's DOM is not moved and the D-pad follows the visual order.
import { core, h } from './dom';
import { hintSpanish } from './profiles';

const YEAR_BY_SDK: Record<number, number> = { 5: 2020, 6: 2021, 7: 2022, 8: 2023, 9: 2024, 10: 2025 };
const YEAR_BY_CHROMIUM: Record<number, number> = { 68: 2020, 79: 2021, 87: 2022, 94: 2023, 108: 2024, 120: 2025 };
const ROW = '.streams-SXFDX a.stream-gtKed[href*="#/player"]';

let year: number | null = null;
let uhd: boolean | null = null;
let showAll = false;

export function yearFromSdk(sdk: string | undefined, chromium: number | null): number | null {
  const m = /^(\d+)\./.exec(sdk || '');
  if (m) { const v = +m[1]; if (v <= 4) return 2019; if (YEAR_BY_SDK[v]) return YEAR_BY_SDK[v]; if (v > 10) return 2025; }
  if (chromium !== null) { if (chromium < 68) return 2019; if (YEAR_BY_CHROMIUM[chromium]) return YEAR_BY_CHROMIUM[chromium]; }
  return null;
}

export function dtsSupported(y: number | null): boolean {
  return y === null || y <= 2019 || y === 2023 || y === 2024;
}

/** True when a source's text lists DTS audio and no other audio this TV can play. */
export function onlyDtsAudio(text: string): boolean {
  if (!/\bDTS(?:[-:]?(?:HD|X|MA|ES))?\b/i.test(text)) return false;
  return !/\b(AAC|AC-?3|E-?AC-?3|DDP?\+?|DD\s?5\.1|Dolby\s?Digital|Opus|FLAC|MP3|PCM)(?=$|[\s.,|/)\]+-])/i.test(text);
}

export function demotion(text: string, y: number | null, isUhd: boolean | null): number {
  let r = 0;
  if (!dtsSupported(y) && onlyDtsAudio(text)) r += 4;
  if (y !== null && y <= 2019 && /\bAV1\b/i.test(text)) r += 3;
  if (isUhd === false && /\b(4K|2160p|UHD)\b/i.test(text)) r += 2;
  return r;
}

function order(rows: HTMLElement[]): number {
  let moved = 0;
  const groups = new Map<HTMLElement, HTMLElement[]>();
  rows.forEach((r) => { const g = r.parentElement as HTMLElement; if (!groups.has(g)) groups.set(g, []); groups.get(g)!.push(r); });
  groups.forEach((list) => {
    const ranks = list.map((r) => demotion(r.innerText || r.textContent || '', year, uhd));
    const any = ranks.some((x) => x > 0);
    list.forEach((r, i) => {
      const want = any ? String(ranks[i] * 1000 + i) : '';
      if (r.style.order !== want) r.style.order = want;
      if (ranks[i] > 0 && r.getAttribute('data-etv-hide') !== 'dts') moved++;
    });
    const label = list[0].parentElement && list[0].parentElement.querySelector<HTMLElement>('[class*="group-label-"]');
    if (label) label.style.order = any ? '-1' : '';
  });
  return moved;
}

function apply(): void {
  const rows = Array.from(document.querySelectorAll<HTMLElement>(ROW));
  const body = document.querySelector<HTMLElement>('.streams-SXFDX .body-uc6EM');
  let note = document.getElementById('etv-codec-note');
  if (!rows.length || !body) { if (note) note.remove(); return; }
  const dtsOk = dtsSupported(year);
  const dts = dtsOk ? [] : rows.filter((r) => onlyDtsAudio(r.innerText || r.textContent || ''));
  const hideAll = dts.length === rows.length; // never leave the list empty
  rows.forEach((r) => {
    const hide = !showAll && !hideAll && dts.indexOf(r) >= 0;
    if (hide) { if (r.getAttribute('data-etv-hide') !== 'dts') r.setAttribute('data-etv-hide', 'dts'); }
    else if (r.hasAttribute('data-etv-hide')) r.removeAttribute('data-etv-hide');
  });
  const moved = order(rows);
  const es = hintSpanish();
  const fhdNote = uhd === false && rows.some((r) => /\b(4K|2160p|UHD)\b/i.test(r.innerText || r.textContent || ''))
    ? (es ? 'Este TV es Full HD: las fuentes 4K quedaron al final de cada proveedor.' : 'This TV is Full HD: 4K sources are at the end of each provider.') : '';
  if (!dts.length && !fhdNote && !moved) { if (note) note.remove(); return; }
  if (!dts.length) {
    const t2 = fhdNote || (es ? 'Las fuentes menos compatibles con este TV quedaron al final.' : 'Sources less suited to this TV are at the end.');
    if (note && note.getAttribute('data-key') === t2 && note.parentElement === body) return;
    if (note) note.remove();
    body.appendChild(h('div', { id: 'etv-codec-note', attrs: { 'data-key': t2 } }, h('div', { class: 'etv-codec-text', text: t2 })));
    return;
  }
  const n = dts.length;
  const text = hideAll
    ? (es ? `Todas las fuentes tienen audio DTS, que este TV (LG ${year}) no reproduce: podrían quedar sin sonido.` : `Every source has DTS audio, which this TV (LG ${year}) cannot play: there may be no sound.`)
    : showAll
      ? (es ? `Mostrando ${n} ${n === 1 ? 'fuente' : 'fuentes'} con audio DTS, que este TV (LG ${year}) no reproduce.` : `Showing ${n} source${n === 1 ? '' : 's'} with DTS audio, which this TV (LG ${year}) cannot play.`)
      : (es ? `${n} ${n === 1 ? 'fuente oculta' : 'fuentes ocultas'}: solo traen audio DTS, que este TV (LG ${year}) no reproduce.` : `${n} source${n === 1 ? '' : 's'} hidden: DTS audio only, which this TV (LG ${year}) cannot play.`);
  const full = fhdNote ? text + ' ' + fhdNote : text;
  const key = full + '|' + showAll;
  if (note && note.getAttribute('data-key') === key && note.parentElement === body) return;
  if (note) note.remove();
  const kids: Node[] = [h('div', { class: 'etv-codec-text', text: full })];
  if (!hideAll) {
    kids.push(h('button', {
      class: 'etv-codec-btn', type: 'button', text: showAll ? (es ? 'Ocultar' : 'Hide') : (es ? 'Mostrar' : 'Show'),
      on: { click: () => { showAll = !showAll; apply(); const b = document.querySelector<HTMLElement>('#etv-codec-note .etv-codec-btn'); if (b) b.focus({ preventScroll: true }); } },
    }));
  }
  note = h('div', { id: 'etv-codec-note', attrs: { 'data-key': key } }, ...kids);
  body.appendChild(note);
}

/** The TV facts the source filter found (year from the webOS SDK, Full HD or UHD panel); null = unknown. */
export function tvFacts(): { year: number | null; uhd: boolean | null } { return { year, uhd }; }

export function installCodecFilter(): void {
  const override = Number(localStorage.getItem('enhancedtv.codecYear') || '') || null; // tests / manual
  const uhdOverride = localStorage.getItem('enhancedtv.codecUhd'); // tests / manual: 'true' | 'false'
  if (uhdOverride === 'true' || uhdOverride === 'false') uhd = uhdOverride === 'true';
  const p = core().platform;
  year = override || yearFromSdk(undefined, p.chromiumMajor);
  if (!override && p.isWebOS) {
    p.deviceInfo().then((d) => { const y = yearFromSdk(d.sdkVersion, p.chromiumMajor); if (y) year = y; if (typeof d.uhd === 'boolean') uhd = d.uhd; apply(); }).catch(() => { /* keep fallback */ });
  } else if (!override && !p.isWebOS) year = null;
  let t: number | null = null;
  new MutationObserver(() => {
    if (t !== null) return;
    t = window.setTimeout(() => { t = null; apply(); }, 120);
  }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('hashchange', () => { showAll = false; });
}
