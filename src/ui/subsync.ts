// Subtitle auto-sync (beta.33). Our own, local method: no audio, no server, no Stremio supporter feature.
// A subtitle made for one release of a film is re-timed to another release by lining up the start
// times of its lines with those of a subtitle that was made for the release being played (any
// language). Releases differ by a delay, a frame-rate speed change (23.976 / 24 / 25 fps), or both.

export interface SyncCue { start: number; end: number; text: string }
export interface SyncFit { speed: number; offset: number; matched: number; ratio: number }

// Candidate speed factors: same speed, and the common frame-rate conversions both ways.
const SPEEDS = [1, 24000 / 23976, 23976 / 24000, 25000 / 23976, 23976 / 25000, 25 / 24, 24 / 25];
const BIN = 0.2; // seconds per histogram bin
const MAX_SHIFT = 900; // seconds

function nearest(sorted: number[], t: number): number {
  let lo = 0, hi = sorted.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < t) lo = mid + 1; else hi = mid;
  }
  let best = sorted[lo];
  if (lo > 0 && Math.abs(sorted[lo - 1] - t) < Math.abs(best - t)) best = sorted[lo - 1];
  return best;
}

function countMatches(ref: number[], src: number[], speed: number, offset: number, tol: number): number {
  let n = 0;
  for (const s of src) if (Math.abs(nearest(ref, s * speed + offset) - (s * speed + offset)) <= tol) n++;
  return n;
}

/** Least-squares line through the pairs that already match within tol. */
function refine(ref: number[], src: number[], speed: number, offset: number, tol: number): { speed: number; offset: number } {
  let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (const s of src) {
    const t = s * speed + offset;
    const r = nearest(ref, t);
    if (Math.abs(r - t) > tol) continue;
    n++; sx += s; sy += r; sxx += s * s; sxy += s * r;
  }
  const den = n * sxx - sx * sx;
  if (n < 20 || den === 0) return { speed, offset };
  const k = (n * sxy - sx * sy) / den;
  // keep the refined speed close to the candidate; a wild slope means the pairs were noise
  if (Math.abs(k - speed) > 0.002) return { speed, offset };
  return { speed: k, offset: (sy - k * sx) / n };
}

/** Finds speed and offset that map src line starts onto ref line starts. Null when no fit is good enough. */
export function alignStarts(refStarts: number[], srcStarts: number[]): SyncFit | null {
  const ref = refStarts.filter(Number.isFinite).slice().sort((a, b) => a - b);
  const src = srcStarts.filter(Number.isFinite).slice().sort((a, b) => a - b);
  if (ref.length < 30 || src.length < 30) return null;
  const step = Math.max(1, Math.floor(src.length / 400)); // keep the vote cheap on a TV (the refinement uses every line)
  const sample = src.filter((_, i) => i % step === 0);
  const bins = Math.round((2 * MAX_SHIFT) / BIN) + 1;
  let best: { speed: number; offset: number; votes: number } | null = null;
  for (const speed of SPEEDS) {
    const hist = new Uint16Array(bins);
    for (const s of sample) {
      const t = s * speed;
      // only ref lines that could be within MAX_SHIFT of this line
      let lo = 0, hi = ref.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (ref[mid] < t - MAX_SHIFT) lo = mid + 1; else hi = mid; }
      for (let j = lo; j < ref.length && ref[j] <= t + MAX_SHIFT; j++) {
        hist[Math.round((ref[j] - t + MAX_SHIFT) / BIN)]++;
      }
    }
    for (let b = 1; b < bins - 1; b++) {
      const votes = hist[b - 1] + hist[b] + hist[b + 1];
      if (!best || votes > best.votes) best = { speed, offset: b * BIN - MAX_SHIFT, votes };
    }
  }
  if (!best) return null;
  let fit = { speed: best.speed, offset: best.offset };
  fit = refine(ref, src, fit.speed, fit.offset, 0.6);
  fit = refine(ref, src, fit.speed, fit.offset, 0.3);
  const matched = countMatches(ref, src, fit.speed, fit.offset, 0.3);
  const ratio = matched / src.length;
  // translations split and merge lines, so a real fit lands well above chance but not near 100%
  if (ratio < 0.35) return null;
  return { speed: fit.speed, offset: fit.offset, matched, ratio };
}

// ---------- versions with cuts: a different delay per stretch of the film ----------

export interface SyncPiece { fromLine: number; speed: number; offset: number }
export interface SyncPieces { pieces: SyncPiece[]; matched: number; ratio: number; cost: number }

const WIN = 40; // lines per window
const CHANGE_COST = 6; // a cut must be worth more than this many lines to be believed

