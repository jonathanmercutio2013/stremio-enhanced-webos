// Gate on real older engines: Playwright 1.13 Chromium 93 (no externref -> must BLOCK) and Playwright 1.16
// Chromium 97 (externref supported -> gate must PASS and let the app start). Uses separate playwright-core installs
// under tests/old-engines/.  AC-R2 (real-engine version).
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { suite, assert, blocked } from '../lib/t.mjs';
import { TESTS, ARTIFACTS } from '../lib/paths.mjs';
import { appInfo } from '../lib/browser.mjs';

const s = suite('gate-old');
const info = await appInfo();
const DEFS = [{ dir: 'pw113', expect: 'pass', label: 'Chromium 93 (Playwright 1.13)' }, { dir: 'pw116', expect: 'pass', label: 'Chromium 97 (Playwright 1.16)' }];

async function probe(dir) {
  const req = createRequire(path.join(TESTS, 'old-engines', dir, 'package.json'));
  let pw;
  try { pw = req('playwright-core'); } catch (e) { return { missing: 'playwright-core not installed in old-engines/' + dir + ' (run npm install there)' }; }
  let browser;
  try { browser = await pw.chromium.launch({ headless: true }); } catch (e) { return { missing: 'browser launch failed: ' + String(e.message).split('\n')[0] }; }
  try {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    const page = await context.newPage();
    const errors = [], csp = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (/Content Security Policy/.test(m.text())) csp.push(m.text().slice(0, 160)); });
    try { await page.goto(info.url, { waitUntil: 'domcontentloaded', timeout: 30000 }); } catch (e) { /* gate may stop loading */ }
    await page.waitForTimeout(7000);
    const r = await page.evaluate(() => ({
      ua: navigator.userAgent.match(/Chrome\/[\d.]+/)[0], externref: (() => { try { return WebAssembly.validate(new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, 1, 5, 1, 0x60, 1, 0x6f, 0])); } catch (e) { return 'ERR'; } })(),
      unsupportedMsg: document.getElementById('etv-gate-unsupported') && document.getElementById('etv-gate-unsupported').textContent,
      flag: window.__ETV_UNSUPPORTED__ === true, api: typeof window.StremioEnhancedAPI, core: typeof window.core, etvClass: /etv-/.test(document.documentElement.className),
      appChildren: document.getElementById('app') ? document.getElementById('app').children.length : -1, splash: !!document.getElementById('etv-gate'),
      catalog: document.querySelectorAll('[class*="meta-item-link"]').length,
    }));
    try { const cdp = await context.newCDPSession(page); const { data } = await Promise.race([cdp.send('Page.captureScreenshot'), new Promise((_, rej) => setTimeout(() => rej(new Error('t')), 8000))]); fs.mkdirSync(path.join(ARTIFACTS, 'shots'), { recursive: true }); fs.writeFileSync(path.join(ARTIFACTS, 'shots', `gate-${dir}.png`), Buffer.from(data, 'base64')); } catch { /* best effort */ }
    return { r, errors, csp };
  } finally { await browser.close(); }
}

for (const d of DEFS) {
  await s.check('AC-R2-' + d.dir, `real engine ${d.label}: gate ${d.expect === 'block' ? 'BLOCKS with the "too old" screen' : 'PASSES and the app starts'}`, async () => {
    const out = await probe(d.dir);
    if (out.missing) blocked(out.missing);
    const { r, errors } = out;
    if (d.expect === 'block') {
            assert(/too old/.test(r.unsupportedMsg || '') && /webOS TV 6/.test(r.unsupportedMsg), 'no/incorrect unsupported screen: ' + JSON.stringify(r));
      assert(r.flag && r.api === 'undefined' && r.core === 'undefined' && r.appChildren <= 0, 'enhanced-tv/stremio ran on a blocked engine: ' + JSON.stringify(r));
      assert(errors.length === 0, 'page errors on the gate screen: ' + errors.join('\n'));
    } else {
            assert(!r.unsupportedMsg && !r.flag, 'gate wrongly blocked a capable engine: ' + JSON.stringify(r));
      assert(r.api === 'object', 'enhanced-tv did not start: ' + JSON.stringify(r));
    }
    return JSON.stringify(r) + (errors.length ? ' pageerrors: ' + errors.slice(0, 2).join(' | ').slice(0, 300) : '');
  });
}

// Real Chromium 78 (puppeteer 1.20.0, r686378): below the floor, the gate must block and nothing may run.
await s.check('AC-R2-pptr78', 'real engine Chromium 78 (puppeteer 1.20): gate BLOCKS with the "too old" screen ("webOS TV 6" / "Chromium 79"), no app code runs', async () => {
  let pptr;
  try { pptr = createRequire(path.join(TESTS, 'old-engines', 'pptr78', 'package.json'))('puppeteer'); } catch { blocked('puppeteer 1.20 not installed in old-engines/pptr78 (npm install there)'); }
  const b = await pptr.launch({ headless: true, args: ['--no-sandbox'], defaultViewport: { width: 1920, height: 1080 } });
  try {
    const pg = await b.newPage();
    const errors = []; pg.on('pageerror', (e) => errors.push(String(e)));
    try { await pg.goto(info.url, { waitUntil: 'domcontentloaded', timeout: 30000 }); } catch { /* gate stops loading */ }
    await new Promise((r) => setTimeout(r, 6000));
    const r = await pg.evaluate(() => ({ ua: navigator.userAgent.match(/Chrome\/[\d.]+/)[0], msg: document.getElementById('etv-gate-unsupported') && document.getElementById('etv-gate-unsupported').textContent, flag: window.__ETV_UNSUPPORTED__ === true, api: typeof window.StremioEnhancedAPI, core: typeof window.core, app: document.getElementById('app') ? document.getElementById('app').children.length : -1 }));
    try { fs.mkdirSync(path.join(ARTIFACTS, 'shots'), { recursive: true }); await Promise.race([pg.screenshot({ path: path.join(ARTIFACTS, 'shots', 'gate-chromium78.png') }), new Promise((_, rj) => setTimeout(() => rj(new Error('screenshot timeout')), 15000))]); } catch { /* best effort */ }
    assert(/too old/.test(r.msg || '') && /webOS TV 6/.test(r.msg) && /Chromium 79/.test(r.msg) && /Chromium 78/.test(r.msg), 'no/incorrect unsupported screen: ' + JSON.stringify(r));
    assert(r.flag && r.api === 'undefined' && r.core === 'undefined' && r.app <= 0, 'app code ran on a blocked engine: ' + JSON.stringify(r));
    assert(errors.length === 0, 'page errors on the gate screen: ' + errors.join(' | '));
    return JSON.stringify(r);
  } finally { await Promise.race([b.close(), new Promise((r) => setTimeout(r, 10000))]); try { b.process().kill('SIGKILL'); } catch { /* already gone */ } }
});
await s.check('AC-R2-97board', 'on Chromium 97 the app boots to the Board (floor is Chromium 79)', async () => {
  const out = await probe('pw116');
  if (out.missing) blocked(out.missing);
  assert(out.r.catalog > 0 || out.r.appChildren > 0, 'app did not render on Chromium 97: ' + JSON.stringify(out.r) + ' errors=' + out.errors.slice(0, 2).join('|').slice(0, 300));
  return JSON.stringify(out.r);
});
s.finish();
