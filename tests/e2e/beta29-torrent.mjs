// beta.29 (P19), both engines: a torrent saved as the last used source, and no streaming server (the TV has none unless
// the user sets a LAN server). Resume must not play the torrent ("streaming server not available"): it plays the best
// direct source at the saved time. The "TV recommended" list leaves torrents out, and playing a torrent explains why it
// cannot play. The "last used" tag stays on the torrent (it is true). Links that need the server's headers
// (proxyHeaders) are left out the same way; notWebReady links stay (the TV's player plays them without a server).
import { suite, assert, eq } from '../lib/t.mjs';
import { ENGINE } from '../lib/paths.mjs';
import { waitBoard } from '../lib/browser.mjs';
import { guestSession } from '../lib/beta2.mjs';

const s = suite('beta29-torrent');
const S = await guestSession({ webos: false });
const { page } = S;
const sleep = (ms) => page.waitForTimeout(ms);
const ID = 'fxtor';
const ROWS = '[class*="streams-"] a[class*="stream-"]';

const serverState = async () => {
  for (let i = 0; i < 100; i++) {
    const st = await page.evaluate(async () => { try { const ss = await window.services.core.transport.getState('streaming_server'); return ss.settings ? ss.settings.type : 'none'; } catch (e) { return 'none'; } });
    if (st !== 'Loading') return st;
    await sleep(200);
  }
  return 'Loading';
};
const openDetail = async () => {
  await page.evaluate(() => { location.hash = '#/board'; });
  await sleep(800);
  await page.evaluate((id) => { location.hash = '#/detail/movie/' + id + '/' + id; }, ID);
  try { await page.waitForFunction((sel) => document.querySelectorAll(sel).length >= 1, ROWS, { timeout: 30000 }); }
  catch (e) { throw new Error('streams not drawn: ' + await page.evaluate(() => location.hash + ' | ' + document.body.innerText.replace(/\s+/g, ' ').slice(0, 200))); }
  await sleep(1500);
};
const view = () => page.evaluate((sel) => {
  const p = document.querySelector('[class*="actions-"] [class*="primary-"]');
  const rows = Array.from(document.querySelectorAll(sel)).map((a) => ({ name: /Torrent/.test(a.textContent) ? 'torrent' : /Direct/.test(a.textContent) ? 'direct' : /Proxy/.test(a.textContent) ? 'proxy' : /NWR/.test(a.textContent) ? 'nwr' : '?', href: a.getAttribute('href') || '', tag: a.hasAttribute('data-last-used') }));
  return { button: !!p, href: p ? p.getAttribute('href') || '' : null, text: p ? p.textContent.replace(/\s+/g, ' ').trim().slice(0, 60) : null, rows };
}, ROWS);
const reload = async () => {
  await page.reload({ waitUntil: 'load' });
  try { await waitBoard(page); } catch (e) { throw new Error('board after reload: ' + await page.evaluate(() => location.hash + ' | ' + document.body.innerText.replace(/\s+/g, ' ').slice(0, 200))); }
  await page.waitForFunction(() => window.__etvEarly && typeof window.__etvEarly.coreReadyMs === 'number', null, { timeout: 70000 });
  await sleep(1500);
};
const playRow = async (kind) => {
  await page.evaluate(({ sel, kind }) => { const a = Array.from(document.querySelectorAll(sel)).find((x) => (kind === 'torrent' ? /Torrent/ : /Direct/).test(x.textContent)); a.focus(); }, { sel: ROWS, kind });
  await page.keyboard.press('Enter');
};

await s.check('T1', `(${ENGINE}) no streaming server; the saved last used source is a torrent: it keeps the tag, and Resume (with the time left) plays the direct source, not the torrent nor the higher-ranked link that needs the server's headers`, async () => {
  await openDetail();
  // progress first: play the direct source a few seconds
  await playRow('direct');
  await page.waitForFunction(() => { const v = document.querySelector('video'); return location.hash.startsWith('#/player') && v && v.currentTime > 3; }, null, { timeout: 40000, polling: 200 });
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => location.hash.startsWith('#/detail'), null, { timeout: 20000 });
  await sleep(2500);
  // the stream saved on this device becomes the torrent (as when it was played with a LAN server, or tried)
  const edited = await page.evaluate((id) => {
    const b = JSON.parse(localStorage.getItem('streams'));
    const p = b && b.items.find((x) => x[0].metaId === id);
    if (!p) return false;
    const st = p[1].stream;
    delete st.url;
    st.name = 'Fixture Torrent 4K'; delete st.title; st.description = '2160p WEB-DL DDP5.1 Atmos';
    st.infoHash = '89abcdef0123456789abcdef0123456789abcdef'; st.fileIdx = 0;
    localStorage.setItem('streams', JSON.stringify(b));
    return true;
  }, ID);
  assert(edited, 'no saved stream for ' + ID);
  await reload();
  const server = await serverState();
  assert(server !== 'Ready', 'a streaming server answers in this test: ' + server);
  await openDetail();
  const v = await view();
  const tor = v.rows.find((r) => r.name === 'torrent');
  const dir = v.rows.find((r) => r.name === 'direct');
  assert(tor && dir, 'rows: ' + JSON.stringify(v.rows.map((r) => r.name)));
  eq(tor.tag, true, 'last used tag on the torrent');
  assert(v.button, 'no Resume button: ' + JSON.stringify(v.text));
  assert(/\d/.test(v.text), 'no time left on Resume: ' + v.text);
  assert(v.href.startsWith('#/player'), 'Resume href ' + v.href.slice(0, 12));
  assert(v.href !== tor.href, 'Resume plays the torrent');
  const prx = v.rows.find((r) => r.name === 'proxy');
  assert(prx && v.href !== prx.href, 'Resume plays the link that needs the server\'s headers');
  eq(v.href, dir.href, 'Resume plays the direct source');
  return 'server ' + server + '; Resume «' + v.text + '» → direct source; tag on torrent';
});

