// Player enhancements: aspect ratio (P09), Stats for Nerds (P05), secondary subtitles (P03), volume
// persistence (P12), the HTMLVideo-path audio tracks / embedded subtitles ports (P10, P11), and the
// plugin-facing player/mpv/shell API (M15, M16, M18). Everything works on the page's <video>.
import { core, h, sleep, waitForElm } from './dom';
import { chooseOption, closeOverlayById, createToast, hasOverlay, pushOverlay } from './overlays';
import { synthEscape } from './synth';
import { alignBest, applyPieces, releaseScore, toSrt } from './subsync';
import { readMkvInfo, readMkvSubtitleTimes, tracksForPlayer } from './mkv';
import { isForcedTrack, stripSdh, translateCues, TranslateError } from './subtools';
import { cloudOn, cloudSubGet, cloudSubPut } from './cloud';

const log = () => core().logger('player');
const inPlayerRoute = (): boolean => location.hash.startsWith('#/player');
const currentVideo = (): HTMLVideoElement | null => document.querySelector('video');

// ================================================================================================
// Aspect ratio (P09)
// ================================================================================================
export const ASPECTS: Array<{ id: string; label: string; ratio: number | null }> = [
  { id: 'default', label: 'Default (Auto)', ratio: null },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '16:10', label: '16:10', ratio: 16 / 10 },
  { id: '21:9', label: '21:9 (Ultrawide)', ratio: 21 / 9 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: 'fill', label: 'Crop to Fill', ratio: null },
];
const ASPECT_KEY = 'enhancedtv.aspectRatio';

export function getAspectRatio(): string {
  const v = core().prefs.get(ASPECT_KEY);
  return v && ASPECTS.some((a) => a.id === v) ? v : 'default';
}

const ASPECT_PROPS = ['position', 'left', 'top', 'width', 'height', 'transform', 'object-fit', 'max-width', 'max-height'];
/** Inline values stremio-video had set before we changed them (BUG-4: never strip what is not ours). */
const savedStyles = new WeakMap<HTMLVideoElement, Record<string, [string, string]>>();

function saveAspectStyles(v: HTMLVideoElement): void {
  if (savedStyles.has(v)) return;
  const saved: Record<string, [string, string]> = {};
  for (const p of ASPECT_PROPS) saved[p] = [v.style.getPropertyValue(p), v.style.getPropertyPriority(p)];
  savedStyles.set(v, saved);
}

function clearAspectStyles(v: HTMLVideoElement): void {
  const saved = savedStyles.get(v);
  if (saved) {
    for (const p of ASPECT_PROPS) {
      const [val, prio] = saved[p];
      if (val) v.style.setProperty(p, val, prio); else v.style.removeProperty(p);
    }
    savedStyles.delete(v);
  }
  v.removeAttribute('data-etv-aspect');
}

export function applyAspect(): void {
  const v = currentVideo();
  if (!v) return;
  const id = getAspectRatio();
  const a = ASPECTS.find((x) => x.id === id) || ASPECTS[0];
  const box = v.parentElement;
  if (a.id === 'default') { clearAspectStyles(v); return; }
  saveAspectStyles(v);
  v.setAttribute('data-etv-aspect', a.id);
  const imp = (p: string, val: string) => v.style.setProperty(p, val, 'important');
  if (a.id === 'fill') {
    imp('width', '100%'); imp('height', '100%'); imp('object-fit', 'cover');
    return;
  }
  if (!box || !a.ratio) return;
  const w = box.clientWidth, hh = box.clientHeight;
  if (!w || !hh) return;
  const bw = Math.min(w, hh * a.ratio);
  const bh = Math.min(hh, w / a.ratio);
  imp('position', 'absolute'); imp('left', '50%'); imp('top', '50%');
  imp('transform', 'translate(-50%, -50%)');
  imp('width', Math.round(bw) + 'px'); imp('height', Math.round(bh) + 'px');
  imp('max-width', 'none'); imp('max-height', 'none');
  imp('object-fit', 'fill');
}

export function setAspectRatio(id: string, toast = true): string {
  const a = ASPECTS.find((x) => x.id === id) || ASPECTS[0];
  core().prefs.set(ASPECT_KEY, a.id);
  applyAspect();
  if (toast) createToast('aspectRatioToast', 'Aspect Ratio', a.label, 'info', 2000);
  window.dispatchEvent(new CustomEvent('etv-aspect-changed', { detail: a.id }));
  return a.id;
}

export function cycleAspect(): void {
  const idx = ASPECTS.findIndex((a) => a.id === getAspectRatio());
  setAspectRatio(ASPECTS[(idx + 1) % ASPECTS.length].id);
}

export function aspectLabel(id = getAspectRatio()): string {
  return (ASPECTS.find((a) => a.id === id) || ASPECTS[0]).label;
}

// ================================================================================================
// Volume persistence (P12) - same code as upstream VolumePersistency
// ================================================================================================
const VOLUME_KEY = 'stremio_enhanced_volume_state';

function persistVolume(video: HTMLVideoElement): void {
  if (video.dataset.volumePersisted === 'true') return;
  video.dataset.volumePersisted = 'true';
  try {
    const saved = core().prefs.get(VOLUME_KEY);
    if (saved) {
      const state = JSON.parse(saved);
      if (typeof state.volume === 'number' && state.volume >= 0 && state.volume <= 1) video.volume = state.volume;
      if (typeof state.muted === 'boolean') video.muted = state.muted;
      log().info('Restored volume to ' + state.volume + ', muted: ' + state.muted);
    }
  } catch (e) {
    log().error('Error restoring volume: ' + e);
  }
  video.addEventListener('volumechange', () => {
    core().prefs.set(VOLUME_KEY, JSON.stringify({ volume: video.volume, muted: video.muted }));
  });
}

// ================================================================================================
// Stats for Nerds (P05)
// ================================================================================================
interface ServerStats { peers?: number; downloadSpeed?: number; swarmConnections?: number }
let statsTimer: ReturnType<typeof setInterval> | null = null;
let statsRemove: (() => void) | null = null;
let statsBody: HTMLElement | null = null;
let serverStats: ServerStats | null = null;
let statsExtra: { streamUrl: string | null; videoParams: unknown } = { streamUrl: null, videoParams: null };

