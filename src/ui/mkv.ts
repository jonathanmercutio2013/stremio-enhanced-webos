// Matroska reader (beta.33). Reads only small byte ranges of the stream that is playing:
// - the subtitle tracks inside the file, so the TV's own player can show them (stremio-video normally asks a local
//   streaming server for this list, and there is none on the TV; patch P23);
// - the file's index (Cues), which holds the start time of every line of those subtitles, so external subtitles can
//   be re-timed to this exact file (subsync.ts).
// Nothing is stored and nothing is sent anywhere but the stream's own server.

export interface MkvTrack { num: number; type: number; codec: string; lang: string; name: string; forced: boolean }
export interface MkvInfo { segStart: number; scale: number; cuesPos: number; tracks: MkvTrack[] }

const HEAD_BYTES = 262144;
const MAX_CUES_BYTES = 16 * 1048576;

function vint(b: Uint8Array, p: number, keepMarker: boolean): { v: number; n: number; unknown: boolean } | null {
  if (p >= b.length) return null;
  const first = b[p];
  let n = 1, mask = 0x80;
  while (n <= 8 && !(first & mask)) { n++; mask >>= 1; }
  if (n > 8 || p + n > b.length) return null;
  let v = keepMarker ? first : first & (mask - 1);
  let allOnes = (first & (mask - 1)) === mask - 1;
  for (let i = 1; i < n; i++) { v = v * 256 + b[p + i]; if (b[p + i] !== 0xff) allOnes = false; }
  return { v, n, unknown: !keepMarker && allOnes };
}

function uint(b: Uint8Array, p: number, n: number): number {
  let v = 0;
  for (let i = 0; i < n && p + i < b.length; i++) v = v * 256 + b[p + i];
  return v;
}

function str(b: Uint8Array, p: number, n: number): string {
  let s = '';
  for (let i = 0; i < n && p + i < b.length; i++) if (b[p + i]) s += String.fromCharCode(b[p + i]);
  try { return decodeURIComponent(escape(s)); } catch { return s; }
}

/** The child elements between start and end; an element running past the buffer is still reported (data may be cut). */
export function* children(b: Uint8Array, start: number, end: number): Generator<{ id: number; data: number; size: number }> {
  let p = start;
  while (p < end && p < b.length - 1) {
    const id = vint(b, p, true);
    if (!id) return;
    const sz = vint(b, p + id.n, false);
    if (!sz) return;
    const data = p + id.n + sz.n;
    const size = sz.unknown ? end - data : sz.v;
    yield { id: id.v, data, size };
    if (sz.unknown) return;
    p = data + size;
  }
}

/** Parses the start of a Matroska file. Null when it is not one, or its track list is not in the first bytes. */
export function parseMkvHead(head: Uint8Array): MkvInfo | null {
  if (uint(head, 0, 4) !== 0x1A45DFA3) return null;
  let segStart = -1, segEnd = 0;
  for (const e of children(head, 0, head.length)) if (e.id === 0x18538067) { segStart = e.data; segEnd = e.data + e.size; break; }
  if (segStart < 0) return null;
  let cuesPos = -1, scale = 1e6, sawTracks = false;
  const tracks: MkvTrack[] = [];
  for (const e of children(head, segStart, Math.min(segEnd, head.length))) {
    if (e.id === 0x114D9B74) { // SeekHead
      for (const s of children(head, e.data, e.data + e.size)) if (s.id === 0x4DBB) {
        let sid = 0, spos = -1;
        for (const f of children(head, s.data, s.data + s.size)) {
          if (f.id === 0x53AB) sid = vint(head, f.data, true)?.v ?? 0;
          if (f.id === 0x53AC) spos = uint(head, f.data, f.size);
        }
        if (sid === 0x1C53BB6B && spos >= 0) cuesPos = segStart + spos;
      }
    } else if (e.id === 0x1549A966) { // Info
      for (const f of children(head, e.data, e.data + e.size)) if (f.id === 0x2AD7B1) scale = uint(head, f.data, f.size) || 1e6;
    } else if (e.id === 0x1654AE6B) { // Tracks
      if (e.data + e.size > head.length) return null;
      sawTracks = true;
      for (const t of children(head, e.data, e.data + e.size)) if (t.id === 0xAE) {
        const tr: MkvTrack = { num: 0, type: 0, codec: '', lang: 'eng', name: '', forced: false };
        let bcp = '';
        for (const f of children(head, t.data, t.data + t.size)) {
          if (f.id === 0xD7) tr.num = uint(head, f.data, f.size);
          else if (f.id === 0x83) tr.type = uint(head, f.data, f.size);
          else if (f.id === 0x86) tr.codec = str(head, f.data, f.size);
          else if (f.id === 0x22B59C) tr.lang = str(head, f.data, f.size);
          else if (f.id === 0x22B59D) bcp = str(head, f.data, f.size);
          else if (f.id === 0x536E) tr.name = str(head, f.data, f.size);
          else if (f.id === 0x55AA) tr.forced = uint(head, f.data, f.size) === 1;
        }
        // the menu groups by the three-letter code; a region the name does not already give goes in the name
        if (bcp && /^es-(419|mx|ar|co|cl|us)/i.test(bcp) && !tr.name) tr.name = 'Latino';
        tracks.push(tr);
      }
    } else if (e.id === 0x1F43B675) break; // first Cluster: the header is over
  }
  return sawTracks ? { segStart, scale, cuesPos, tracks } : null;
}

