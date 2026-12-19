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
s.finish();
fs.rmSync(tmp, { recursive: true, force: true });