function fmtRate(bytesPerSec?: number | null): string {
  if (!bytesPerSec || !Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 B/s';
  if (bytesPerSec >= 1048576) return (bytesPerSec / 1048576).toFixed(2) + ' MiB/s';
  if (bytesPerSec >= 1024) return (bytesPerSec / 1024).toFixed(0) + ' KiB/s';
  return Math.round(bytesPerSec) + ' B/s';
}

function bufferAhead(v: HTMLVideoElement): number {
  const t = v.currentTime;
  for (let i = 0; i < v.buffered.length; i++) {
    if (v.buffered.start(i) <= t + 0.1 && v.buffered.end(i) >= t) return v.buffered.end(i) - t;
  }
  return 0;
}

function implementationName(v: HTMLVideoElement | null): string {
  if (!v) return 'n/a';
  if (core().platform.isWebOS) return 'WebOsVideo';
  return v.currentSrc.startsWith('blob:') ? 'HTMLVideo (hls.js)' : 'HTMLVideo';
}

function hostOf(url: string | null): string {
  if (!url) return 'n/a';
  try { return new URL(url).host; } catch { return 'n/a'; }
}

function fmtClock(sec: number): string {
  if (!Number.isFinite(sec)) return '--:--:--';
  const s = Math.floor(sec);
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((n) => String(n).padStart(2, '0')).join(':');
}

export interface PlaybackStatsShape {
  mediaTitle: string | null; path: string | null; videoCodec: string | null; videoFormat: string | null;
  width: number | null; height: number | null; dwidth: number | null; dheight: number | null;
  outputWidth: number | null; outputHeight: number | null; containerFps: number | null; estimatedVfFps: number | null;
  displayFps: number | null; hwdecCurrent: string | null; videoBitrate: number | null; colorPrimaries: string | null;
  colorGamma: string | null; colorMatrix: string | null; sigPeak: number | null; pixelFormat: string | null;
  audioCodec: string | null; audioChannels: string | null; audioSampleRate: number | null; audioBitrate: number | null;
  droppedFrames: number | null; decoderDroppedFrames: number | null; mistimedFrames: number | null; avsync: number | null;
  cacheDuration: number | null; cacheSpeed: number | null; pausedForCache: boolean; speed: number | null;
  volume: number | null; timePos: number | null; duration: number | null; activeShaders: string[];
}

export function collectStats(): PlaybackStatsShape {
  const v = currentVideo();
  const q = v && typeof v.getVideoPlaybackQuality === 'function' ? v.getVideoPlaybackQuality() : null;
  const rect = v ? v.getBoundingClientRect() : null;
  return {
    mediaTitle: document.title || null, path: v ? (v.currentSrc || null) : null, videoCodec: null, videoFormat: null,
    width: v ? v.videoWidth || null : null, height: v ? v.videoHeight || null : null,
    dwidth: v ? v.videoWidth || null : null, dheight: v ? v.videoHeight || null : null,
    outputWidth: rect ? Math.round(rect.width) : null, outputHeight: rect ? Math.round(rect.height) : null,
    containerFps: null, estimatedVfFps: null, displayFps: null, hwdecCurrent: null, videoBitrate: null,
    colorPrimaries: null, colorGamma: null, colorMatrix: null, sigPeak: null, pixelFormat: null,
    audioCodec: null, audioChannels: null, audioSampleRate: null, audioBitrate: null,
    droppedFrames: q ? q.droppedVideoFrames : null, decoderDroppedFrames: null, mistimedFrames: null, avsync: null,
    cacheDuration: v ? bufferAhead(v) : null, cacheSpeed: serverStats && typeof serverStats.downloadSpeed === 'number' ? serverStats.downloadSpeed : null,
    pausedForCache: v ? v.readyState < 3 && !v.paused : false, speed: v ? v.playbackRate : null,
    volume: v ? Math.round((v.muted ? 0 : v.volume) * 100) : null, timePos: v ? v.currentTime : null,
    duration: v && Number.isFinite(v.duration) ? v.duration : null, activeShaders: [],
  };
}

async function refreshStatsExtra(): Promise<void> {
  try {
    const p: any = await core().stremio.getState('player');
    statsExtra = { streamUrl: p?.stream?.content?.url ?? null, videoParams: p?.videoParams ?? p?.selected?.videoParams ?? null };
  } catch { /* player model not ready */ }
  const m = (statsExtra.streamUrl || '').match(/^(https?:\/\/[^/]+\/[0-9a-fA-F]{40}\/\d+)/);
  if (m) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 700);
      const res = await fetch(m[1] + '/stats.json', { signal: ctrl.signal });
      clearTimeout(t);
      serverStats = res.ok ? await res.json() : null;
    } catch { serverStats = null; }
  } else serverStats = null;
}

function renderStats(): void {
  if (!statsBody) return;
  const v = currentVideo();
  const q = v && typeof v.getVideoPlaybackQuality === 'function' ? v.getVideoPlaybackQuality() : null;
  const rows: Array<[string, string]> = [
    ['Resolution', v && v.videoWidth ? v.videoWidth + 'x' + v.videoHeight : 'n/a'],
    ['Frames', q ? 'dropped ' + q.droppedVideoFrames + ' / total ' + q.totalVideoFrames : 'n/a'],
    ['Buffer ahead', v ? bufferAhead(v).toFixed(1) + ' s' : 'n/a'],
    ['Playback rate', v ? v.playbackRate + 'x' : 'n/a'],
    ['Volume', v ? Math.round(v.volume * 100) + '%' + (v.muted ? ' (muted)' : '') : 'n/a'],
    ['Time', v ? fmtClock(v.currentTime) + ' / ' + fmtClock(v.duration) : 'n/a'],
    ['Implementation', implementationName(v)],
    ['Stream host', hostOf(statsExtra.streamUrl)],
  ];
  if (serverStats) {
    if (typeof serverStats.peers === 'number') rows.push(['Peers', String(serverStats.peers)]);
    rows.push(['Server speed', fmtRate(serverStats.downloadSpeed)]);
  }
  if (statsExtra.videoParams) {
    let text = '';
    try { text = JSON.stringify(statsExtra.videoParams); } catch { text = String(statsExtra.videoParams); }
    rows.push(['Video params', text.length > 160 ? text.slice(0, 160) + '...' : text]);
  }
  statsBody.textContent = '';
  for (const [k, val] of rows) {
    statsBody.appendChild(h('div', { class: 'etv-stats-k', text: k }));
    statsBody.appendChild(h('div', { class: 'etv-stats-v', text: val }));
  }
}

export function statsVisible(): boolean { return hasOverlay('stats'); }

function hideStats(): void {
  if (statsTimer) { clearInterval(statsTimer); statsTimer = null; }
  statsRemove?.(); statsRemove = null; statsBody = null;
}

export function toggleStats(force?: boolean): void {
  const next = force !== undefined ? force : !statsVisible();
  if (!next) { hideStats(); return; }
  if (statsVisible() || !inPlayerRoute()) return;
  statsBody = h('div', { class: 'etv-stats-grid', id: 'etv-stats-body' });
  const hud = h('div', { id: 'etv-stats-hud', class: 'etv-stats-hud', attrs: { 'data-etv-overlay': 'stats' } },
    h('div', { class: 'etv-stats-title', text: 'Stats for Nerds' }), statsBody);
  statsRemove = pushOverlay({ id: 'stats', el: hud, cancel: hideStats, modal: false });
  renderStats();
  void refreshStatsExtra().then(renderStats);
  let n = 0;
  statsTimer = setInterval(() => { if (++n % 6 === 0) void refreshStatsExtra(); renderStats(); }, 500);
}

// ================================================================================================
// Secondary subtitles (P03): an addon/external text track rendered as a top overlay
// ================================================================================================
interface Cue { start: number; end: number; text: string }
interface SubCandidate { url: string; label: string }
let secCues: Cue[] = [];
let secLabel: string | null = null;
let secTimer: ReturnType<typeof setInterval> | null = null;
let secEl: HTMLElement | null = null;

function tsToSec(ts: string): number {
  const m = ts.trim().replace(',', '.').match(/(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)/);
  if (!m) return NaN;
  return (m[1] ? parseInt(m[1], 10) * 3600 : 0) + parseInt(m[2], 10) * 60 + parseFloat(m[3]);
}

/** SRT / WebVTT parser (ASS is reduced to its dialogue text). Tags are stripped, text stays text. */
export function parseSubtitles(src: string): Cue[] {
  const cues: Cue[] = [];
  const text = src.replace(/^﻿/, '').replace(/\r/g, '');
  if (/^\[Script Info\]/m.test(text)) {
    for (const line of text.split('\n')) {
      const m = line.match(/^Dialogue:\s*[^,]*,([^,]*),([^,]*),(?:[^,]*,){6}(.*)$/);
      if (m) {
        const t = m[3].replace(/\{[^}]*\}/g, '').replace(/\\N/gi, '\n').trim();
        if (t) cues.push({ start: tsToSec(m[1]), end: tsToSec(m[2]), text: t });
      }
    }
    return cues.filter((c) => Number.isFinite(c.start) && Number.isFinite(c.end)).sort((a, b) => a.start - b.start);
  }
  for (const block of text.split(/\n\s*\n/)) {
    const lines = block.trim().split('\n');
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const [a, b] = lines[i].split('-->');
    const start = tsToSec(a);
    const end = tsToSec((b || '').trim().split(/\s+/)[0]);
    const t = lines.slice(i + 1).join('\n').replace(/<[^>]*>/g, '').replace(/\{[^}]*\}/g, '').trim();
    if (t && Number.isFinite(start) && Number.isFinite(end)) cues.push({ start, end, text: t });
  }
  return cues.sort((a, b) => a.start - b.start);
}