/** Start times (seconds) of every indexed line, per subtitle track number, from the Cues element. */
export function parseCues(cues: Uint8Array, scale: number, subtitleNums: number[]): Map<number, number[]> {
  const out = new Map<number, number[]>();
  for (const n of subtitleNums) out.set(n, []);
  for (const cp of children(cues, 0, cues.length)) {
    if (cp.id !== 0xBB) continue;
    let time = -1;
    const tks: number[] = [];
    for (const f of children(cues, cp.data, cp.data + cp.size)) {
      if (f.id === 0xB3) time = uint(cues, f.data, f.size);
      else if (f.id === 0xB7) for (const g of children(cues, f.data, f.data + f.size)) if (g.id === 0xF7) tks.push(uint(cues, g.data, g.size));
    }
    if (time < 0) continue;
    for (const k of tks) out.get(k)?.push(time * scale / 1e9);
  }
  for (const [k, v] of out) { v.sort((a, b) => a - b); if (v.length === 0) out.delete(k); }
  return out;
}

/** What stremio-video's tracks list expects (the streaming server's /tracks answer). */
export function tracksForPlayer(info: MkvInfo): Array<{ id: number; type: 'text'; lang: string; label: string | null; codec: string; forced: boolean }> {
  const codec = (c: string) => c === 'S_HDMV/PGS' ? 'HDMV/PGS' : c === 'S_VOBSUB' ? 'VOBSUB' : c.replace(/^S_TEXT\//, '').replace(/^S_/, '');
  return info.tracks.filter((t) => t.type === 0x11).map((t) => ({
    id: t.num, type: 'text', lang: t.lang || 'eng', label: (t.name || '') + (t.forced && !/forced|forzad/i.test(t.name) ? ' (forced)' : '') || null, codec: codec(t.codec),
    // beta.34: the "dubbed films" option picks this one when the audio is Spanish
    forced: !!t.forced,
  }));
}

// ---------- reading the stream ----------

async function range(url: string, from: number, to: number): Promise<Uint8Array> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const r = await fetch(url, { headers: { Range: 'bytes=' + from + '-' + to }, credentials: 'omit', signal: ctrl.signal });
    // a server that ignores Range would send the whole file: stop it right away
    if (r.status !== 206) { ctrl.abort(); throw new Error('no byte ranges (HTTP ' + r.status + ')'); }
    const body = new Uint8Array(await r.arrayBuffer());
    if (body.length > to - from + 1) throw new Error('range too long');
    return body;
  } finally {
    clearTimeout(timer);
  }
}

const infoCache = new Map<string, Promise<MkvInfo | null>>();

export function readMkvInfo(url: string): Promise<MkvInfo | null> {
  if (!/^https?:\/\//i.test(url)) return Promise.resolve(null);
  let p = infoCache.get(url);
  if (!p) {
    p = range(url, 0, HEAD_BYTES - 1).then(parseMkvHead).catch(() => null);
    infoCache.set(url, p);
    if (infoCache.size > 4) infoCache.delete(infoCache.keys().next().value as string);
  }
  return p;
}

/** Line start times of the file's own subtitle tracks, from its index. Null when the file has none indexed. */
export async function readMkvSubtitleTimes(url: string): Promise<{ info: MkvInfo; times: Map<number, number[]> } | null> {
  const info = await readMkvInfo(url);
  if (!info || info.cuesPos < 0) return null;
  const subs = info.tracks.filter((t) => t.type === 0x11 && /^S_TEXT\//.test(t.codec)).map((t) => t.num);
  if (subs.length === 0) return null;
  const hdr = await range(url, info.cuesPos, info.cuesPos + 15);
  const id = vint(hdr, 0, true);
  if (!id || id.v !== 0x1C53BB6B) return null;
  const sz = vint(hdr, id.n, false);
  if (!sz || sz.unknown || sz.v > MAX_CUES_BYTES) return null;
  const start = info.cuesPos + id.n + sz.n;
  const cues = await range(url, start, start + sz.v - 1);
  return { info, times: parseCues(cues, info.scale, subs) };
}

/** The OpenSubtitles file hash (size + 64-bit sums of the first and last 64 KiB), from two small reads. */
export async function openSubtitlesHash(url: string, size: number): Promise<string | null> {
  if (!(size > 131072)) return null;
  const [head, tail] = await Promise.all([range(url, 0, 65535), range(url, size - 65536, size - 1)]);
  if (head.length !== 65536 || tail.length !== 65536) return null;
  let lo = size % 4294967296, hi = Math.floor(size / 4294967296);
  for (const buf of [head, tail]) {
    const dv = new DataView(buf.buffer, buf.byteOffset, 65536);
    for (let i = 0; i < 65536; i += 8) {
      lo += dv.getUint32(i, true);
      hi += dv.getUint32(i + 4, true);
      if (lo >= 4294967296) { lo -= 4294967296; hi += 1; }
      hi %= 4294967296;
    }
  }
  return hi.toString(16).padStart(8, '0') + lo.toString(16).padStart(8, '0');
}
