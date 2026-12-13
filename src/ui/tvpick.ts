// beta.22: "Recomendado TV" (TV recommended), an extra choice in the source list's addon selector (stremio-web patch P14).
// The list is built from what THIS TV reports it can decode (MediaSource.isTypeSupported on webOS: HEVC, AV1, VP9, Dolby
// Vision, E-AC-3, AC-3, TrueHD, DTS), plus its panel (4K or Full HD). Sources the TV cannot play (video or audio codec it
// does not decode, 4K on a Full HD panel) are left out; the rest are ranked for a sound bar on HDMI ARC/eARC:
//   Atmos in DD+ (E-AC-3 JOC, when the TV decodes E-AC-3) > Atmos with no codec named (web releases) > TrueHD Atmos (only
//   when the TV decodes TrueHD) > DD+ 7.1 > DD+ 5.1 > DD 5.1 > other 7.1 / 5.1 > stereo or no audio named;
// then, inside a level, the better picture: 4K, HDR / Dolby Vision (when supported), 1080p; then the addons' own order.
// Nothing is changed in the addons or their results; "Todo" still shows everything. On a non-TV browser (no scan) every
// codec counts as supported and only the year rules (DTS) apply.
import { core, h } from './dom';
import { dtsSupported, onlyDtsAudio, tvFacts } from './codecfilter';
import { hintSpanish } from './profiles';

type StreamLike = { name?: unknown; title?: unknown; description?: unknown; url?: unknown; infoHash?: unknown; behaviorHints?: { filename?: unknown } | null };

export type TvCaps = { hevc: boolean; av1: boolean; vp9: boolean; dv: boolean; eac3: boolean; ac3: boolean; truehd: boolean; dts: boolean };

const PROBES: Record<keyof TvCaps, string> = {
  hevc: 'video/mp4; codecs="hvc1.2.4.L153.B0"', av1: 'video/mp4; codecs="av01.0.12M.10"', vp9: 'video/webm; codecs="vp09.02.51.10"',
  dv: 'video/mp4; codecs="dvh1.08.06"', eac3: 'audio/mp4; codecs="ec-3"', ac3: 'audio/mp4; codecs="ac-3"',
  truehd: 'audio/mp4; codecs="mlpa"', dts: 'audio/mp4; codecs="dtsc"',
};
const ALL_YES: TvCaps = { hevc: true, av1: true, vp9: true, dv: true, eac3: true, ac3: true, truehd: true, dts: true };

const ATMOS = /\bAtmos\b|\bJOC\b/i;
const DDP = /(\bDD\+|\bDDP|\bE-?AC-?3\b|Dolby\s?Digital\s?Plus)/i;
const TRUEHD = /\bTrue-?HD\b/i;
const DD = /(\bAC-?3\b|\bDD(?![+P\w])|\bDD(?=\s?[257]\.[01])|Dolby\s?Digital(?!\s?Plus))/i;
const DTS = /\bDTS\b/i;
const OTHER_AUDIO = /\b(AAC|Opus|FLAC|PCM|LPCM|MP3)\b/i;
const CH71 = /((^|[^\d.])7\.1(?![\d.])|\b8\s?CH\b)/i;
const CH51 = /((^|[^\d.])5\.1(?![\d.])|\b6\s?CH\b)/i;
const DISC = /\b(REMUX|Blu-?Ray|BDRip|BDMux|UHD\s?BD)\b/i;
const HEVC = /\b(HEVC|[hx]\.?265)\b/i;
const AV1 = /\bAV1\b/i;
const VP9 = /\bVP9\b/i;
const DV = /\b(DV|DoVi|Dolby\s?Vision)\b/i;
const HDR = /\bHDR(10\+?|10Plus)?\b/i;
const K4 = /\b(4K|2160p|UHD)\b/i;
const P1080 = /\b(1080p|FHD)\b/i;

let caps: TvCaps | null = null;

/** Asks this TV's media pipeline what it decodes (webOS only). Tests may force a result with localStorage enhancedtv.tvCaps. */
export function scanTv(isWebOS: boolean): TvCaps | null {
  try { const o = JSON.parse(localStorage.getItem('enhancedtv.tvCaps') || 'null'); if (o && typeof o === 'object') return Object.assign({}, ALL_YES, o); } catch (e) { /* ignore */ }
  if (!isWebOS || !window.MediaSource || typeof MediaSource.isTypeSupported !== 'function') return null;
  const r = {} as TvCaps;
  (Object.keys(PROBES) as Array<keyof TvCaps>).forEach((k) => { try { r[k] = MediaSource.isTypeSupported(PROBES[k]); } catch (e) { r[k] = false; } });
  return r;
}

/** The text a source shows (name, title/description, file name). */
export function streamText(s: StreamLike): string {
  const parts = [s.name, s.title, s.description, s.behaviorHints && s.behaviorHints.filename];
  return parts.filter((x) => typeof x === 'string').join('\n');
}