await s.check('T2', `(${ENGINE}) Resume starts the direct source at the saved time`, async () => {
  // the player needs streamingServer.settings out of 'Loading' (startup reconnect after the reload; see beta21-fill)
  await serverState();
  await sleep(300);
  await page.evaluate(() => document.querySelector('[class*="actions-"] [class*="primary-"]').focus());
  await page.keyboard.press('Enter');
  try { await page.waitForFunction(() => { const v = document.querySelector('video'); return location.hash.startsWith('#/player') && v && v.currentTime > 0; }, null, { timeout: 40000, polling: 200 }); }
  catch (e) { throw new Error('player: ' + await page.evaluate(async () => { const pl = await window.services.core.transport.getState('player'); const ss = await window.services.core.transport.getState('streaming_server'); return location.hash.slice(0, 12) + ' video=' + !!document.querySelector('video') + ' sel=' + !!pl.selected + ' stream=' + (pl.stream ? pl.stream.type : null) + ' srv=' + (ss.settings ? ss.settings.type : null) + ' | ' + document.body.innerText.replace(/\s+/g, ' ').slice(0, 160); })); }
  const t0 = await page.evaluate(() => document.querySelector('video').currentTime);
  assert(t0 >= 2, 'did not resume at the saved time: ' + t0);
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => location.hash.startsWith('#/detail'), null, { timeout: 20000 });
  await sleep(1500);
  return 'player started at ' + t0.toFixed(1) + ' s';
});

await s.check('T3', `(${ENGINE}) playing the torrent without a server says what to do (pick a direct or debrid source, or set a LAN server)`, async () => {
  await openDetail();
  await playRow('torrent');
  let text = '';
  for (let i = 0; i < 100; i++) {
    text = await page.evaluate(() => { const e = document.querySelector('[class*="error-layer"]'); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; });
    if (text) break;
    await sleep(200);
  }
  assert(/This source is a torrent and needs a streaming server/.test(text) || /Esta fuente es un torrent/.test(text), 'error text: ' + text.slice(0, 200));
  assert(/direct or debrid|directa o de debrid/.test(text), 'no advice: ' + text.slice(0, 200));
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => location.hash.startsWith('#/detail'), null, { timeout: 20000 });
  await sleep(1000);
  return text.slice(0, 160);
});

await s.check('T4', `(${ENGINE}) the "TV recommended" list leaves out the torrent and the link that needs the server's headers when there is no server (the scorer itself ranks both); a notWebReady link stays`, async () => {
  const score = await page.evaluate(() => window.EnhancedTV.tvRecommend({ name: 'Fixture Torrent 4K', title: '2160p WEB-DL DDP5.1 Atmos', infoHash: '89abcdef0123456789abcdef0123456789abcdef' }));
  assert(score > 0, 'the scorer gives the torrent ' + score + ' (test needs a ranked torrent)');
  const pscore = await page.evaluate(() => window.EnhancedTV.tvRecommend({ name: 'Fixture Proxy', title: '2160p WEB-DL DDP5.1 Atmos HDR', url: 'http://127.0.0.1/x.webm' }));
  assert(pscore > 0, 'the scorer gives the proxied link ' + pscore);
  const prev = await page.evaluate(() => { const v = localStorage.getItem('enhancedtv.streamsPick'); localStorage.setItem('enhancedtv.streamsPick', 'ETV_TV'); return v; });
  await reload();
  await openDetail();
  const r = await page.evaluate((sel) => ({ menu: (document.querySelector('.streams-SXFDX [class*="multiselect-menu"] [role="button"]') || {}).textContent || '', label: window.EnhancedTV.tvRecommendLabel(), rows: Array.from(document.querySelectorAll(sel)).map((a) => (/Torrent/.test(a.textContent) ? 'torrent' : /Direct/.test(a.textContent) ? 'direct' : /Proxy/.test(a.textContent) ? 'proxy' : /NWR/.test(a.textContent) ? 'nwr' : '?')) }), ROWS);
  await page.evaluate((v) => { if (v === null) localStorage.removeItem('enhancedtv.streamsPick'); else localStorage.setItem('enhancedtv.streamsPick', v); }, prev);
  assert(r.menu.trim().startsWith(r.label), 'TV recommended not selected: ' + r.menu);
  // the notWebReady link stays: without a server it goes straight to the TV's player, which plays it
  eq(r.rows.join(','), 'direct,nwr', 'TV recommended rows');
  return 'torrent score ' + score + ', proxied link score ' + pscore + '; rows ' + r.rows.join(',');
});

s.finish();
await S.close();
