// beta.33: subtitle auto-sync (src/ui/subsync.ts). Synthetic line timings only; no subtitle files are shipped.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { suite, assert } from '../lib/t.mjs';
import { ROOT } from '../lib/paths.mjs';

const require = createRequire(import.meta.url);
const { build } = require(path.join(ROOT, 'node_modules', 'esbuild'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'etv-subsync-'));
const out = path.join(tmp, 'subsync.mjs');
await build({ entryPoints: [path.join(ROOT, 'src', 'ui', 'subsync.ts')], outfile: out, bundle: true, format: 'esm', platform: 'node', logLevel: 'error' });
const { alignStarts, alignBest, applyFit, applyPieces, releaseScore, toSrt } = await import(pathToFileURL(out).href);
const mkvOut = path.join(tmp, 'mkv.mjs');
await build({ entryPoints: [path.join(ROOT, 'src', 'ui', 'mkv.ts')], outfile: mkvOut, bundle: true, format: 'esm', platform: 'node', logLevel: 'error' });
const { parseMkvHead, parseCues, tracksForPlayer } = await import(pathToFileURL(mkvOut).href);
const s = suite('subsync-unit');

let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const ref = [];
for (let t = 60; t < 7600; t += 1 + rnd() * 5) ref.push(t);

// a translation made for another release: 23.976 fps instead of 24, starts 5.9 s earlier, some lines merged
const speed = 23976 / 24000, offset = 5.9;
const src = ref.filter(() => rnd() > 0.2).map((t) => (t - offset) / speed + (rnd() - 0.5) * 0.1);
const fit = alignStarts(ref, src);
await s.check('SS-1', 'finds a fit for a frame-rate change plus delay', () => assert(!!fit));
await s.check('SS-2', 'speed within 0.0002', () => assert(fit && Math.abs(fit.speed - speed) < 0.0002));
await s.check('SS-3', 'offset within 0.2 s', () => assert(fit && Math.abs(fit.offset - offset) < 0.2));
const moved = applyFit(src.map((t) => ({ start: t, end: t + 2, text: 'x' })), fit);
const last = moved[moved.length - 1].start, truth = (src[src.length - 1]) * speed + offset;
await s.check('SS-4', 'last line lands within 0.2 s', () => assert(Math.abs(last - truth) < 0.2));

const plain = alignStarts(ref, ref.map((t) => t - 12.3));
await s.check('SS-5', 'plain delay: speed 1 and +12.3 s', () => assert(plain && Math.abs(plain.speed - 1) < 0.0002 && Math.abs(plain.offset - 12.3) < 0.2));

const noise = []; for (let i = 0; i < 1500; i++) noise.push(rnd() * 7600);
await s.check('SS-6', 'unrelated timings give no fit', () => assert(alignStarts(ref, noise) === null));
await s.check('SS-7', 'too few lines give no fit', () => assert(alignStarts(ref.slice(0, 10), src.slice(0, 10)) === null));