// Subtitle languages (beta.30). stremio-web's P20 patch reads this key for its own subtitles menu.
export const SUB_LANGS_KEY = 'enhancedtv.subtitleLangs';
export const onlySpanishEnglish = (): boolean => core().prefs.get(SUB_LANGS_KEY) === 'es-en';
const SPANISH_ENGLISH = /^(es|esp|spa|spl|spn|en|eng)([-_ (]|$)|^(spanish|español|espanol|castellano|latino|english)/i;

async function collectSubtitleCandidates(): Promise<SubCandidate[]> {
  const out: SubCandidate[] = [];
  const seen = new Set<string>();
  const add = (s: any) => {
    const url = s && typeof s.url === 'string' ? s.url : '';
    if (!/^https?:\/\//i.test(url) || seen.has(url)) return;
    seen.add(url);
    const lang = String(s.lang || s.label || 'und');
    if (onlySpanishEnglish() && !SPANISH_ENGLISH.test(lang)) return;
    const origin = s.origin ? ' (' + String(s.origin) + ')' : '';
    out.push({ url, label: lang + origin });
  };
  try {
    const p: any = await core().stremio.getState('player');
    (p?.stream?.content?.subtitles || []).forEach(add);
    const subs = p?.subtitles;
    if (Array.isArray(subs)) {
      for (const item of subs) {
        if (item && item.url) add(item);
        else if (item?.content?.type === 'Ready' && Array.isArray(item.content.content)) item.content.content.forEach(add);
        else if (Array.isArray(item?.content)) item.content.forEach(add);
      }
    }
  } catch { /* ignore */ }
  return out;
}

async function fetchSubtitleText(url: string): Promise<string> {
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.text();
  } catch (e) {
    if (!/^https:/i.test(url)) throw e;
    return (await core().net.fetchText(url, { maxBytes: 2 * 1024 * 1024 })).text;
  }
}

function stopSecondary(): void {
  if (secTimer) { clearInterval(secTimer); secTimer = null; }
  secEl?.remove(); secEl = null; secCues = []; secLabel = null;
}

function startSecondary(cues: Cue[], label: string): void {
  stopSecondary();
  secCues = cues; secLabel = label;
  secEl = h('div', { id: 'etv-secondary-subs', class: 'etv-secondary-subs' });
  (document.querySelector('[class*="player-container"]') || document.body).appendChild(secEl);
  secTimer = setInterval(() => {
    const v = currentVideo();
    if (!v || !secEl) return;
    const t = v.currentTime;
    const active = secCues.filter((c) => t >= c.start && t <= c.end).map((c) => c.text).join('\n');
    if (secEl.textContent !== active) secEl.textContent = active;
  }, 200);
}

async function pickSecondary(): Promise<void> {
  const cands = await collectSubtitleCandidates();
  const options = [{ label: 'Off', value: '' }].concat(cands.map((c) => ({ label: c.label, value: c.url })));
  if (cands.length === 0) {
    createToast('secSubsNone', 'Secondary subtitles', 'No addon or external subtitle tracks available for this stream.', 'info', 3500);
  }
  const chosen = await chooseOption({ title: 'Secondary subtitles', options, selected: secLabel === null ? '' : (cands.find((c) => c.label === secLabel)?.url ?? '') });
  if (chosen === undefined) return;
  if (chosen === '') { stopSecondary(); createToast('secSubsOff', 'Secondary subtitles', 'Off', 'info', 2000); return; }
  const cand = cands.find((c) => c.url === chosen);
  try {
    const cues = parseSubtitles(await fetchSubtitleText(chosen));
    if (cues.length === 0) throw new Error('No cues found in the subtitle file.');
    startSecondary(cues, cand ? cand.label : chosen);
    createToast('secSubsOn', 'Secondary subtitles', cand ? cand.label : 'On', 'success', 2000);
  } catch (e) {
    createToast('secSubsFail', 'Secondary subtitles', 'Could not load: ' + ((e as Error).message || e), 'fail', 4000);
  }
}

// ================================================================================================
// Subtitle auto-sync (beta.33): Spanish subtitles made for another release of the film are re-timed to the
// one being played and offered first in Stremio's own subtitles menu (P22). See subsync.ts.
// ================================================================================================
const SPANISH_TRACK = /^(es|esp|spa|spl|spn)([-_ (]|$)|^(spanish|español|espanol|castellano|latino)/i;
let syncKey = '';
let syncBusy = false;

// beta.34 options (Settings, Enhanced, Player, Subtitles). The Gemini key is the viewer's own; it stays on this TV.
export const SUB_NO_SDH_KEY = 'enhancedtv.subNoSdh';
export const SUB_FORCED_KEY = 'enhancedtv.subForced';
export const GEMINI_KEY = 'enhancedtv.geminiKey';
const AI_CACHE_KEY = 'enhancedtv.aiSubs';
const geminiKey = (): string => String(core().prefs.get(GEMINI_KEY) || '').trim();

/** P22: re-timed copies (`__etvSyncedSubs`) and notes for the originals (`__etvSubNotes`: id -> "No sincronizado"). */
let aiCopies: unknown[] = [];
let syncedCopies: unknown[] = [];
let subNotes: Record<string, string> = {};
function publishSynced(list: unknown[], notes: Record<string, string> = subNotes): void {
  syncedCopies = list;
  subNotes = notes;
  (window as any).__etvSyncedSubs = aiCopies.concat(list);
  (window as any).__etvSubNotes = notes;
  window.dispatchEvent(new Event('etv-synced-subs'));
}

async function fetchJson(url: string): Promise<any> {
  return JSON.parse(await fetchSubtitleText(url));
}

/** Release names per subtitle URL, from the OpenSubtitles addon (the core keeps only id, url and language). */
async function releaseNames(tracks: any[], type: string, id: string): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const bases = new Set<string>();
  for (const t of tracks) {
    const own = String(t.addonSubtitleId || '');
    const full = String(t.id || '');
    if (own && full.endsWith('_' + own) && /opensubtitles/i.test(full)) bases.add(full.slice(0, full.length - own.length - 1).replace(/\/manifest\.json$/, ''));
  }
  for (const base of bases) {
    try {
      const res = await fetchJson(base + '/subtitles/' + encodeURIComponent(type) + '/' + encodeURIComponent(id) + '.json');
      for (const s of res?.subtitles || []) {
        const name = String(s.movieReleaseName || s.subtitleFileName || '');
        if (s.url && name) names.set(String(s.url), name);
      }
    } catch (e) { log().warn('subsync: release names unavailable: ' + ((e as Error).message || e)); }
  }
  return names;
}

/** The release a subtitle was made for, as other addons put it in the name: "OpenSubtitles · [SRT] · <file> · HI", "v3+|id|<release>". */
export function releaseOfTrack(t: any): string {
  const label = String(t.label || '').replace(/^[^·]*·\s*\[[A-Za-z0-9]+\]\s*·\s*/, '').replace(/(\s*·\s*HI)+\s*$/, '');
  const own = String(t.addonSubtitleId || '').split('|').pop() || '';
  return /\d{3,4}p|web|blu|cam|rip|-\w+$/i.test(label) ? label : /\d{3,4}p|web|blu|cam|rip/i.test(own) ? own : '';
}

const fpsLabel = (speed: number): string => Math.abs(speed - 1) < 0.0004 ? '' : ' · velocidad ' + (speed > 1 ? '+' : '') + ((speed - 1) * 100).toFixed(1) + '%';
const signed = (x: number): string => (x >= 0 ? '+' : '') + x.toFixed(1) + ' s';
/** Warnings only for people who watch with Spanish subtitles: "Spanish first" (P20) or a Spanish profile setting. */
async function wantsSpanish(): Promise<boolean> {
  try { if (window.localStorage.getItem('enhancedtv.subtitleLangs') === 'es-en') return true; } catch { /* storage blocked */ }
  try { return SPANISH_TRACK.test(String((await core().stremio.getState('ctx'))?.profile?.settings?.subtitlesLanguage || '')); } catch { return false; }
}
const isSpanish = (t: any): boolean => SPANISH_TRACK.test(String(t.lang || '')) || SPANISH_TRACK.test(String(t.label || ''));

/** The clock to set Spanish subtitles to: the file's own subtitle lines (exact), else a subtitle made for this release. */
async function syncReference(url: string, video: string, tracks: any[], names: Map<string, string>):
  Promise<{ starts: number[]; from: 'file' | 'release'; track?: any; score: number; ownSpanish: boolean } | null> {
  let ownSpanish = false;
  try {
    const own = /^https?:/i.test(url) ? await readMkvSubtitleTimes(url) : null;
    if (own) {
      const subs = own.info.tracks.filter((t) => t.type === 0x11);
      ownSpanish = subs.some((t) => /^(es|spa)\b/i.test(t.lang) && !t.forced);
      let best: number[] = [];
      for (const t of subs) {
        const times = own.times.get(t.num) || [];
        if (!t.forced && times.length > best.length) best = times;
      }
      // only when the index really lists every line (mkvmerge does; files whose index only has video do not)
      if (best.length >= 150) return { starts: best, from: 'file', score: Infinity, ownSpanish };
    }
  } catch (e) { log().info('subsync: file index unavailable: ' + ((e as Error).message || e)); }
  let ref: any = null;
  let refScore = 4.5;
  for (const t of tracks) {
    const score = releaseScore(video, names.get(t.url) || releaseOfTrack(t));
    if (score > refScore) { ref = t; refScore = score; }
  }
  if (!ref) return ownSpanish ? { starts: [], from: 'file', score: Infinity, ownSpanish } : null;
  return { starts: parseSubtitles(await fetchSubtitleText(ref.url)).map((c) => c.start), from: 'release', track: ref, score: refScore, ownSpanish };
}

async function autoSyncSubtitles(): Promise<void> {
  if (syncBusy) return;
  let p: any;
  try { p = await core().stremio.getState('player'); } catch { return; }
  const stream = p?.selected?.stream;
  const path = p?.selected?.subtitlesPath;
  const tracks: any[] = Array.isArray(p?.subtitles) ? p.subtitles.filter((t: any) => t && typeof t.url === 'string') : [];
  if (!stream || !path?.id || tracks.length === 0) return;
  const video = String(stream.behaviorHints?.filename || [stream.name, stream.title, stream.description].filter(Boolean).join(' '));
  const key = path.id + '|' + video + '|' + tracks.length;
  if (key === syncKey) return;
  syncKey = key;
  const title = path.id + '|' + video;
  if (title !== aiTitle) { aiTitle = title; aiCopies = []; }
  const spanish = tracks.filter(isSpanish);
  if (spanish.length === 0) {
    publishSynced([], {});
    if (aiStartedFor !== title && (geminiKey() || cloudOn()) && await wantsSpanish()) { aiStartedFor = title; void translateMissingSpanish(title); }
    return;
  }
  syncBusy = true;
  try {
    const names = await releaseNames(tracks, String(path.type), String(path.id));
    const ref = await syncReference(String(stream.url || ''), video, tracks, names);
    if (syncKey !== key) return;
    const warn = await wantsSpanish();
    // beta.34: the Spanish there is can be neither checked nor re-timed: translate the English one as well
    const translateToo = (): void => {
      if (aiStartedFor !== title && warn && (geminiKey() || cloudOn())) { aiStartedFor = title; void translateMissingSpanish(title, false, true); }
    };
    if (ref?.ownSpanish && warn) createToast('subOwn', 'Subtítulos en español en el archivo', 'Este video trae su propio subtítulo en español, siempre sincronizado: está en el menú de subtítulos.', 'info', 6000);
    if (!ref || ref.starts.length === 0) {
      log().info('subsync: nothing to compare this release with');
      if (!ref && warn) createToast('subNoRef', 'Subtítulos sin verificar', 'No encontré un subtítulo hecho para esta versión, así que no pude comprobar si el español está sincronizado. Si se ve desfasado, prueba otra fuente.', 'info', 7000);
      publishSynced([], {});
      if (!ref) translateToo(); // nothing to check it against (not even the file's own Spanish)
      return;
    }
    const out: any[] = [];
    const notes: Record<string, string> = {};
    let inSync = 0, failed = 0;
    for (const t of spanish) {
      if (t === ref.track) { inSync++; continue; }
      if (ref.from === 'release' && releaseScore(video, names.get(t.url) || releaseOfTrack(t)) >= ref.score - 1) { inSync++; continue; } // made for this release
      try {
        const cues = parseSubtitles(await fetchSubtitleText(t.url));
        await sleep(300); // let the remote's keys through between two fits
        if (syncKey !== key) return;
        const fit = alignBest(ref.starts, cues.map((c) => c.start));
        if (!fit) { failed++; notes[t.id] = 'No sincronizado'; continue; }
        const first = fit.pieces[0];
        if (fit.pieces.length === 1 && Math.abs(first.speed - 1) < 0.0004 && Math.abs(first.offset) < 0.15) { inSync++; continue; }
        out.push({
          ...t,
          id: 'etv-sync_' + t.id,
          url: 'etv-sync:' + t.url,
          // the original's name (or its link, which the menu hides) so the menu shows it like the original
          label: typeof t.label === 'string' && t.label ? t.label : t.url,
          content: toSrt(applyPieces(cues, fit)),
          origin: 'Sincronizado',
          syncedFrom: t.id,
          subGroup: 0,
        });
        log().info('subsync: ' + t.lang + ' ' + fit.pieces.map((x) => signed(x.offset) + ' x' + x.speed.toFixed(5)).join(', ') + ' matched ' + Math.round(fit.ratio * 100) + '% (' + ref.from + ')');
        if (out.length === 1) {
          const how = fit.pieces.length > 1
            ? 'esta versión tiene escenas distintas; ajustado por tramos (' + fit.pieces.length + ')'
            : signed(first.offset) + fpsLabel(first.speed);
          createToast('subSynced', 'Subtítulos sincronizados', 'Español ajustado a esta versión (' + how + ').', 'success', 5000);
        }
      } catch (e) { failed++; notes[t.id] = 'No sincronizado'; log().warn('subsync: skipped one subtitle: ' + ((e as Error).message || e)); }
    }
    if (syncKey !== key) return;
    publishSynced(out, notes);
    if (warn && out.length === 0 && inSync === 0 && failed > 0) {
      createToast('subNoFit', 'Subtítulos sin sincronizar', 'Ningún subtítulo en español coincide con esta versión del video (por ejemplo, son de una grabación de cine). Prueba otra fuente.', 'info', 7000);
    }
    if (out.length === 0 && inSync === 0 && failed > 0) translateToo(); // none of them fits this release
  } catch (e) {
    log().warn('subsync failed: ' + ((e as Error).message || e));
  } finally {
    syncBusy = false;
  }
}

// ---- beta.34: AI translation when no Spanish subtitle exists, and forced subtitles for dubbed films ----------------
let aiTitle = '';
let aiStartedFor = '';
const isEnglish = (t: any): boolean => /^(en|eng)([-_ (]|$)|^english/i.test(String(t.lang || '')) || /^english/i.test(String(t.label || ''));

async function readPlayer(): Promise<{ stream: any; path: any; tracks: any[]; video: string } | null> {
  let p: any;
  try { p = await core().stremio.getState('player'); } catch { return null; }
  const stream = p?.selected?.stream;
  const path = p?.selected?.subtitlesPath;
  if (!stream || !path?.id) return null;
  const tracks: any[] = Array.isArray(p?.subtitles) ? p.subtitles.filter((t: any) => t && typeof t.url === 'string') : [];
  return { stream, path, tracks, video: String(stream.behaviorHints?.filename || [stream.name, stream.title, stream.description].filter(Boolean).join(' ')) };
}

/** Translations already paid for (free quota): the last 10, as SRT with the source's own timings. Only on this TV. */
function aiCacheGet(k: string): string | null {
  try {
    const list = JSON.parse(window.localStorage.getItem(AI_CACHE_KEY) || '[]');
    const hit = Array.isArray(list) ? list.find((x: any) => x && x.k === k) : null;
    return hit && typeof hit.srt === 'string' ? hit.srt : null;
  } catch { return null; }
}
function aiCachePut(k: string, srt: string): void {
  let list: Array<{ k: string; srt: string }> = [];
  try { const old = JSON.parse(window.localStorage.getItem(AI_CACHE_KEY) || '[]'); if (Array.isArray(old)) list = old.filter((x: any) => x && x.k !== k); } catch { /* unreadable: start again */ }
  list.unshift({ k, srt });
  for (let n = Math.min(list.length, 10); n > 0; n--) {
    try { window.localStorage.setItem(AI_CACHE_KEY, JSON.stringify(list.slice(0, n))); return; } catch { /* storage full: keep fewer */ }
  }
}

/** Translates an English subtitle (the one made for this release when there is one), re-times it to this file and
 *  adds it to the menu as "Español (IA)". forcedOnly: the English forced subtitle, for a film dubbed into Spanish.
 *  Resolves with the new track's id, or null. */
async function translateMissingSpanish(title: string, forcedOnly = false, evenWithSpanish = false): Promise<string | null> {
  const still = (): boolean => aiTitle === title && inPlayerRoute();
  await sleep(8000); // other subtitle addons may still be answering
  const now = await readPlayer();
  if (!now || !still()) return null;
  if (!forcedOnly && !evenWithSpanish && now.tracks.some(isSpanish)) return null;
  const english = now.tracks.filter((t) => isEnglish(t) && isForcedTrack(t) === forcedOnly);
  if (english.length === 0) { log().info('subsync: nothing in English to translate'); return null; }
  try {
    const names = await releaseNames(now.tracks, String(now.path.type), String(now.path.id));
    let src = english[0];
    let best = -Infinity;
    for (const t of english) {
      const score = releaseScore(now.video, names.get(t.url) || releaseOfTrack(t)) - (/\bHI\b|SDH/i.test(String(t.label || '')) ? 0.5 : 0);
      if (score > best) { best = score; src = t; }
    }
    // the title and the addon's own id for the subtitle: some addons give the same subtitle a new link every day
    const cacheKey = 'v2|' + String(now.path.id) + '|' + String(src.addonSubtitleId || src.label || src.url);
    let cached = aiCacheGet(cacheKey);
    if (!cached && cloudOn()) { cached = await cloudSubGet(cacheKey); if (cached) aiCachePut(cacheKey, cached); }
    let cues: Cue[];
    if (cached) cues = parseSubtitles(cached);
    else if (!geminiKey()) return null;
    else {
      const raw = parseSubtitles(stripSdh(await fetchSubtitleText(src.url)));
      if (raw.length < 3 || !still()) return null;
      createToast('subAi', 'Traduciendo subtítulos', (evenWithSpanish ? 'El español que hay no se pudo verificar ni sincronizar con esta versión. ' : 'No hay subtítulos en español para este video. ') + 'Los estoy traduciendo del inglés con IA (Gemini); con la clave gratis tarda unos 4 minutos. Te aviso cuando estén.', 'info', 7000);
      cues = await translateCues(raw, { key: geminiKey(), from: 'English', fetch: (u, init) => window.fetch(u, init), sleep, stillWanted: still });
      const srt = toSrt(cues);
      aiCachePut(cacheKey, srt);
      if (cloudOn() && ((cues as any).kept || 0) <= cues.length * 0.02) void cloudSubPut(cacheKey, String(now.path.id) + '|' + now.video, srt);
    }
    if (!still()) return null;
    let timed = cues;
    try {
      const ref = await syncReference(String(now.stream.url || ''), now.video, now.tracks, names);
      if (ref && ref.starts.length && ref.track !== src) {
        const fit = alignBest(ref.starts, cues.map((c) => c.start));
        if (fit) timed = applyPieces(cues, fit);
      }
    } catch (e) { log().info('subsync: translated subtitle kept its own timing: ' + ((e as Error).message || e)); }
    if (!still()) return null;
    const id = 'etv-ai_' + src.id;
    aiCopies = [{
      ...src, id, url: 'etv-ai:' + src.url, lang: 'spa',
      label: forcedOnly ? 'Español (forzados, IA)' : 'Español (IA)',
      content: toSrt(timed), origin: 'Traducido con IA', syncedFrom: src.id, subGroup: 0,
    }];
    publishSynced(syncedCopies, subNotes);
    createToast('subAiDone', 'Subtítulos traducidos', 'Ya está "' + (forcedOnly ? 'Español (forzados, IA)' : 'Español (IA)') + '" en el menú de subtítulos.', 'success', 6000);
    log().info('subsync: translated ' + timed.length + ' lines with AI' + (cached ? ' (saved copy)' : ' (' + ((cues as any).kept || 0) + ' left in English)'));
    return id;
  } catch (e) {
    const kind = e instanceof TranslateError ? e.kind : 'failed';
    log().warn('subsync: AI translation failed (' + kind + '): ' + ((e as Error).message || e));
    if (!still()) return null;
    if (kind === 'bad-key') createToast('subAiKey', 'Traducción con IA', 'Google no aceptó la clave de Gemini. Revísala en Ajustes, Enhanced, Player.', 'fail', 8000);
    else if (kind === 'no-credit') createToast('subAiCredit', 'Traducción con IA', 'Esa clave de Gemini es de un proyecto de pago sin saldo. Usa una clave de un proyecto gratis (sin facturación) de aistudio.google.com.', 'fail', 9000);
    else if (kind === 'quota') createToast('subAiQuota', 'Traducción con IA', 'Se acabó por hoy la cuota gratis de Gemini. Vuelve a intentarlo mañana.', 'info', 8000);
    else createToast('subAiFail', 'Traducción con IA', 'No pude traducir los subtítulos esta vez.', 'info', 6000);
    return null;
  }
}

/** "Dubbed films": with Spanish audio, the subtitle with only the lines in another language. If the audio then moves to
 *  another language, that pick of ours becomes the full Spanish subtitle. Never over one picked by hand (P22 checks). */
let dubbedBusy = false;
let dubbedDone = '';
let dubbedPicked: string | null = null;
let dubbedTimer: ReturnType<typeof setTimeout> | null = null;
const isFullSpanish = (t: any): boolean => !!t && isSpanish(t) && !isForcedTrack(t);
const sdhLike = (t: any): boolean => /\b(SDH|CC|HI)\b/.test(String(t.label || ''));
function dubbedSoon(): void {
  // the player may still change the audio right after it starts (the profile's audio language): decide once it settles
  if (dubbedTimer) clearTimeout(dubbedTimer);
  dubbedTimer = setTimeout(() => { dubbedTimer = null; if (inPlayerRoute()) void dubbedFilmSubtitles(); }, 4000);
}
async function dubbedFilmSubtitles(): Promise<void> {
  if (dubbedBusy || !core().prefs.getBool(SUB_FORCED_KEY, true)) return;
  const pt = (window as any).__etvPlayerTracks;
  if (!pt || !Array.isArray(pt.audio) || !Array.isArray(pt.embedded)) return;
  const audio = pt.audio.find((a: any) => a && a.id === pt.selectedAudioId);
  if (!audio) return;
  const spanishAudio = SPANISH_TRACK.test(String(audio.lang || '')) || SPANISH_TRACK.test(String(audio.label || ''));
  const selected = pt.selectedEmbeddedId || pt.selectedExtraId || null;
  dubbedBusy = true;
  try {
    const now = await readPlayer();
    if (!now) return;
    const title = now.path.id + '|' + now.video;
    const synced = (window as any).__etvSyncedSubs;
    const copies: any[] = Array.isArray(synced) ? synced : [];
    if (!spanishAudio) {
      if (!dubbedPicked || selected !== dubbedPicked) return;
      // the audio is no longer Spanish: the full Spanish subtitle instead of our forced one (the file's own first: always in sync)
      const full = pt.embedded.filter(isFullSpanish).sort((x: any, y: any) => Number(sdhLike(x)) - Number(sdhLike(y)))[0]
        || copies.find(isFullSpanish) || now.tracks.find(isFullSpanish);
      dubbedPicked = null;
      dubbedDone = '';
      if (!full) return;
      window.dispatchEvent(new CustomEvent('etv-select-subtitle', { detail: { id: full.id } }));
      createToast('subForced', 'Subtítulos en español', 'El audio ya no está en español: puse los subtítulos completos.', 'info', 5000);
      return;
    }
    const all: any[] = pt.embedded.concat(copies, now.tracks);
    const forced = all.find((t) => t && isSpanish(t) && isForcedTrack(t));
    if (forced) {
      if (forced.id === selected || dubbedDone === title + '|' + forced.id) return;
      dubbedDone = title + '|' + forced.id;
      dubbedPicked = forced.id;
      window.dispatchEvent(new CustomEvent('etv-select-subtitle', { detail: { id: forced.id } }));
      createToast('subForced', 'Doblaje en español', 'Puse los subtítulos forzados: solo aparecen cuando hablan en otro idioma.', 'info', 5000);
      return;
    }
    if (dubbedDone === title || !(geminiKey() || cloudOn()) || !now.tracks.some((t) => isEnglish(t) && isForcedTrack(t))) return;
    dubbedDone = title;
    void translateMissingSpanish(title, true).then((id) => {
      if (!id) return;
      dubbedPicked = id;
      window.dispatchEvent(new CustomEvent('etv-select-subtitle', { detail: { id } }));
    });
  } finally {
    dubbedBusy = false;
  }
}

// ================================================================================================
// Enhanced player panel (Red key)
// ================================================================================================
export function toggleEnhancedPanel(): void {
  if (hasOverlay('player-panel')) { closeOverlayById('player-panel'); return; }
  if (!inPlayerRoute()) return;
  let remove: () => void = () => {};
  const close = () => remove();

  const aspectVal = h('div', { class: 'etv-panel-val', text: aspectLabel() });
  const secVal = h('div', { class: 'etv-panel-val', text: secLabel ?? 'Off' });
  const statsVal = h('div', { class: 'etv-panel-val', text: statsVisible() ? 'On' : 'Off' });
  const row = (label: string, val: HTMLElement, onClick: () => void, id: string) => h('div', {
    class: 'etv-panel-row', tabindex: 0, role: 'button', id, on: { click: onClick },
  }, h('div', { class: 'etv-panel-label', text: label }), val);
  const rows = [
    row('Aspect ratio', aspectVal, () => {
      void chooseOption({ title: 'Aspect ratio', options: ASPECTS.map((a) => ({ label: a.label, value: a.id })), selected: getAspectRatio() })
        .then((v) => { if (v) { setAspectRatio(v); aspectVal.textContent = aspectLabel(); } });
    }, 'etv-panel-aspect'),
    row('Cycle aspect ratio (Shift+A)', h('div', { class: 'etv-panel-val', text: '' }), () => { cycleAspect(); aspectVal.textContent = aspectLabel(); }, 'etv-panel-cycle'),
    row('Secondary subtitles', secVal, () => { void pickSecondary().then(() => { secVal.textContent = secLabel ?? 'Off'; }); }, 'etv-panel-secsubs'),
    row('Stats for Nerds (Blue key)', statsVal, () => { toggleStats(); statsVal.textContent = statsVisible() ? 'On' : 'Off'; }, 'etv-panel-stats'),
  ];
  const closeBtn = h('div', { class: 'etv-btn etv-btn-primary', tabindex: 0, role: 'button', title: 'Close', on: { click: close } }, h('div', { class: 'etv-btn-label', text: 'Close' }));
  const el = h('div', { class: 'etv-modal-backdrop etv-panel-backdrop', id: 'etv-player-panel', attrs: { 'data-etv-overlay': 'player-panel' } },
    h('div', { class: 'etv-modal etv-panel', role: 'dialog', attrs: { 'aria-modal': 'true', 'aria-label': 'Enhanced player' } },
      h('div', { class: 'etv-modal-content' },
        h('div', { class: 'etv-modal-title', text: 'Stremio Enhanced' }),
        h('div', { class: 'etv-modal-body' }, ...rows),
        h('div', { class: 'etv-modal-buttons' }, closeBtn))));
  remove = pushOverlay({ id: 'player-panel', el, cancel: close, modal: true, initialFocus: rows[0] });
}

// ================================================================================================
// P11 AudioTracks / P10 EmbeddedSubtitles - HTMLVideo path only (never on webOS)
// ================================================================================================
function langName(code: string): string {
  if (!code || code.toLowerCase() === 'und') return 'Unknown';
  try {
    const n = new Intl.DisplayNames([navigator.language || 'en'], { type: 'language' }).of(code);
    return n ? n.charAt(0).toUpperCase() + n.slice(1) : code.toUpperCase();
  } catch { return code.toUpperCase(); }
}

let audioMenu: HTMLElement | null = null;
function closeAudioMenu(): void { audioMenu?.remove(); audioMenu = null; }

function toggleAudioMenu(tracks: any): void {
  if (audioMenu) { closeAudioMenu(); return; }
  const container = document.querySelector('[class*="player-container"]');
  if (!container) return;
  const options: HTMLElement[] = [];
  for (let i = 0; i < tracks.length; i++) {
    const tr = tracks[i];
    const sel = !!tr.enabled;
    options.push(h('div', {
      class: 'eam-option' + (sel ? ' selected' : ''), tabindex: 0, role: 'button', title: String(tr.label || langName(tr.language)),
      on: {
        click: () => {
          for (let j = 0; j < tracks.length; j++) tracks[j].enabled = j === i;
          closeAudioMenu();
          createToast('audioTrackSwitched', 'Audio track changed', 'Now playing: ' + langName(tr.language), 'success');
        },
      },
    }, h('div', { class: 'eam-info' }, h('div', { class: 'eam-lang', text: langName(tr.language) }), h('div', { class: 'eam-label', text: String(tr.label || tr.language || '') })),
    sel ? h('div', { class: 'eam-icon' }) : null));
  }
  audioMenu = h('div', { class: 'enhanced-audio-menu-layer' }, h('div', { class: 'enhanced-audio-menu' }, h('div', { class: 'eam-container' },
    h('div', { class: 'eam-header', text: 'Audio tracks' }), h('div', { class: 'eam-list' }, ...options))));
  container.appendChild(audioMenu);
  options.find((o) => o.classList.contains('selected'))?.focus();
}

function enableAudioButton(tracks: any): void {
  const disabled = Array.from(document.querySelectorAll('[class*="control-bar-button"][class*="disabled"]'));
  let btn: Element | null = null;
  for (const b of disabled) {
    const d = b.querySelector('path')?.getAttribute('d') || '';
    if (['M57.48', 'M57,', 'M56', 'M58'].some((p) => d.startsWith(p))) { btn = b; break; }
  }
  if (!btn) {
    for (let i = disabled.length - 1; i >= 0; i--) {
      if (disabled[i].querySelectorAll('path').length === 1) { btn = disabled[i]; break; }
    }
  }
  if (!btn) { log().info('Could not find audio track button.'); return; }
  btn.className = btn.className.replace(/\bdisabled\b/g, '').trim();
  btn.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); toggleAudioMenu(tracks); });
}

