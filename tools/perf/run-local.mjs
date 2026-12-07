// Local performance harness: Chromium 79 (puppeteer 2.0, tests/old-engines/pptr79) + CPU throttling, GUEST profile only.
//   node tools/perf/run-local.mjs [--throttle 4,6] [--runs 5] [--variants baseline,noPlugins,...] [--playback]
//        [--net block|real] [--mods synthetic|none] [--warmup 1] [--out tools/perf/results/local.json] [--ipk path]
// Needs the perf build first: node tools/perf/build.mjs. One browser at a time, a fresh browser process per run (cold
// launch) on a persistent guest profile that holds a local fixture addon and, optionally, synthetic mods.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { ROOT, PERF_IPK, FLAGS_KEY, VARIANTS, requirePptr79, sleep, evalJs, waitFor, press, perfRead, boardToDetails, memory, metricsOf, summarize, table, safeBack } from './lib.mjs';
import { extractIpk } from '../../tests/lib/ipk.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]] : acc), []));
const THROTTLES = String(args.throttle || '4,6').split(',').map(Number);
const RUNS = Number(args.runs || 5);
const WARMUP = Number(args.warmup ?? 1);
const NET = args.net || 'block';
const MODS = args.mods || 'synthetic';
const names = args.variants ? String(args.variants).split(',') : Object.keys(VARIANTS);
for (const n of names) if (!(n in VARIANTS)) { console.error('unknown variant ' + n + ' (known: ' + Object.keys(VARIANTS).join(', ') + ')'); process.exit(2); }
const outFile = path.resolve(ROOT, String(args.out || 'tools/perf/results/local-' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '') + '.json'));
const ipk = path.resolve(String(args.ipk || PERF_IPK));
if (!fs.existsSync(ipk)) { console.error('perf IPK missing: ' + ipk + ' (run: node tools/perf/build.mjs)'); process.exit(2); }

// ---- guest fixture addon (local, no account) -------------------------------------------------------------------
const WEBM = ['tests/artifacts79/media/test-480x270-24s.webm', 'tests/artifacts/media/test-480x270-24s.webm'].map((p) => path.join(ROOT, p)).find((p) => fs.existsSync(p));
const poster = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="#446"/></svg>');
const fixtureServer = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' };
  if (req.method === 'OPTIONS') { res.writeHead(204, h); return res.end(); }
  const send = (o) => { res.writeHead(200, h); res.end(JSON.stringify(o)); };
  if (u === '/manifest.json') return send(manifest());
  if (u === '/test.webm' && WEBM) {
    const size = fs.statSync(WEBM).size, m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    const a = m ? Number(m[1]) : 0, b = m && m[2] ? Number(m[2]) : size - 1;
    res.writeHead(m ? 206 : 200, { 'content-type': 'video/webm', 'accept-ranges': 'bytes', 'content-length': b - a + 1, 'access-control-allow-origin': '*', ...(m ? { 'content-range': `bytes ${a}-${b}/${size}` } : {}) });
    return fs.createReadStream(WEBM, { start: a, end: b }).pipe(res);
  }
  let m;
  if (/^\/catalog\//.test(u)) return send({ metas: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({ id: 'fx' + i, type: 'movie', name: 'Fixture Movie ' + i, poster })) });
  if ((m = /^\/meta\/movie\/([^/]+)\.json/.exec(u))) return send({ meta: { id: m[1], type: 'movie', name: 'Fixture ' + m[1], poster, description: 'Movie fixture', releaseInfo: '2020' } });
  if (/^\/stream\//.test(u)) return send({ streams: [{ name: 'Fixture', title: 'Playable WebM', url: base + '/test.webm' }, { name: 'Fixture 2', title: 'Second stream', url: base + '/test.webm' }, { name: 'Fixture 3', title: 'Third stream', url: base + '/test.webm' }] });
  res.writeHead(404, h); res.end('{}');
});
let base = '';
const manifest = () => ({ id: 'org.etv.perffixture', version: '1.0.0', name: 'ETV Perf Fixture', description: 'perf fixture (guest only)', resources: ['catalog', 'meta', 'stream'], types: ['movie'], idPrefixes: ['fx'], catalogs: [{ type: 'movie', id: 'fixmovies', name: 'Fixture Movies' }] });
await new Promise((r) => fixtureServer.listen(0, '127.0.0.1', r));
base = 'http://127.0.0.1:' + fixtureServer.address().port;