const video = 'Movie.2026.2160p.iT.WEB-DL.DDP5.1.Atmos.DV.HDR.H.265-GROUPA.mkv';
await s.check('SS-8', 'same release scores high', () => assert(releaseScore(video, 'Movie.2026.2160p.iT.WEB-DL.DDP5.1.Atmos.DV.HDR.H.265-GROUPA') > 8));
await s.check('SS-9', 'other streaming service scores low', () => assert(releaseScore(video, 'Movie 2026 1080p AMZN WEB-DL DD 5.1 H264-GROUPB') < 1));
await s.check('SS-10', 'cam scores low', () => assert(releaseScore(video, 'Movie (2026) 1080p CAM x264-GROUPC') < 1));
await s.check('SS-12', 'a label ending in " · HI" still names its release group', () => assert(releaseScore(video, 'Movie.2026.2160p.iT.WEB-DL.DDP5.1.Atmos.DV.HDR.H.265-GROUPA.srt · HI') > 8));
await s.check('SS-11', 'srt output has timestamps', () => assert(/00:00:01,500 --> 00:00:03,000\nhola/.test(toSrt([{ start: 1.5, end: 3, text: 'hola' }]))));
// a release with cuts: an extra 45 s scene at 25 min and 30 s missing at 70 min, plus 23.976 vs 24 fps
const cutSrc = [];
for (const t of ref) { if (rnd() < 0.15) continue; let u = t; if (u > 1500) u += 45; if (u > 4200) u -= 30; cutSrc.push({ start: u / speed + 2, end: u / speed + 4, text: 'x', truth: t }); }
const cut = alignBest(ref, cutSrc.map((c) => c.start));
await s.check('SS-13', 'cuts: re-timed by stretches (3 pieces)', () => assert(cut && cut.pieces.length === 3, JSON.stringify(cut && cut.pieces)));
const cutErr = cut ? applyPieces(cutSrc, cut).map((c) => Math.abs(c.start - c.truth)).sort((a, b) => a - b) : [9];
await s.check('SS-14', 'cuts: 95% of lines within 0.3 s', () => assert(cutErr[Math.floor(cutErr.length * 0.95)] < 0.3, String(cutErr[Math.floor(cutErr.length * 0.95)])));
const whole = alignBest(ref, src);
await s.check('SS-15', 'no cuts: still one speed and one delay', () => assert(whole && whole.pieces.length === 1 && Math.abs(whole.pieces[0].offset - offset) < 0.2));
await s.check('SS-16', 'unrelated timings: no fit by stretches either', () => assert(alignBest(ref, noise) === null));

// Matroska: a hand-built header (EBML, Segment > SeekHead/Info/Tracks) and an index (Cues)
const vintSize = (n) => n < 0x7f ? [0x80 | n] : n < 0x3fff ? [0x40 | (n >> 8), n & 255] : [0x20 | (n >> 16), (n >> 8) & 255, n & 255];
const idBytes = (id) => { const b = []; while (id > 0) { b.unshift(id & 255); id = Math.floor(id / 256); } return b; };
const el = (id, body) => [...idBytes(id), ...vintSize(body.length), ...body];
const u = (v, n = 1) => { const b = []; for (let i = 0; i < n; i++) { b.unshift(v & 255); v = Math.floor(v / 256); } return b; };
const txt = (t) => [...Buffer.from(t, 'utf8')];
const track = (num, type, codec, lang, name, forced) => el(0xAE, [...el(0xD7, u(num)), ...el(0x83, u(type)), ...el(0x86, txt(codec)), ...el(0x22B59C, txt(lang)), ...(name ? el(0x536E, txt(name)) : []), ...(forced ? el(0x55AA, u(1)) : [])]);
const tracksEl = el(0x1654AE6B, [...track(1, 1, 'V_MPEGH/ISO/HEVC', 'und'), ...track(3, 0x11, 'S_TEXT/UTF8', 'eng'), ...track(4, 0x11, 'S_TEXT/UTF8', 'spa', 'Latino ñ'), ...track(5, 0x11, 'S_HDMV/PGS', 'eng', 'Forced', true)]);
const seek = el(0x114D9B74, el(0x4DBB, [...el(0x53AB, [0x1C, 0x53, 0xBB, 0x6B]), ...el(0x53AC, u(5000, 4))]));
const info = el(0x1549A966, el(0x2AD7B1, u(1000000, 3)));
const segBody = [...seek, ...info, ...tracksEl, ...el(0x1F43B675, [0xE7, 0x81, 0x00])];
const head = new Uint8Array([...el(0x1A45DFA3, el(0x4282, txt('matroska'))), ...el(0x18538067, segBody)]);
const mi = parseMkvHead(head);
await s.check('MK-1', 'header: 3 subtitle tracks, index position and time scale', () => assert(mi && mi.tracks.filter((t) => t.type === 0x11).length === 3 && mi.cuesPos > 5000 && mi.scale === 1000000, JSON.stringify(mi)));
const forPlayer = mi ? tracksForPlayer(mi) : [];
await s.check('MK-2', 'track list for the player: language, name (UTF-8), codec names it filters', () => assert(forPlayer.length === 3 && forPlayer[1].lang === 'spa' && forPlayer[1].label === 'Latino ñ' && forPlayer[2].codec === 'HDMV/PGS' && forPlayer[0].type === 'text' && forPlayer[0].id === 3, JSON.stringify(forPlayer)));
await s.check('MK-3', 'not a Matroska file: null', () => assert(parseMkvHead(new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112])) === null));
const cuePoint = (ms, tr) => el(0xBB, [...el(0xB3, u(ms, 4)), ...el(0xB7, [...el(0xF7, u(tr)), ...el(0xF1, u(1234, 2))])]);
const cues = new Uint8Array([...cuePoint(71170, 3), ...cuePoint(0, 1), ...cuePoint(73130, 3), ...cuePoint(71170, 4)]);
const times = parseCues(cues, 1000000, [3, 4]);
await s.check('MK-4', 'index: line start times per subtitle track, video ignored', () => assert(JSON.stringify([...times.get(3)]) === '[71.17,73.13]' && times.get(4).length === 1 && !times.has(1)));
await s.check('MK-5', 'cut-off header: null, no throw', () => assert(parseMkvHead(head.slice(0, 60)) === null));
await s.check('MK-6', 'forced flag reaches the track list', () => assert(forPlayer[2].forced === true && forPlayer[1].forced === false));