function vttTime(s: string): number {
  const p = s.trim().split(':');
  if (p.length === 3) return parseInt(p[0], 10) * 3600 + parseInt(p[1], 10) * 60 + parseFloat(p[2]);
  if (p.length === 2) return parseInt(p[0], 10) * 60 + parseFloat(p[1]);
  return 0;
}

async function embeddedSubsJit(video: HTMLVideoElement): Promise<void> {
  const p: any = await core().stremio.getState('player');
  const streamURL: string | undefined = p?.stream?.content?.url;
  if (!streamURL) throw new Error('No stream URL available.');
  const u = new URL(streamURL);
  const serverBase = u.protocol + '//' + u.host;
  const hlsId = 'enhanced_subs_' + Math.random().toString(36).slice(2, 10);
  const q = new URLSearchParams();
  q.append('mediaURL', streamURL); q.append('maxAudioChannels', '2');
  ['h264', 'h265', 'hevc', 'vp9', 'av1'].forEach((c) => q.append('videoCodecs', c));
  ['aac', 'mp3', 'opus'].forEach((c) => q.append('audioCodecs', c));
  ['vtt', 'srt', 'ass', 'ssa'].forEach((c) => q.append('subtitleCodecs', c));
  const master = streamURL.includes('.m3u8') ? streamURL : serverBase + '/hlsv2/' + hlsId + '/master.m3u8?' + q.toString();
  const res = await fetch(master);
  if (!res.ok) throw new Error('Master playlist returned ' + res.status);
  const lines = (await res.text()).split('\n').filter((l) => l.startsWith('#EXT-X-MEDIA:TYPE=SUBTITLES'));
  if (lines.length === 0) { createToast('noEmbeddedSubsToast', 'No embedded subtitles', 'No subtitle tracks found in stream.', 'info'); return; }

  let lang = 'en';
  try { const ctx: any = await core().stremio.getState('ctx'); lang = ctx?.profile?.settings?.subtitlesLanguage || 'en'; } catch { /* default */ }

  const dummy = URL.createObjectURL(new Blob(['WEBVTT\n\n'], { type: 'text/vtt' }));
  let added = 0;
  let ready = false;
  for (const line of lines) {
    const uri = line.match(/URI="([^"]+)"/);
    if (!uri) continue;
    const subUrl = new URL(uri[1], master).toString();
    const pl = await fetch(subUrl).catch(() => null);
    if (!pl || !pl.ok) continue;
    const segs: Array<{ url: string; start: number; end: number; fetched: boolean }> = [];
    const pls = (await pl.text()).split('\n');
    let t = 0;
    for (let i = 0; i < pls.length; i++) {
      if (pls[i].startsWith('#EXTINF:')) {
        const dur = parseFloat(pls[i].split(':')[1].split(',')[0]);
        segs.push({ url: new URL(pls[i + 1].trim(), subUrl).toString(), start: t, end: t + dur, fetched: false });
        t += dur;
      }
    }
    const el = document.createElement('track');
    el.kind = 'subtitles';
    el.label = line.match(/NAME="([^"]+)"/)?.[1] || 'Embedded';
    el.srclang = line.match(/LANGUAGE="([^"]+)"/)?.[1] || 'en';
    el.src = dummy;
    if (added === 0) el.default = true;
    video.appendChild(el);
    added++;
    setTimeout(() => {
      const track = el.track;
      if (!track) return;
      let fetching = false;
      video.addEventListener('timeupdate', async () => {
        if (!ready || track.mode !== 'showing' || fetching) return;
        const need = segs.filter((s) => !s.fetched && s.start <= video.currentTime + 10 && s.end >= video.currentTime - 2);
        if (!need.length) return;
        fetching = true;
        await Promise.all(need.map(async (s) => {
          s.fetched = true;
          try {
            const r = await fetch(s.url);
            if (!r.ok) throw new Error('Server ' + r.status);
            for (const block of (await r.text()).split(/\n\s*\n/)) {
              const ls = block.trim().split('\n');
              if (ls[0].includes('WEBVTT')) continue;
              const ti = ls.findIndex((x) => x.includes('-->'));
              if (ti < 0) continue;
              const [a, b] = ls[ti].split(' --> ');
              const text = ls.slice(ti + 1).join('\n').replace(/\{.*?\}/g, '');
              try { track.addCue(new VTTCue(vttTime(a), vttTime(b), text)); } catch { /* overlapping cue */ }
            }
          } catch { setTimeout(() => { s.fetched = false; }, 2000); }
        }));
        fetching = false;
      });
    }, 50);
  }
  setTimeout(() => {
    const target = Array.from(video.querySelectorAll('track')).find((x) => x.track && x.srclang === lang)?.track || null;
    if (target) for (let i = 0; i < video.textTracks.length; i++) video.textTracks[i].mode = video.textTracks[i] === target ? 'showing' : 'disabled';
    ready = true;
  }, 250);
  createToast('embeddedSubsToast', 'Subtitles ready', 'Loaded ' + added + ' embedded subtitle tracks via workaround.', 'success');
}