/** Score of a source for "TV recommended" (higher first); 0 = left out. Pure: the TV facts are passed in. */
export function tvScore(text: string, year: number | null, uhd: boolean | null, c: TvCaps | null): number {
  const k = c || ALL_YES;
  // ---- video the TV cannot decode, 4K on a Full HD panel: out
  if (AV1.test(text) && !k.av1) return 0;
  if (HEVC.test(text) && !k.hevc) return 0;
  if (VP9.test(text) && !k.vp9) return 0;
  if (DV.test(text) && !HDR.test(text) && !k.dv) return 0; // Dolby Vision with no HDR10 base layer
  if (uhd === false && K4.test(text)) return 0;
  // ---- audio
  const atmos = ATMOS.test(text), ddp = DDP.test(text), truehd = TRUEHD.test(text), dd = DD.test(text), dts = DTS.test(text);
  const other = OTHER_AUDIO.test(text);
  const dtsOk = c ? k.dts : dtsSupported(year);
  const eac3 = ddp && k.eac3, ac3 = dd && k.ac3, thd = truehd && k.truehd;
  const playable = eac3 || ac3 || thd || other || (dts && dtsOk);
  const named = ddp || dd || truehd || dts || other;
  if (named && !playable) return 0; // only codecs this TV does not decode (TrueHD-only, DTS-only...)
  if (!c && !dtsOk && onlyDtsAudio(text)) return 0;
  const c71 = CH71.test(text), c51 = CH51.test(text);
  let s: number;
  if (atmos && eac3 && !truehd) s = 100; // Atmos in DD+
  else if (atmos && thd) s = 92; // TrueHD Atmos on a TV that decodes TrueHD (eARC)
  else if (atmos && !named) s = DISC.test(text) ? 60 : 90; // Atmos, codec not named: web releases carry it in DD+, discs in TrueHD
  else if (eac3) s = c71 ? 72 : 68; // DD+ (a TrueHD Atmos file with a DD+ track lands here too)
  else if (thd) s = 64;
  else if (ac3) s = c71 ? 60 : 58;
  else if (dts && dtsOk) s = c71 ? 56 : 54;
  else if (c71) s = 46;
  else if (c51) s = 42;
  else s = 10; // stereo or no audio named: playable, last
  if (dts && !dtsOk) s -= 6; // the file's default track may be the DTS one the TV cannot play
  // ---- picture, inside the level
  if (K4.test(text)) s += 4; else if (P1080.test(text)) s += 2;
  if ((DV.test(text) && k.dv) || HDR.test(text)) s += 1.5;
  return s;
}

/** One line for the list: what the scan found. */
function capsLine(c: TvCaps | null, es: boolean): string {
  if (!c) return es ? 'Ordenadas por sonido envolvente (Atmos primero) y calidad de imagen.' : 'Ordered by surround sound (Atmos first) and picture quality.';
  const yes = (k: keyof TvCaps, n: string): string => (c[k] ? n : '');
  const v = [yes('hevc', 'HEVC'), yes('av1', 'AV1'), yes('vp9', 'VP9'), yes('dv', 'Dolby Vision')].filter(Boolean).join(', ');
  const a = [c.eac3 ? (es ? 'DD+ (con Atmos)' : 'DD+ (with Atmos)') : '', yes('ac3', 'AC-3'), yes('truehd', 'TrueHD'), yes('dts', 'DTS')].filter(Boolean).join(', ');
  const no = [c.truehd ? '' : 'TrueHD', c.dts ? '' : 'DTS'].filter(Boolean).join(es ? ' ni ' : ' or ');
  return es
    ? `Según lo que reporta este TV: video ${v}; audio ${a}.${no ? ' No reproduce ' + no + ', así que esas fuentes no están.' : ''} Atmos primero.`
    : `From what this TV reports: video ${v}; audio ${a}.${no ? ' It cannot play ' + no + ', so those sources are left out.' : ''} Atmos first.`;
}

function syncNote(): void {
  const etv = (window as any).EnhancedTV;
  const label = etv && etv.tvRecommendLabel ? String(etv.tvRecommendLabel()) : '';
  const menu = document.querySelector('.streams-SXFDX [class*="multiselect-menu"] [role="button"]');
  const groups = document.querySelector<HTMLElement>('.streams-SXFDX .body-uc6EM [class*="groups-"]');
  let note = document.getElementById('etv-tvpick-note');
  const on = !!menu && !!groups && (menu.textContent || '').trim() === label;
  if (!on) { if (note) note.remove(); return; }
  const text = capsLine(caps, hintSpanish());
  if (note && note.parentElement === groups && note === groups.firstElementChild && note.textContent === text) return;
  if (note) note.remove();
  note = h('div', { id: 'etv-tvpick-note', text });
  groups!.insertBefore(note, groups!.firstChild);
}

export function installTvPick(): void {
  const p = core().platform;
  caps = scanTv(p.isWebOS);
  const w = window as unknown as Record<string, any>;
  const etv = (w.EnhancedTV = w.EnhancedTV || {});
  etv.tvRecommend = (s: StreamLike): number => {
    if (!s || (typeof s.url !== 'string' && typeof s.infoHash !== 'string')) return 0; // web pages and YouTube links: no
    const f = tvFacts();
    return tvScore(streamText(s), f.year, f.uhd, caps);
  };
  etv.tvRecommendLabel = (): string => (hintSpanish() ? 'Recomendado TV' : 'TV recommended');
  etv.tvCaps = (): TvCaps | null => (caps ? Object.assign({}, caps) : null);
  let t: number | null = null;
  new MutationObserver(() => {
    if (t !== null) return;
    t = window.setTimeout(() => { t = null; syncNote(); }, 150);
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
}