/** Best delay for one window of lines at a fixed speed, and how many of its lines it lines up. */
function windowOffset(ref: number[], win: number[], speed: number): { offset: number; hits: number } | null {
  const bins = Math.round((2 * MAX_SHIFT) / BIN) + 1;
  const hist = new Uint16Array(bins);
  for (const s of win) {
    const t = s * speed;
    let lo = 0, hi = ref.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (ref[mid] < t - MAX_SHIFT) lo = mid + 1; else hi = mid; }
    for (let j = lo; j < ref.length && ref[j] <= t + MAX_SHIFT; j++) hist[Math.round((ref[j] - t + MAX_SHIFT) / BIN)]++;
  }
  let bestB = -1, bestV = 0;
  for (let b = 1; b < bins - 1; b++) { const v = hist[b - 1] + hist[b] + hist[b + 1]; if (v > bestV) { bestV = v; bestB = b; } }
  if (bestB < 0) return null;
  // mean residual of the lines near that delay
  let offset = bestB * BIN - MAX_SHIFT, n = 0, sum = 0;
  for (const s of win) { const d = nearest(ref, s * speed + offset) - (s * speed + offset); if (Math.abs(d) <= 0.6) { n++; sum += d; } }
  if (n) offset += sum / n;
  return { offset, hits: countMatches(ref, win, speed, offset, 0.3) };
}

/**
 * For releases that differ by cuts (an extra scene, another intro, a cinema recording): one speed for the whole
 * film, but the delay may change between stretches. Windows of lines vote for a delay; a dynamic program then
 * gives every line one of those delays, paying CHANGE_COST for each change, so a cut is only believed where
 * enough lines support it. Null when even that does not line up half the lines.
 */
export function alignPiecewise(refStarts: number[], srcStarts: number[], speeds: number[] = SPEEDS): SyncPieces | null {
  const ref = refStarts.filter(Number.isFinite).slice().sort((a, b) => a - b);
  const src = srcStarts.filter(Number.isFinite).slice().sort((a, b) => a - b);
  if (ref.length < 60 || src.length < 60) return null;
  let best: SyncPieces | null = null;
  for (const speed of speeds) {
    // candidate delays from windows that line up at least half their lines
    const cands: number[] = [];
    for (let i = 0; i + WIN / 2 < src.length; i += WIN / 2) {
      const w = windowOffset(ref, src.slice(i, i + WIN), speed);
      if (w && w.hits >= Math.min(WIN, src.length - i) * 0.5 && !cands.some((c) => Math.abs(c - w.offset) < 0.3)) cands.push(w.offset);
    }
    if (cands.length === 0 || cands.length > 40) continue;
    // hit[i][k]: line i lines up under delay k
    const S = cands.length, N = src.length;
    const cost = new Float64Array(S), next = new Float64Array(S);
    const from: Uint8Array[] = [];
    const hit = (i: number, k: number) => Math.abs(nearest(ref, src[i] * speed + cands[k]) - (src[i] * speed + cands[k])) <= 0.3;
    for (let k = 0; k < S; k++) cost[k] = hit(0, k) ? 0 : 1;
    for (let i = 1; i < N; i++) {
      let m = 0;
      for (let k = 1; k < S; k++) if (cost[k] < cost[m]) m = k;
      const back = new Uint8Array(S);
      for (let k = 0; k < S; k++) {
        const stay = cost[k], jump = cost[m] + CHANGE_COST;
        back[k] = stay <= jump ? k : m;
        next[k] = Math.min(stay, jump) + (hit(i, k) ? 0 : 1);
      }
      from.push(back);
      cost.set(next);
    }
    let k = 0;
    for (let j = 1; j < S; j++) if (cost[j] < cost[k]) k = j;
    const per = new Array<number>(N);
    per[N - 1] = k;
    for (let i = N - 1; i > 0; i--) { k = from[i - 1][k]; per[i - 1] = k; }
    const pieces: SyncPiece[] = [];
    let matched = 0;
    for (let i = 0; i < N; i++) {
      if (i === 0 || per[i] !== per[i - 1]) pieces.push({ fromLine: i, speed, offset: cands[per[i]] });
      if (hit(i, per[i])) matched++;
    }
    // lines missed plus the price of every cut: the speed that explains the film with the fewest of both wins
    const total = cost[per[N - 1]];
    if (!best || total < best.cost) best = { pieces, matched, ratio: matched / N, cost: total };
  }
  if (!best || best.ratio < 0.5) return null;
  return best;
}

/** Applies pieces to cues sorted by start time (the same order the pieces were found in). */
export function applyPieces<T extends SyncCue>(cues: T[], fit: SyncPieces): T[] {
  const sorted = cues.slice().sort((a, b) => a.start - b.start);
  let p = 0;
  return sorted.map((c, i) => {
    while (p + 1 < fit.pieces.length && fit.pieces[p + 1].fromLine <= i) p++;
    const { speed, offset } = fit.pieces[p];
    return { ...c, start: c.start * speed + offset, end: c.end * speed + offset };
  }).filter((c) => c.end > 0);
}