function htmlVideoFallbacks(video: HTMLVideoElement): void {
  if (video.dataset.etvFallbacks === '1') return;
  video.dataset.etvFallbacks = '1';
  let audioDone = false, subsDone = false;
  video.addEventListener('loadedmetadata', async () => {
    if (!audioDone) {
      audioDone = true;
      const at = (video as any).audioTracks;
      if (at && at.length > 1) enableAudioButton(at);
    }
    if (subsDone || video.src.startsWith('blob:')) return;
    await sleep(1500);
    if (subsDone) return;
    subsDone = true;
    if (video.textTracks.length === 0) {
      createToast('extractingAlertToast', 'Extracting subtitles...', 'Fetching embedded subtitles from server, please wait.', 'info');
      try { await embeddedSubsJit(video); } catch (e) { log().error('Failed to initialize JIT subtitles: ' + e); }
    }
  });
}

// ================================================================================================
// Plugin-facing player events and mpv property emulation (M15, M16)
// ================================================================================================
type PlayerEventName = 'play' | 'pause' | 'seeked' | 'timeupdate' | 'ended' | 'trackchange';
type Listener = (payload: any) => void;
const playerListeners = new Map<PlayerEventName, Set<Listener>>();
const propListeners = new Map<string, Set<(value: any, prop: string) => void>>();
const lastProp = new Map<string, string>();
let wasSeeking = false;
let ended = false;

