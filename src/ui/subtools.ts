// beta.34: subtitle helpers that src/ui/player.ts uses. Pure functions: no DOM and no storage; the network is passed in.
// - stripSdh: removes hearing-impaired notes ([door creaks], (SIGHS), speaker names) from SRT / WebVTT text.
// - isForcedTrack: a subtitle with only the lines in another language (for dubbed films).
// - translateCues: translates subtitle lines with Google's Gemini API, using the viewer's own key.

export interface TextCue { start: number; end: number; text: string }

const UPPER = 'A-ZÁÉÍÓÚÑÜÀÈÌÒÙÇÂÊÎÔÛÄËÏÖ';
const SPEAKER = new RegExp('^((?:<[^>]+>|\\{[^}]*\\})*\\s*[-–—]?\\s*)[' + UPPER + '][' + UPPER + '0-9 .\'#&-]{1,30}:(?=\\s|$)\\s*');
const ONLY_PAREN = /^((?:<[^>]+>|\{[^}]*\})*\s*[-–—]?\s*)\([^)]*\)\s*((?:<\/[^>]+>)*)\s*$/;
const NOTHING_LEFT = /^(?:\s|[-–—]|<\/?[a-z]+>|\{[^}]*\}|[♪♫#*]|\.{3}|…)*$/i;

function cleanLine(line: string): string {
  let s = line.replace(/\[[^\]]*\]/g, '');
  s = s.replace(ONLY_PAREN, '$1$2');
  s = s.replace(/\(([^)]*)\)/g, (all, inner: string) => (/[a-záéíóúñü]/.test(inner) ? all : ''));
  s = s.replace(SPEAKER, '$1');
  s = s.replace(/<(i|b|u)>\s*<\/\1>/gi, '').replace(/[ \t]{2,}/g, ' ').replace(/\s+$/, '');
  return NOTHING_LEFT.test(s) ? '' : s;
}

/** Removes sound descriptions and speaker names. Lines that end up empty go, and so do cues with nothing left.
 *  Text that is not SRT or WebVTT (ASS has its own styling) is returned unchanged. */
export function stripSdh(text: string): string {
  if (typeof text !== 'string' || text.indexOf('-->') === -1 || /^﻿?\s*\[Script Info\]/i.test(text)) return text;
  const blocks = text.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n+/);
  const out: string[] = [];
  let changed = false;
  for (const block of blocks) {
    const lines = block.split('\n');
    const at = lines.findIndex((l) => l.indexOf('-->') !== -1);
    if (at === -1) { out.push(block); continue; } // WEBVTT header, NOTE, STYLE
    const body = lines.slice(at + 1);
    const kept = body.map(cleanLine).filter((l) => l !== '');
    if (kept.length !== body.length || kept.some((l, i) => l !== body[i])) changed = true;
    if (kept.length === 0) continue;
    // two speakers, one of them removed: the dash of the one left goes too
    if (kept.length === 1 && body.length > 1) kept[0] = kept[0].replace(/^((?:<[^>]+>|\{[^}]*\})*)\s*[-–—]\s*/, '$1');
    out.push(lines.slice(0, at + 1).concat(kept).join('\n'));
  }
  return changed ? out.join('\n\n') + '\n' : text;
}

/** A subtitle with only the foreign-language lines: flagged forced in the file, or named so by the addon. */
export function isForcedTrack(t: any): boolean {
  if (!t) return false;
  if (t.forced === true) return true;
  return /(^|[^a-z])(forced|forzad[oa]s?|forcés?)([^a-z]|$)/i.test(String(t.label || '') + ' ' + String(t.addonSubtitleId || ''));
}

// ---- AI translation (Gemini) -----------------------------------------------------------------------------------
// lite first: about 6 s per 100 lines on the free tier (Dec 2026); the full Flash model thinks for about 2 minutes
export const GEMINI_MODELS = ['gemini-flash-lite-latest', 'gemini-flash-latest'];
const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models/';
const CHUNK = 100;

export type TranslateErrorKind = 'bad-key' | 'no-credit' | 'quota' | 'failed' | 'mismatch';
export class TranslateError extends Error {
  kind: TranslateErrorKind;
  constructor(kind: TranslateErrorKind, message: string) { super(message); this.kind = kind; }
}

export function translationPrompt(lines: string[], from: string): string {
  return 'You translate film and TV subtitles from ' + from + ' into natural Latin American Spanish (neutral, as in Latin American dubbing).\n'
    + 'Translate every item of the JSON array below. Answer with a JSON array of exactly ' + lines.length + ' strings, in the same order, one translation per item.\n'
    + 'Keep line breaks (\\n), tags such as <i> and </i>, and music notes. Do not merge, split, skip or explain items.\n\n'
    + JSON.stringify(lines);
}

/** The model's answer as exactly n strings, or null. */
export function parseTranslation(answer: string, n: number): string[] | null {
  const m = /\[[\s\S]*\]/.exec(String(answer || ''));
  if (!m) return null;
  try {
    const arr = JSON.parse(m[0]);
    if (!Array.isArray(arr) || arr.length !== n || !arr.every((x) => typeof x === 'string')) return null;
    return arr;
  } catch { return null; }
}