// ---- synthetic mods: modern syntax, realistic size (real community plugins are 5..150 KB) --------------------------
function synthPlugin(name, kb) {
  const head = `/**\n * @name ${name}\n * @description synthetic perf fixture\n * @author perf\n * @version 1.0.0\n*/\n`;
  let body = 'const cfg = { a: { b: [1, 2, 3] }, c: null };\nclass Box { #p = 1; static s = 2; get v() { return this.#p ?? 0; } }\n';
  let i = 0;
  while (head.length + body.length < kb * 1024) {
    body += `async function fn${i}(x) { const r = x?.a?.b?.[${i % 3}] ?? cfg.c ?? ${i}; try { return await Promise.resolve(\`v\${r}\`); } catch { return null; } }\n`
      + `const o${i} = { ...cfg, k${i}: (y = ${i}) => y ** 2 + (cfg?.a?.b?.length ?? 0) };\n`;
    i++;
  }
  return head + body + 'window.__synth_' + name.replace(/\W/g, '') + ' = new Box().v;\n';
}
const synthTheme = (kb) => {
  let css = '/**\n * @name Synthetic Theme\n * @description perf fixture\n * @author perf\n * @version 1.0.0\n*/\n';
  for (let i = 0; css.length < kb * 1024; i++) css += `[class*="synth-${i}"] > .x${i}:hover { color: rgba(${i % 255}, 10, 20, .5); background: linear-gradient(#000, #${(i * 7919 % 0xffffff).toString(16).padStart(6, '0')}); margin: ${i % 9}px; }\n`;
  return css;
};
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const modRec = (fileName, source, meta) => ({ fileName, type: fileName.endsWith('.theme.css') ? 'theme' : 'plugin', source, meta: { description: 'synthetic', author: 'perf', version: '1.0.0', ...meta }, installedFrom: null, registryVersion: null, sha256: sha(source), installedAt: Date.now(), updatedAt: Date.now() });

// ---- browser helpers --------------------------------------------------------------------------------------------
const puppeteer = requirePptr79('puppeteer');
async function launchBrowser(userDataDir) {
  return puppeteer.launch({ headless: true, defaultViewport: { width: 1920, height: 1080, deviceScaleFactor: 1 }, userDataDir, args: ['--no-sandbox', '--window-size=1920,1080', '--autoplay-policy=no-user-gesture-required'] });
}
async function cdpOf(page) {
  const s = await page.target().createCDPSession();
  return { send: (m, a) => s.send(m, a), on: (e, cb) => s.on(e, cb), close: () => s.detach() };
}

const ex = await extractIpk(ipk, path.join(ROOT, 'dist-perf', 'extracted'));
const APP_URL = pathToFileURL(path.join(ex.appDir, 'index.html')).href;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'etv-perf-profile-'));
console.log('[perf] app', APP_URL, '\n[perf] profile', profile, '\n[perf] variants', names.join(','), 'throttles', THROTTLES.join(','), 'runs', RUNS, '+warmup', WARMUP, 'net', NET, 'mods', MODS);

async function setupProfile() {
  const browser = await launchBrowser(profile);
  try {
    const page = await browser.newPage();
    await page.goto(APP_URL, { waitUntil: 'load', timeout: 90000 });
    const cdp = await cdpOf(page);
    if (!await waitFor(cdp, '!!window.core && document.querySelectorAll("#app > *").length > 0', 90000)) throw new Error('setup: app did not start');
    await sleep(2500);
    await evalJs(cdp, `window.core.dispatch({ action: 'Ctx', args: { action: 'InstallAddon', args: { transportUrl: ${JSON.stringify(base + '/manifest.json')}, manifest: ${JSON.stringify(manifest())}, flags: { official: false, protected: false } } } }).then(function(){return 1;})`);
    if (!await waitFor(cdp, `window.core.getState('ctx').then(function(c){return (c.profile.addons||[]).some(function(a){return a.transportUrl===${JSON.stringify(base + '/manifest.json')}})})`, 20000)) throw new Error('setup: fixture addon not installed');
    if (MODS === 'synthetic') {
      const recs = [modRec('synthA.plugin.js', synthPlugin('SynthA', 40), { name: 'SynthA' }), modRec('synthB.plugin.js', synthPlugin('SynthB', 120), { name: 'SynthB' }), modRec('synththeme.theme.css', synthTheme(30), { name: 'Synthetic Theme' })];
      await evalJs(cdp, `new Promise(function(res,rej){var r=indexedDB.open('enhancedtv');r.onsuccess=function(){var db=r.result;var tx=db.transaction('mods','readwrite');${JSON.stringify(recs)}.forEach(function(x){tx.objectStore('mods').put(x)});tx.oncomplete=function(){db.close();res(true)};tx.onerror=function(){rej(tx.error)}};r.onerror=function(){rej(r.error)}})`);
      await evalJs(cdp, `localStorage.setItem('enabledPlugins', JSON.stringify(['synthA.plugin.js','synthB.plugin.js'])); localStorage.setItem('currentTheme','synththeme.theme.css'); 1`);
    }
    await sleep(1500);
    await cdp.close();
  } finally { await browser.close(); }
}