interface TrackInfo { id: number | string; type: 'audio' | 'sub' | 'video'; lang: string; title: string; selected: boolean; external: boolean }

function listTracks(v: HTMLVideoElement | null): TrackInfo[] {
  const out: TrackInfo[] = [];
  if (!v) return out;
  const at = (v as any).audioTracks;
  if (at) for (let i = 0; i < at.length; i++) out.push({ id: at[i].id || i + 1, type: 'audio', lang: at[i].language || 'und', title: at[i].label || '', selected: !!at[i].enabled, external: false });
  for (let i = 0; i < v.textTracks.length; i++) {
    const t = v.textTracks[i];
    if (t.kind !== 'subtitles' && t.kind !== 'captions') continue;
    out.push({ id: t.id || i + 1, type: 'sub', lang: t.language || 'und', title: t.label || '', selected: t.mode === 'showing', external: !!v.querySelector('track[src]') });
  }
  return out;
}

function trackSel(type: 'audio' | 'sub'): number | string | null {
  const t = listTracks(currentVideo()).find((x) => x.type === type && x.selected);
  return t ? t.id : null;
}

export function playerState() {
  const v = currentVideo();
  const tracks = listTracks(v);
  return {
    paused: v ? v.paused : false, time: v ? v.currentTime : 0, duration: v && Number.isFinite(v.duration) ? v.duration : 0,
    seeking: v ? v.seeking : false, ended, path: v ? v.currentSrc : '', tracks,
    sid: trackSel('sub'), aid: trackSel('audio'), vid: v ? 1 : null, secondarySid: secLabel === null ? null : secLabel,
  };
}

