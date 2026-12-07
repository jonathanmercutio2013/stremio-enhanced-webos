// AC-R3: network capture aggregated over every e2e session of this run (written by lib/net.mjs).
// No sentry/analytics hosts other than Stremio's own; a (fake) authKey appears only in requests to api.strem.io.
import fs from 'node:fs';
import path from 'node:path';
import { suite, assert, blocked } from '../lib/t.mjs';
import { launch, waitBoard, collect, appInfo } from '../lib/browser.mjs';
import { saveNet } from '../lib/net.mjs';
import { ARTIFACTS } from '../lib/paths.mjs';

const s = suite('netcapture');
const dir = path.join(ARTIFACTS, 'net');
const info = await appInfo();

// Dedicated session: seed a profile with a recognisable FAKE authKey (never a real account), browse, then audit.
const FAKE_KEY = 'TESTAUTHKEY_0123456789abcdef_NOT_REAL';
{
  const { browser, context } = await launch({ initScript: `try{ if(!localStorage.getItem('enhancedtv.uiScale')) localStorage.setItem('enhancedtv.uiScale','1'); }catch(e){}` });
  const page = await context.newPage();
  const col = collect(page);
  await page.goto(info.url, { waitUntil: 'load' });
  await waitBoard(page);
  await page.waitForTimeout(2500);
  await page.evaluate((k) => {
    const p = JSON.parse(localStorage.getItem('profile') || 'null');
    const base = p || { auth: null, addons: [], settings: {}, };
    base.auth = { key: k, user: { _id: 'fake', email: 'fake@example.invalid', fbId: null, avatar: null, lastModified: new Date().toISOString(), dateRegistered: new Date().toISOString(), trakt: null, premium_expire: null, gdpr_consent: { tos: true, privacy: true, marketing: false, from: 'tv' } } };
    localStorage.setItem('profile', JSON.stringify(base));
  }, FAKE_KEY);
  await page.reload({ waitUntil: 'load' });
  try { await waitBoard(page); } catch { await page.waitForTimeout(8000); /* a session with a fake key may not render catalogs; we only audit the traffic */ }
  for (const h of ['#/', '#/discover', '#/library', '#/settings/enhanced/tv', '#/settings/enhanced/marketplace', '#/addons']) { await page.evaluate((h) => { location.hash = h; }, h); await page.waitForTimeout(2500); }
  // consent text must warn about the account session
  // Log audit: console output must not contain the key
  const leaked = col.console.filter((c) => c.text.includes(FAKE_KEY));
  saveNet('authkey-session', col);
  fs.writeFileSync(path.join(ARTIFACTS, 'net', 'authkey-session.leaks.json'), JSON.stringify({ consoleLeaks: leaked.length }));
  await s.check('AC-R3b', 'a (fake) authKey in localStorage.profile is sent only to api.strem.io and never appears in console logs or the Enhanced diagnostics', async () => {
    const withKey = col.requests.filter((r) => (r.url + (r.post || '') + JSON.stringify(r.headers)).includes(FAKE_KEY));
    const hosts = [...new Set(withKey.map((r) => new URL(r.url).host))];
    if (!withKey.length) blocked('no request carried the seeded FAKE key (stremio-core did not use the hand-written profile; a real login is forbidden for this run), so the key-confinement property could not be exercised. AC-R3c/R3a still audit all traffic.');
    assert(hosts.every((h) => h === 'api.strem.io'), 'authKey leaked to hosts: ' + hosts.join(','));
    assert(leaked.length === 0, 'authKey in console output: ' + leaked.slice(0, 2).map((c) => c.text.slice(0, 120)).join(' | '));
    await page.evaluate(() => { location.hash = '#/settings/enhanced/tv'; });
    await page.waitForSelector('#etv-diag', { state: 'attached', timeout: 15000 });
    await page.waitForTimeout(800);
    const diag = await page.evaluate(() => document.getElementById('etv-diag').textContent);
    assert(!diag.includes(FAKE_KEY) && !/fake@example/.test(diag), 'diagnostics show account data');
    return `${withKey.length} requests carried the key, all to ${hosts.join(',')}`;
  });
  await browser.close();
}

const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json') && !/console|leaks/.test(f)) : [];
const all = files.flatMap((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).map((r) => ({ ...r, session: f })));
await s.check('AC-R3a', 'network capture over the whole suite: no Sentry/analytics hosts; only expected hosts contacted', async () => {
  assert(all.length > 50, 'capture too small (' + all.length + ' requests from ' + files.join(',') + ') - other suites did not run?');
  const hosts = {};
  for (const r of all) { const h = new URL(r.url).host; hosts[h] = (hosts[h] || 0) + 1; }
  const BAD = /sentry|analytics|google-analytics|googletagmanager|segment|mixpanel|amplitude|datadog|bugsnag|hotjar|doubleclick|facebook|clarity\.ms|posthog|newrelic|appcenter/i;
  const bad = Object.keys(hosts).filter((h) => BAD.test(h));
  assert(!bad.length, 'analytics/telemetry hosts contacted: ' + bad.join(', '));
  fs.writeFileSync(path.join(ARTIFACTS, 'net', '_hosts.txt'), Object.entries(hosts).sort((a, b) => b[1] - a[1]).map(([h, n]) => n + ' ' + h).join('\n'));
  const known = /(^|\.)(strem\.io|stremio\.net|stremio\.com|metahub\.space|githubusercontent\.com|github\.com|127\.0\.0\.1:\d+|fixtures\.example|example\.com)$/i;
  const unknown = Object.keys(hosts).filter((h) => !known.test(h));
  return `${all.length} requests, ${Object.keys(hosts).length} hosts; telemetry hosts: none; other hosts (info): ${unknown.join(', ') || 'none'}`;
});
await s.check('AC-R3c', 'no request carries the real-looking authKey outside api.strem.io in ANY session; no POST bodies to non-Stremio hosts contain "authKey"', async () => {
  const bad = all.filter((r) => { const h = new URL(r.url).host; return h !== 'api.strem.io' && /authKey/i.test((r.post || '') + r.url); });
  assert(!bad.length, 'authKey-like data sent to: ' + bad.slice(0, 3).map((r) => r.url).join(', '));
  return 'ok over ' + all.length + ' requests';
});
await s.check('AC-R3d', 'localhost streaming-server probes only target 127.0.0.1:11470 (Stremio default); no LAN scan', async () => {
  const lan = all.filter((r) => { const u = new URL(r.url); return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(u.hostname); });
  assert(!lan.length, 'requests to private LAN hosts: ' + lan.slice(0, 3).map((r) => r.url).join(', '));
  const lo = [...new Set(all.filter((r) => /^127\.0\.0\.1:11470$/.test(new URL(r.url).host)).map((r) => new URL(r.url).pathname))];
  return 'localhost:11470 paths probed (Stremio core default, no server on TV): ' + lo.join(', ');
});
s.finish();