async function oneRun(variant, throttle) {
  const flags = VARIANTS[variant];
  const t0 = Date.now();
  const browser = await launchBrowser(profile);
  try {
    const page = await browser.newPage();
    const cdp = await cdpOf(page);
    await cdp.send('Network.enable');
    if (NET === 'block') await cdp.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] });
    await cdp.send('Performance.enable');
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
    await page.evaluateOnNewDocument(flags ? `try{localStorage.setItem(${JSON.stringify(FLAGS_KEY)},${JSON.stringify(JSON.stringify(flags))})}catch(e){}` : `try{localStorage.removeItem(${JSON.stringify(FLAGS_KEY)})}catch(e){}`);
    await page.goto(APP_URL, { waitUntil: 'load', timeout: 180000 });
    const run = { variant, throttle, ok: false, notes: [] };
    const got = await waitFor(cdp, `(window.EnhancedTV&&window.EnhancedTV.perf&&window.EnhancedTV.perf().some(function(e){return e.name==='board-interactive'}))`, 180000, 150);
    if (!got) { run.notes.push('board-interactive not reached'); run.perf = await perfRead(cdp).catch(() => null); run.metrics = metricsOf(run.perf || []); return run; }
    await sleep(2000);
    const nav = await boardToDetails(cdp, { focusPoster: `(function(){var a=document.querySelector('a[href*="/detail/movie/fx1"]');if(a){a.focus();return 1}return 0})()`, detailsTimeout: 60000, streamsTimeout: 90000 });
    if (!nav.ok || !nav.streams) run.notes.push('nav: ' + nav.reason);
    if (args.playback && nav.ok && nav.streams && WEBM) {
      // local fixture stream only (guest, no real account); press the first stream card
      await evalJs(cdp, `(function(){var s=Array.from(document.querySelectorAll('[class*="stream-"][tabindex]'))[0];if(s){s.focus();return 1}return 0})()`);
      await press(cdp, 'Enter');
      if (!await waitFor(cdp, `window.EnhancedTV.perf().some(function(e){return e.name==='player:playing'})`, 90000)) run.notes.push('playback: no playing event');
      await safeBack(cdp);
    }
    // let the delayed startup work (6 s / 12 s update checks) happen before reading
    const upt = await evalJs(cdp, 'Math.round(performance.now())');
    if (upt < 16000) await sleep(16000 - upt);
    run.perf = await perfRead(cdp);
    run.memory = await memory(cdp);
    run.metrics = metricsOf(run.perf);
    run.ok = true;
    return run;
  } finally {
    await browser.close().catch(() => {});
    console.log(`[perf]   ${variant} @${throttle}x done in ${Math.round((Date.now() - t0) / 1000)}s`);
  }
}

await setupProfile();
const results = { meta: { when: new Date().toISOString(), engine: 'Chromium 79 (puppeteer 2.0.0)', throttles: THROTTLES, runs: RUNS, net: NET, mods: MODS, platform: process.platform + ' ' + os.cpus()[0].model.trim() + ' x' + os.cpus().length }, runs: [], summary: {} };
try {
  for (const throttle of THROTTLES) {
    for (const variant of names) {
      for (let i = -WARMUP; i < RUNS; i++) {
        let r;
        try { r = await oneRun(variant, throttle); } catch (e) { r = { variant, throttle, ok: false, notes: ['exception: ' + e.message], metrics: {} }; }
        r.run = i; r.warmup = i < 0;
        if (!r.warmup) results.runs.push(r);
        console.log(`[perf] ${variant} @${throttle}x run ${i < 0 ? 'warmup' : i + 1}: interactive=${r.metrics?.boardInteractive} streams=${r.metrics?.detailsStreams} ${r.notes.join('; ')}`);
        fs.mkdirSync(path.dirname(outFile), { recursive: true });
        fs.writeFileSync(outFile, JSON.stringify(results));
      }
    }
  }
} finally {
  fixtureServer.close();
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
}
for (const throttle of THROTTLES) {
  const s = {};
  for (const v of names) s[v] = summarize(results.runs.filter((r) => r.variant === v && r.throttle === throttle && r.ok));
  results.summary[throttle + 'x'] = s;
  console.log(`\n### CPU throttle ${throttle}x  (median / p90 ms, N=${RUNS})\n` + table(s));
}
fs.writeFileSync(outFile, JSON.stringify(results));
console.log('\n[perf] raw results:', outFile);
process.exit(0);