function emit(event: PlayerEventName, payload: any): void {
  const set = playerListeners.get(event);
  if (!set || set.size === 0) return;
  for (const cb of Array.from(set)) {
    try { cb(payload); } catch (err) { console.error('[Enhanced] Error in player.on(\'' + event + '\') listener:', err); }
  }
}

function propValue(prop: string): any {
  const v = currentVideo();
  switch (prop) {
    case 'pause': return v ? v.paused : null;
    case 'time-pos': return v ? v.currentTime : null;
    case 'duration': return v && Number.isFinite(v.duration) ? v.duration : null;
    case 'volume': return v ? Math.round(v.volume * 100) : null;
    case 'mute': return v ? v.muted : null;
    case 'speed': return v ? v.playbackRate : null;
    case 'seeking': return v ? v.seeking : null;
    case 'eof-reached': return v ? v.ended : null;
    case 'path': return v ? v.currentSrc : null;
    case 'track-list': return listTracks(v);
    case 'aid': return trackSel('audio');
    case 'sid': return trackSel('sub');
    default: return undefined;
  }
}

function notifyProps(props: string[]): void {
  for (const prop of props) {
    const set = propListeners.get(prop);
    if (!set || set.size === 0) continue;
    const val = propValue(prop);
    const key = JSON.stringify(val);
    if (prop !== 'time-pos' && lastProp.get(prop) === key) continue;
    lastProp.set(prop, key);
    for (const cb of Array.from(set)) {
      try { cb(val, prop); } catch (err) { console.error('[Enhanced] Error in mpv.observe(\'' + prop + '\') callback:', err); }
    }
  }
}

