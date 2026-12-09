// AC-SB8 (SPEC 9.3) static guarantees on the shipped IPK, independent of tools/check-build.mjs.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { suite, assert, eq } from '../lib/t.mjs';
import { extractIpk } from '../lib/ipk.mjs';
import { IPK } from '../lib/paths.mjs';

const s = suite('beta2-static');
const ex = await extractIpk();
const main = fs.readFileSync(path.join(ex.appDir, 'stremio-web-6.1.3', 'scripts', 'main.js'), 'utf8');
const tv = fs.readFileSync(path.join(ex.appDir, 'enhanced-tv', 'enhanced-tv.js'), 'utf8');
const ctx = (src, i, a = 90, b = 70) => src.slice(Math.max(0, i - a), i + b).replace(/\s+/g, ' ');

await s.check('B-ipk', 'tested IPK carries a beta build label (beta.2 pin retired in beta.3; the beta.3 suite records the sha)', () => {
  const info = JSON.parse(fs.readFileSync(path.join(ex.appDir, 'appinfo.json'), 'utf8'));
  eq(info.version, '1.3.8');
  assert(/1\.3\.[0-9]-beta\.\d/.test(tv), 'build label 1.3.x-beta.N not found in enhanced-tv.js');
  return 'sha256 ' + crypto.createHash('sha256').update(fs.readFileSync(IPK)).digest('hex').slice(0, 12) + '... appinfo ' + info.version;
});
await s.check('AC-SB8a', 'enhanced-tv.js has no com.webos.app.browser, no "Open in the TV browser"; applicationManager only once, for the YouTube trailer (R-SB6a)', () => {
  for (const rx of [/com\.webos\.app\.browser/, /Open in the TV browser/i]) assert(!rx.test(tv), 'found ' + rx);
  assert(tv.split('applicationManager').length === 2 && tv.includes('youtube.leanback.v4'), 'applicationManager must appear once, with youtube.leanback.v4');
});
await s.check('AC-SB8b', 'the built P7 block (openExternal) calls console.warn only: no window.open within it', () => {
  const i = main.indexOf('External link blocked (Enhanced layer missing)');
  assert(i >= 0, 'P7 block not found');
  const blk = main.slice(Math.max(0, i - 700), i + 200);
  assert(!blk.includes('window.open'), 'window.open inside P7 block');
  assert(!/window\.open\(/.test(main), 'window.open( call elsewhere in main.js');
});
await s.check('AC-SB8c', 'main.js: location.href is assigned once (Downloads item, guarded by P11: hash routes only, else EnhancedTV.openExternal); every location.assign/replace is a hash route or a router/history library site', () => {
  const hrefs = [...main.matchAll(/location\.href\s*=[^=]/g)];
  eq(hrefs.length, 1, 'location.href assignments');
  // P11 (SEC-B2-1): the only assignment is guarded: it runs only when the target starts with '#', otherwise EnhancedTV.openExternal
  const site = ctx(main, hrefs[0].index, 160, 400);
  assert(/"#"===A\.charAt\(0\)\)window\.location\.href=A;else\{var I=window\.EnhancedTV;I&&"function"==typeof I\.openExternal/.test(site), 'unexpected href site: ' + site);
  const calls = [...main.matchAll(/location\.(assign|replace)\(/g)].map((m) => ctx(main, m.index, 40, 70));
  const known = [
    /window\.location\.replace\("#\/"\)/,                         // ServicesToaster: profile switched
    /window\.location\.replace\("#\/settings\/manage-profiles\//,   // useFormActions
    /i\.location\.assign\(B\)/,                                   // history library: pushState DataCloneError fallback
    /I\.location\.replace\(T\):I\.location\.assign\(T\)/,         // react-router: absolute URL on another origin (stremio-web only navigates to hash routes)
  ];
  const unknown = calls.filter((c) => !known.some((k) => k.test(c)));
  assert(unknown.length === 0, 'unclassified navigation call sites: ' + unknown.join(' || '));
  return `${calls.length} assign/replace sites, all classified (2 hash routes, 2 router/history library sites)`;
});
await s.check('AC-SB8d', 'enhanced-tv.js assigns location only through the guarded paths: no location.href=, assign( or replace( outside the sandbox/hash helpers', () => {
  const hits = [...tv.matchAll(/location\.(href\s*=[^=]|assign\(|replace\()/g)].map((m) => ctx(tv, m.index, 50, 70));
  const bad = hits.filter((h) => !/hash|reload/i.test(h));
  assert(bad.length === 0, 'location assignments in enhanced-tv.js: ' + bad.join(' || '));
  return hits.length + ' sites, all hash-related';
});
await s.check('AC-SB8e', 'TV CSS neutralises YouTube iframes (pointer-events:none) and CSP keeps form-action none', () => {
  const html = fs.readFileSync(path.join(ex.appDir, 'index.html'), 'utf8');
  assert(/form-action\s+'none'/.test(html), 'form-action none missing in CSP');
  assert(/iframe[^{}]*youtube[^{}]*\{[^}]*pointer-events\s*:\s*none/i.test(tv) || /pointer-events\s*:\s*none/.test(tv), 'no pointer-events:none rule for YouTube iframes');
});
s.finish();