// beta.34: hearing-impaired notes, forced tracks, AI translation (src/ui/subtools.ts)
const toolsOut = path.join(tmp, 'subtools.mjs');
await build({ entryPoints: [path.join(ROOT, 'src', 'ui', 'subtools.ts')], outfile: toolsOut, bundle: true, format: 'esm', platform: 'node', logLevel: 'error' });
const { stripSdh, isForcedTrack, translateCues, parseTranslation, TranslateError } = await import(pathToFileURL(toolsOut).href);
const sdh = [
  '1', '00:00:01,000 --> 00:00:02,000', '[puerta cruje]', '',
  '2', '00:00:03,000 --> 00:00:04,000', 'JUAN: ¿Quién anda ahí?', '',
  '3', '00:00:05,000 --> 00:00:06,000', '- (SUSPIRA)', '- No sé, (en voz baja) mira.', '',
  '4', '00:00:07,000 --> 00:00:08,000', '<i>♪ música suave ♪</i>', '',
  '5', '00:00:09,000 --> 00:00:10,000', '♪', '',
  '6', '00:00:11,000 --> 00:00:12,000', '(risas)', '',
  '7', '00:00:13,000 --> 00:00:14,000', 'Son las 10:30, Dr. Pérez.', '',
].join('\r\n');
const clean = stripSdh(sdh);
await s.check('SD-1', 'sound descriptions go, and cues left empty go with them', () => assert(!/puerta|SUSPIRA|risas|00:00:09/.test(clean) && !/00:00:01,000/.test(clean), clean));
await s.check('SD-2', 'speaker name goes, the line stays', () => assert(/\n¿Quién anda ahí\?\n/.test(clean), clean));
await s.check('SD-3', 'lowercase words in brackets inside dialogue stay; the lone dash goes', () => assert(/\nNo sé, \(en voz baja\) mira\.\n/.test(clean), clean));
await s.check('SD-4', 'song lyrics and times stay', () => assert(/♪ música suave ♪/.test(clean) && /10:30, Dr\. Pérez/.test(clean), clean));
await s.check('SD-5', 'nothing to remove: the very same text; ASS untouched', () => assert(stripSdh('1\n00:00:01,000 --> 00:00:02,000\nHola\n') === '1\n00:00:01,000 --> 00:00:02,000\nHola\n' && stripSdh('[Script Info]\nDialogue: 0,0:00:01.00,0:00:02.00,,[x]').startsWith('[Script Info]')));
await s.check('SD-6', 'WebVTT header is kept', () => assert(stripSdh('WEBVTT\n\n00:01.000 --> 00:02.000\n[ruido]\n\n00:03.000 --> 00:04.000\nHola\n') === 'WEBVTT\n\n00:03.000 --> 00:04.000\nHola\n'));
await s.check('FO-1', 'forced: flag or name, not a word that only contains it', () => assert(isForcedTrack({ forced: true }) && isForcedTrack({ label: 'Español (Forzados)' }) && isForcedTrack({ label: 'English · Forced' }) && !isForcedTrack({ label: 'The Forcedale release' }) && !isForcedTrack({ label: 'Español' })));
await s.check('AI-1', 'answer must have exactly the lines asked for', () => assert(parseTranslation('```json\n["a","b"]\n```', 2).length === 2 && parseTranslation('["a"]', 2) === null && parseTranslation('nope', 1) === null));
const fakeCues = []; for (let i = 0; i < 230; i++) fakeCues.push({ start: i, end: i + 1, text: 'line ' + i });
const calls = [];
const answer = (status, body) => Promise.resolve({ ok: status === 200, status, json: () => Promise.resolve(body) });
let first = true;
const fake = (url, init) => {
  calls.push({ url, key: init.headers['x-goog-api-key'] });
  if (first) { first = false; return answer(404, { error: { status: 'NOT_FOUND' } }); }
  if (calls.length === 2) return answer(429, { error: { details: [{ retryDelay: '2s' }] } });
  const lines = JSON.parse(JSON.parse(init.body).contents[0].parts[0].text.split('\n\n').pop());
  return answer(200, { candidates: [{ content: { parts: [{ text: JSON.stringify(lines.map((l) => 'es ' + l)) }] } }] });
};
const waits = [];
const translated = await translateCues(fakeCues, { key: 'k', from: 'English', parallel: 1, fetch: fake, sleep: (ms) => { waits.push(ms); return Promise.resolve(); } });
await s.check('AI-2', '230 lines: 3 requests of up to 100, timings kept, text translated', () => assert(translated.length === 230 && translated[229].text === 'es line 229' && translated[5].start === 5));
await s.check('AI-3', 'a missing model name moves to the next one; a busy answer waits as told', () => assert(/gemini-flash-lite-latest/.test(calls[0].url) && /gemini-flash-latest/.test(calls[1].url) && waits[0] === 3000 && calls.every((c) => c.key === 'k')));
let bad = null;
try { await translateCues(fakeCues.slice(0, 3), { key: 'x', from: 'English', fetch: () => answer(400, { error: { message: 'API key not valid. Please pass a valid API key.' } }), sleep: () => Promise.resolve() }); } catch (e) { bad = e; }
await s.check('AI-4', 'a refused key is reported as such', () => assert(bad instanceof TranslateError && bad.kind === 'bad-key'));
let broke = null;
try { await translateCues(fakeCues.slice(0, 3), { key: 'x', from: 'English', fetch: () => answer(402, { error: { status: 'RESOURCE_EXHAUSTED', message: 'Your prepayment credits are depleted.' } }), sleep: () => Promise.resolve() }); } catch (e) { broke = e; }
await s.check('AI-5', 'a paid project with no credit left is reported as such (no retries)', () => assert(broke instanceof TranslateError && broke.kind === 'no-credit'));
// a model that drops a line whenever one odd line is in the batch, three batches at a time
const odd = []; for (let i = 0; i < 250; i++) odd.push({ start: i, end: i + 1, text: i === 137 ? 'ODD' : 'l' + i });
const oddFetch = (url, init) => {
  const lines = JSON.parse(JSON.parse(init.body).contents[0].parts[0].text.split('\n\n').pop());
  const outLines = lines.filter((l) => l !== 'ODD').map((l) => 'es ' + l);
  return new Promise((r) => setTimeout(() => r({ ok: true, status: 200, json: () => Promise.resolve({ candidates: [{ content: { parts: [{ text: JSON.stringify(outLines) }] } }] }) }), 5 + (lines.length % 7)));
};
const oddOut = await translateCues(odd, { key: 'k', from: 'English', fetch: oddFetch, sleep: () => Promise.resolve() });
await s.check('AI-6', 'parallel batches keep their order; a batch that keeps losing a line is split, and only a small piece stays untranslated', () => assert(oddOut.length === 250 && oddOut[0].text === 'es l0' && oddOut[249].text === 'es l249' && oddOut[137].text === 'ODD' && oddOut.kept > 0 && oddOut.kept <= 10 && oddOut[130].start === 130, 'kept ' + oddOut.kept));
s.finish();
fs.rmSync(tmp, { recursive: true, force: true });