const attached = new WeakSet<HTMLVideoElement>();
function attachVideoEvents(v: HTMLVideoElement): void {
  if (attached.has(v)) return;
  attached.add(v);
  const st = () => ({ time: v.currentTime, duration: Number.isFinite(v.duration) ? v.duration : 0 });
  v.addEventListener('play', () => { ended = false; emit('play', { ...st(), paused: false }); notifyProps(['pause']); });
  v.addEventListener('pause', () => { emit('pause', { ...st(), paused: true }); notifyProps(['pause']); });
  v.addEventListener('timeupdate', () => { emit('timeupdate', st()); notifyProps(['time-pos']); });
  v.addEventListener('durationchange', () => notifyProps(['duration']));
  v.addEventListener('loadedmetadata', () => { ended = false; notifyProps(['duration', 'path', 'track-list', 'aid', 'sid']); emitTrack('track-list'); });
  v.addEventListener('volumechange', () => notifyProps(['volume', 'mute']));
  v.addEventListener('ratechange', () => notifyProps(['speed']));
  v.addEventListener('seeking', () => { wasSeeking = true; notifyProps(['seeking']); });
  v.addEventListener('seeked', () => { if (wasSeeking) { wasSeeking = false; emit('seeked', st()); } notifyProps(['seeking', 'time-pos']); });
  v.addEventListener('ended', () => { ended = true; emit('ended', { reason: 'eof', error: null }); notifyProps(['eof-reached']); });
  v.addEventListener('loadstart', () => { ended = false; notifyProps(['path']); });
  const tracksChanged = () => { notifyProps(['track-list', 'aid', 'sid']); emitTrack('track-list'); };
  try {
    (v as any).audioTracks?.addEventListener('change', tracksChanged);
    (v as any).audioTracks?.addEventListener('addtrack', tracksChanged);
    v.textTracks.addEventListener('change', tracksChanged);
    v.textTracks.addEventListener('addtrack', tracksChanged);
  } catch { /* optional */ }
}

function emitTrack(property: string): void {
  const s = playerState();
  emit('trackchange', { property, value: property === 'track-list' ? s.tracks : (s as any)[property], tracks: [...s.tracks], sid: s.sid, aid: s.aid, vid: s.vid, secondarySid: s.secondarySid });
}

export const pluginPlayer = {
  on(event: PlayerEventName, cb: Listener): () => void {
    if (typeof event !== 'string' || typeof cb !== 'function') return () => {};
    let set = playerListeners.get(event);
    if (!set) { set = new Set(); playerListeners.set(event, set); }
    set.add(cb);
    return () => { const cur = playerListeners.get(event); if (!cur) return; cur.delete(cb); if (cur.size === 0) playerListeners.delete(event); };
  },
  once(event: PlayerEventName, cb: Listener): () => void {
    if (typeof event !== 'string' || typeof cb !== 'function') return () => {};
    let unsub: () => void = () => {};
    unsub = pluginPlayer.on(event, (payload) => { unsub(); cb(payload); });
    return unsub;
  },
  off(event: PlayerEventName, cb: Listener): void {
    const set = playerListeners.get(event);
    if (!set) return;
    set.delete(cb);
    if (set.size === 0) playerListeners.delete(event);
  },
  getState: playerState,
};

export const pluginMpv = {
  set(prop: string, value: any): void {
    const v = currentVideo();
    if (typeof prop !== 'string' || !prop) return;
    if (!v) { core().logger('mpv').warn('mpv.set(' + prop + '): no active video'); return; }
    try {
      switch (prop) {
        case 'pause': if (value) v.pause(); else void v.play().catch(() => {}); return;
        case 'time-pos': { const n = Number(value); if (Number.isFinite(n)) v.currentTime = Math.max(0, n); return; }
        case 'volume': { const n = Number(value); if (Number.isFinite(n)) v.volume = Math.min(1, Math.max(0, n / 100)); return; }
        case 'mute': v.muted = !!value; return;
        case 'speed': { const n = Number(value); if (Number.isFinite(n) && n > 0) v.playbackRate = n; return; }
        default: core().logger('mpv').warn('mpv.set: property "' + prop + '" is not supported on webOS (no-op)');
      }
    } catch (e) { core().logger('mpv').warn('mpv.set(' + prop + ') failed: ' + e); }
  },
  command(name: string, ...args: any[]): void {
    const v = currentVideo();
    if (typeof name !== 'string' || !name) return;
    switch (name) {
      case 'seek': {
        const n = Number(args[0]);
        if (!v || !Number.isFinite(n)) return;
        const mode = String(args[1] || 'relative');
        v.currentTime = Math.max(0, mode.startsWith('absolute') ? n : v.currentTime + n);
        return;
      }
      case 'cycle': if (args[0] === 'pause' && v) { if (v.paused) void v.play().catch(() => {}); else v.pause(); return; } break;
      case 'stop': synthEscape(); return;
      case 'set': if (typeof args[0] === 'string') { pluginMpv.set(args[0], args[1]); return; } break;
      default: break;
    }
    core().logger('mpv').warn('mpv.command: "' + name + '" is not supported on webOS (no-op)');
  },
  observe(prop: string, cb: (value: any, prop: string) => void): () => void {
    if (typeof prop !== 'string' || !prop || typeof cb !== 'function') return () => {};
    let set = propListeners.get(prop);
    if (!set) { set = new Set(); propListeners.set(prop, set); }
    set.add(cb);
    const v = currentVideo();
    if (v) { attachVideoEvents(v); const val = propValue(prop); if (val !== null && val !== undefined) setTimeout(() => { try { cb(val, prop); } catch (e) { console.error(e); } }, 0); }
    return () => { const cur = propListeners.get(prop); if (!cur) return; cur.delete(cb); if (cur.size === 0) propListeners.delete(prop); };
  },
};

export function mpvGetProperty(prop: string): string | null {
  const val = propValue(prop);
  if (val === undefined || val === null) return null;
  return typeof val === 'object' ? JSON.stringify(val) : String(val);
}

// ================================================================================================
// Route wiring
// ================================================================================================
let watchTimer: ReturnType<typeof setInterval> | null = null;
let watchTicks = 0;

function onVideo(v: HTMLVideoElement): void {
  persistVolume(v);
  attachVideoEvents(v);
  applyAspect();
  if (!core().platform.isWebOS) htmlVideoFallbacks(v);
}

function startWatching(): void {
  if (watchTimer) return;
  void waitForElm('video', 15000).then((v) => onVideo(v as HTMLVideoElement)).catch(() => {});
  watchTimer = setInterval(() => {
    if (!inPlayerRoute()) { stopWatching(); return; }
    const v = currentVideo();
    if (v) { if (!attached.has(v)) onVideo(v); else applyAspect(); }
    if (++watchTicks % 3 === 0) void autoSyncSubtitles();
  }, 1000);
}

function stopWatching(): void {
  if (watchTimer) { clearInterval(watchTimer); watchTimer = null; }
  hideStats();
  closeOverlayById('player-panel');
  stopSecondary();
  closeAudioMenu();
  syncKey = '';
  aiTitle = '';
  dubbedPicked = null;
  dubbedDone = '';
  aiCopies = [];
  publishSynced([], {});
}

function onRoute(): void {
  if (inPlayerRoute()) startWatching(); else if (watchTimer) stopWatching();
}

export function installPlayer(): void {
  // P23: stremio-video asks a local streaming server for the file's own audio/subtitle tracks; the TV has none,
  // so the file's subtitle tracks are read from its header here instead (a 256 KiB range read, nothing stored).
  (window as any).__etvMkvTracks = (url: string) => readMkvInfo(url).then((info) => info ? tracksForPlayer(info) : Promise.reject(new Error('no track list')));
  // P24 (beta.34): every external subtitle's text, without hearing-impaired notes when that option is on
  (window as any).__etvSubText = (text: string) => (core().prefs.getBool(SUB_NO_SDH_KEY, true) ? stripSdh(text) : text);
  // P22 (beta.34): audio or in-file subtitle tracks changed: forced subtitles for a film dubbed into Spanish
  window.addEventListener('etv-player-tracks', () => { if (inPlayerRoute()) dubbedSoon(); });
  window.addEventListener('hashchange', onRoute);
  window.addEventListener('resize', () => { if (inPlayerRoute()) applyAspect(); });
  window.addEventListener('etv-cycle-aspect', () => { if (inPlayerRoute()) cycleAspect(); });
  onRoute();
}