export function applyFit<T extends SyncCue>(cues: T[], fit: { speed: number; offset: number }): T[] {
  return cues.map((c) => ({ ...c, start: c.start * fit.speed + fit.offset, end: c.end * fit.speed + fit.offset }))
    .filter((c) => c.end > 0);
}

function srtTime(t: number): string {
  const ms = Math.max(0, Math.round(t * 1000));
  const p = (n: number, w: number) => String(n).padStart(w, '0');
  return p(Math.floor(ms / 3600000), 2) + ':' + p(Math.floor(ms / 60000) % 60, 2) + ':' + p(Math.floor(ms / 1000) % 60, 2) + ',' + p(ms % 1000, 3);
}

export function toSrt(cues: SyncCue[]): string {
  return cues.map((c, i) => (i + 1) + '\n' + srtTime(c.start) + ' --> ' + srtTime(c.end) + '\n' + c.text + '\n').join('\n');
}

// ---------- which subtitle belongs to which release ----------

const SOURCES: [RegExp, string][] = [
  [/\b(amzn|amazon)\b/, 'amzn'], [/\b(it|itunes|aptv|atvp)\b/, 'itunes'], [/\b(nf|netflix)\b/, 'nf'],
  [/\b(dsnp|disney)\b/, 'dsnp'], [/\b(hmax|max)\b/, 'max'],
  [/\b(cam|hdcam|ts|telesync|hdts)\b/, 'cam'], [/\b(blu-?ray|bdrip|brrip|bdremux|remux)\b/, 'bluray'],
];

function tokens(name: string): { words: Set<string>; source: string | null; res: string | null } {
  const n = name.toLowerCase().replace(/[._()[\]]+/g, ' ');
  let source: string | null = null;
  for (const [re, id] of SOURCES) if (re.test(n)) { source = id; break; }
  const res = (n.match(/\b(2160p|1080p|720p|480p|4k|uhd)\b/) || [null])[0];
  const words = new Set(n.split(/[\s-]+/).filter((w) => w.length >= 3));
  return { words, source, res: res === '4k' || res === 'uhd' ? '2160p' : res };
}

function group(s: string): string | undefined {
  const m = s.toLowerCase().replace(/(\s*·\s*hi)+\s*$/, '').replace(/\.(srt|vtt|ass|ssa|mkv|mp4|avi)$/, '').replace(/\s*\(.*\)\s*$/, '')
    .replace(/(\.[a-z]{2,3}(\[[a-z]+\])?)+$/, '').match(/-([a-z0-9]+)\s*$/);
  return m ? m[1] : undefined;
}

/** How likely a subtitle made for `release` matches the video file `video` (higher is better, 0 or less = unrelated). */
export function releaseScore(video: string, release: string): number {
  if (!video || !release) return 0;
  const a = tokens(video), b = tokens(release);
  let score = 0;
  if (a.source && b.source) score += a.source === b.source ? 4 : -4;
  if (a.res && b.res && a.res === b.res) score += 1;
  const ga = group(video), gb = group(release);
  if (ga && gb && ga === gb) score += 6; // the release group is the strongest hint
  for (const w of a.words) if (b.words.has(w) && !/^(the|and|2160p|1080p|720p|web|h264|h265|x264|x265|ddp5|atmos)$/.test(w)) score += 0.2;
  return score;
}

/**
 * The best re-timing of src onto ref: one speed and delay for the whole film when that explains it, otherwise
 * a delay per stretch (cuts). Both are judged the same way (lines missed + CHANGE_COST per cut), so a cut is only
 * used where it lines up clearly more lines than a single delay does. Null when neither lines up enough.
 */
export function alignBest(refStarts: number[], srcStarts: number[]): SyncPieces | null {
  const src = srcStarts.filter(Number.isFinite);
  const whole = alignStarts(refStarts, srcStarts);
  const single: SyncPieces | null = whole
    ? { pieces: [{ fromLine: 0, speed: whole.speed, offset: whole.offset }], matched: whole.matched, ratio: whole.ratio, cost: src.length - whole.matched }
    : null;
  // a release without cuts already lines up most lines (translations split and merge some, so 70% is a clear fit);
  // cuts do not change the speed, so only the speed found is tried (this runs on the TV's main thread)
  if (single && single.ratio >= 0.7) return single;
  const cut = alignPiecewise(refStarts, srcStarts, single ? [single.pieces[0].speed] : SPEEDS);
  if (cut && cut.pieces.length > 1 && (!single || cut.cost < single.cost)) return cut;
  return single;
}