export interface TranslateOptions {
  key: string;
  from: string;
  fetch: (url: string, init: any) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;
  sleep: (ms: number) => Promise<void>;
  models?: string[];
  /** false stops the work (the viewer left the title) */
  stillWanted?: () => boolean;
  onChunk?: (done: number, total: number) => void;
}

function retryDelay(body: any): number {
  const details = Array.isArray(body?.error?.details) ? body.error.details : [];
  for (const d of details) {
    const m = /^(\d+(?:\.\d+)?)s$/.exec(String(d?.retryDelay || ''));
    if (m) return Math.min(60, Number(m[1]) + 1) * 1000;
  }
  return 20000;
}

async function askGemini(lines: string[], o: TranslateOptions, models: string[]): Promise<string[]> {
  const body = JSON.stringify({
    contents: [{ role: 'user', parts: [{ text: translationPrompt(lines, o.from) }] }],
    generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: { type: 'ARRAY', items: { type: 'STRING' } } },
  });
  let tries = 0;
  for (;;) {
    if (o.stillWanted && !o.stillWanted()) throw new TranslateError('failed', 'stopped');
    const model = models[0];
    const res = await o.fetch(GEMINI_URL + encodeURIComponent(model) + ':generateContent', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': o.key }, body,
    });
    let data: any = null;
    try { data = await res.json(); } catch { /* no body */ }
    if (res.ok) {
      const text = (data?.candidates?.[0]?.content?.parts || []).map((p: any) => String(p?.text || '')).join('');
      const out = parseTranslation(text, lines.length);
      if (out) return out;
      if (++tries >= 2) throw new TranslateError('mismatch', 'the answer did not have ' + lines.length + ' lines');
      continue;
    }
    const reason = String(data?.error?.status || '') + ' ' + String(data?.error?.message || '');
    if (res.status === 404 && models.length > 1) { models.shift(); continue; } // that model name is gone: the next one
    if (res.status === 400 && /API_KEY|api key/i.test(reason)) throw new TranslateError('bad-key', 'the key was refused');
    // a key from a project with prepaid billing and no credit left (a free key has no billing at all)
    if (res.status === 402) throw new TranslateError('no-credit', 'the key\'s project has no prepaid credit left');
    if (res.status === 401 || res.status === 403) throw new TranslateError('bad-key', 'the key was refused (' + res.status + ')');
    if (res.status === 429 || res.status === 503 || res.status === 500) {
      if (++tries >= 4) throw new TranslateError(res.status === 429 ? 'quota' : 'failed', 'Gemini is busy or the daily quota is used up (' + res.status + ')');
      await o.sleep(res.status === 429 ? retryDelay(data) : 5000);
      continue;
    }
    throw new TranslateError('failed', 'Gemini answered ' + res.status);
  }
}

/** One batch. When the answer keeps having another number of lines, the batch is split in halves; a piece of 10 lines or
 *  fewer that still does not match keeps its original text, so one odd line never loses the whole film. */
async function translateBatch(lines: string[], o: TranslateOptions, models: string[]): Promise<{ text: string[]; kept: number }> {
  try {
    return { text: await askGemini(lines, o, models), kept: 0 };
  } catch (e) {
    if (!(e instanceof TranslateError) || e.kind !== 'mismatch') throw e;
    if (lines.length <= 10) return { text: lines.slice(), kept: lines.length };
    const half = Math.ceil(lines.length / 2);
    const a = await translateBatch(lines.slice(0, half), o, models);
    const b = await translateBatch(lines.slice(half), o, models);
    return { text: a.text.concat(b.text), kept: a.kept + b.kept };
  }
}

/** Translates the text of every cue (timings stay): 100 lines per request, 3 requests at a time.
 *  `kept` counts the lines left untranslated. */
export async function translateCues(cues: TextCue[], o: TranslateOptions & { parallel?: number }): Promise<TextCue[] & { kept?: number }> {
  const models = (o.models || GEMINI_MODELS).slice();
  const batches: TextCue[][] = [];
  for (let i = 0; i < cues.length; i += CHUNK) batches.push(cues.slice(i, i + CHUNK));
  const results: string[][] = new Array(batches.length);
  let next = 0, done = 0, kept = 0;
  let failure: unknown = null;
  const worker = async (): Promise<void> => {
    while (failure === null && next < batches.length) {
      const at = next++;
      try {
        const r = await translateBatch(batches[at].map((c) => c.text), o, models);
        results[at] = r.text;
        kept += r.kept;
        done++;
        if (o.onChunk) o.onChunk(done, batches.length);
      } catch (e) { if (failure === null) failure = e; }
    }
  };
  const lanes: Array<Promise<void>> = [];
  for (let i = 0; i < Math.max(1, Math.min(o.parallel ?? 3, batches.length)); i++) lanes.push(worker());
  await Promise.all(lanes);
  if (failure !== null) throw failure;
  const out = [] as TextCue[] & { kept?: number };
  batches.forEach((b, i) => b.forEach((c, j) => out.push({ start: c.start, end: c.end, text: results[i][j] })));
  out.kept = kept;
  return out;
}
