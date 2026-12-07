// Final pass: BETA2-11 (OK on nested card buttons) and the security changes (area / SVG anchors, notice text hardening).
import { suite, assert } from '../lib/t.mjs';
import { guestSession, waitNotice, closeNotice, dpadTo, back, hash } from '../lib/beta2.mjs';

const s = suite('beta2-security');
const S = await guestSession({ webos: true });
const { page, mon } = S;
const go = async (h, sel) => { await page.evaluate((h) => { location.hash = h; }, h); if (sel) await page.waitForSelector(sel, { timeout: 20000 }); await page.waitForTimeout(1500); };
const chk = (id, title, fn) => (process.env.ONLY && !new RegExp(process.env.ONLY).test(id) ? Promise.resolve() : s.check(id, title, async () => { await page.reload(); await page.waitForTimeout(4500); return fn(); }));
const markNth = (sel, n) => page.evaluate(({ sel, n }) => { document.querySelectorAll('[data-t-target]').forEach((e) => e.removeAttribute('data-t-target')); const e = Array.from(document.querySelectorAll(sel)).filter((x) => x.getBoundingClientRect().width > 1)[n]; if (e) e.setAttribute('data-t-target', '1'); return !!e; }, { sel, n });
const modalState = () => page.evaluate(() => ({ share: !!document.querySelector('a[href*="facebook.com/sharer"]'), details: !!document.querySelector('[class*="addon-details-modal"]') }));
const noticeText = () => page.evaluate(() => { const d = document.querySelector('[data-etv-overlay="external-notice"]'); if (!d) return null; const g = (id) => { const e = d.querySelector('#' + id); return e ? e.textContent : null; }; return { all: d.textContent.replace(/\s+/g, ' '), host: g('etv-notice-host'), url: g('etv-notice-url'), userinfo: g('etv-notice-userinfo'), qr: !!d.querySelector('svg'), noqr: g('etv-notice-noqr') }; });
const openNotice = async (u) => { await page.evaluate((u) => window.EnhancedTV.openExternal(u), u); const n = await waitNotice(page, 4000); assert(n, 'no notice for ' + u.slice(0, 40)); return noticeText(); };

await chk('BETA2-11-share', 'OK on "Share addon" opens the share dialog only (no addon details modal); Back closes it', async () => {
  await go('#/addons', '[class*="share-button-container"]');
  assert(await markNth('[class*="share-button-container"]', 0), 'no Share button');
  assert(await dpadTo(page, '[data-t-target]', { max: 60 }), 'Share not reachable');
  await page.keyboard.press('Enter'); await page.waitForTimeout(1200);
  const st = await modalState();
  assert(st.share && !st.details, 'share dialog ' + st.share + ', details modal ' + st.details);
  await back(page); await page.waitForTimeout(600);
  assert(!(await modalState()).share, 'Back did not close the share dialog');
  assert((await hash(page)).startsWith('#/addons'), 'route changed');
  await mon.assertOk('share');
  return 'share dialog only; Back closed it';
});
await chk('BETA2-11-uninstall', 'OK on "Uninstall" does not also open the addon details modal', async () => {
  await go('#/addons', '[class*="uninstall-button-container"]');
  const n = await page.evaluate(() => Array.from(document.querySelectorAll('[class*="uninstall-button-container"]')).filter((x) => x.getBoundingClientRect().width > 1).length);
  assert(n > 0, 'no Uninstall button');
  assert(await markNth('[class*="uninstall-button-container"]', n - 1), 'no Uninstall button (last)');
  assert(await dpadTo(page, '[data-t-target]', { max: 80 }), 'Uninstall not reachable');
  const before = await page.evaluate(() => document.querySelectorAll('[class*="addon-container"]').length);
  await page.keyboard.press('Enter'); await page.waitForTimeout(1500);
  const st = await modalState();
  assert(!st.details, 'addon details modal opened together with Uninstall');
  const after = await page.evaluate(() => document.querySelectorAll('[class*="addon-container"]').length);
  await mon.assertOk('uninstall');
  return `details modal not opened; cards ${before} -> ${after}`;
});
await chk('SEC-area-svg', 'injected <area href>, SVG <a href> and <a xlink:href>: .click(), pointer click and Enter show the notice (or are blocked) and never navigate', async () => {
  await go('#/settings', 'a[class*="account-row"]');
  await page.evaluate(() => {
    const box = document.createElement('div'); box.id = 'sec-box'; box.style.cssText = 'position:fixed;left:20px;top:20px;z-index:99999;background:#fff;padding:8px';
    box.innerHTML = '<img id="sec-img" usemap="#sec-map" width="120" height="60" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" style="background:#ccc"><map name="sec-map"><area id="sec-area" shape="rect" coords="0,0,120,60" href="https://example.com/area" tabindex="0"></map>'
      + '<svg id="sec-svg" width="120" height="60"><a id="sec-svga" href="https://example.com/svg"><rect width="120" height="30" fill="red"/></a><a id="sec-svgx" xlink:href="https://example.com/xlink" xmlns:xlink="http://www.w3.org/1999/xlink"><rect y="30" width="120" height="30" fill="blue"/></a></svg>';
    document.body.appendChild(box);
  });
  const out = [];
  for (const id of ['sec-area', 'sec-svga', 'sec-svgx']) {
    // programmatic click()
    await page.evaluate((id) => document.getElementById(id).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })), id);
    let n = await waitNotice(page, 2500); assert(n, id + ': click showed no notice');
    await mon.assertOk(id + ' click'); assert(await closeNotice(page, 'back'), id + ': Back did not close the notice');
    // real pointer click on the element
    const r = await page.evaluate((id) => { const e = document.getElementById(id); const b = (id === 'sec-area' ? document.getElementById('sec-img') : e).getBoundingClientRect(); return { x: b.x + 10, y: b.y + 10 }; }, id);
    await page.mouse.click(r.x, r.y); n = await waitNotice(page, 2500);
    assert(n, id + ': pointer click showed no notice');
    await mon.assertOk(id + ' pointer'); assert(await closeNotice(page, 'back'), id + ': Back did not close');
    out.push(id);
  }
  // Enter on a focused area
  await page.evaluate(() => document.getElementById('sec-area').focus());
  await page.keyboard.press('Enter'); const n2 = await waitNotice(page, 2500);
  await mon.assertOk('area enter');
  if (n2) await closeNotice(page, 'back');
  await page.evaluate(() => document.getElementById('sec-box').remove());
  assert(S.col.errors.length === 0, 'page errors');
  return out.join(', ') + ' via click() and pointer showed the notice; Enter on area: ' + (n2 ? 'notice' : 'no notice (focus not on it)') + '; no navigation, no new page';
});
await chk('SEC-notice-host', 'notice shows a "Site:" line with the ASCII host, userinfo is hidden from the text and flagged, the QR keeps the real address', async () => {
  await go('#/settings', 'a[class*="account-row"]');
  const t = await openNotice('https://alice:s3cr3t@example.com:8443/path/x?q=1');
  assert(t.host && /^Site:\s*example\.com:8443/.test(t.host.trim()), 'Site line: ' + t.host);
  assert(t.url && !/alice|s3cr3t|@/.test(t.url), 'userinfo visible in the address text: ' + t.url);
  assert(t.userinfo && /user name or password/i.test(t.userinfo), 'no userinfo warning: ' + t.userinfo);
  assert(t.qr, 'no QR');
  await closeNotice(page, 'back'); await mon.assertOk('host');
  const t2 = await openNotice('https://éxample.com/ü'); // IDN -> punycode
  assert(/Site:\s*xn--/.test(t2.host || ''), 'IDN host not shown as punycode: ' + t2.host);
  await closeNotice(page, 'back');
  return 'Site line "' + t.host.trim() + '"; userinfo hidden + warning; IDN host shown as ' + (t2.host || '').trim();
});
await chk('SEC-notice-bidi', 'bidi / zero-width / control characters are stripped from the shown address', async () => {
  await go('#/settings', 'a[class*="account-row"]');
  const t = await openNotice('https://example.com/a‮b​c⁦d\u0007e/f');
  assert(t.url, 'no address text');
  assert(!/[‪-‮⁦-⁩​-‏\u0000-\u001f]/.test(t.url), 'control/bidi characters still shown');
  assert(/example\.com\/abcde\/f/.test(t.url), 'unexpected text: ' + t.url);
  await closeNotice(page, 'back'); await mon.assertOk('bidi');
  return 'shown: ' + t.url;
});
await chk('SEC-notice-long', 'a > 600 character address is marked as truncated in the text, with the "cut short" note', async () => {
  await go('#/settings', 'a[class*="account-row"]');
  const u = 'https://example.com/' + 'a'.repeat(700);
  const t = await openNotice(u);
  assert(/\(truncated\)/.test(t.url || ''), 'no truncation marker: ' + (t.url || '').slice(-40));
  assert((t.url || '').length < 700, 'text not shortened: ' + (t.url || '').length);
  assert(/cut short/i.test(t.all), 'no "cut short" note');
  assert(t.qr, 'no QR for a 720 character address (limit is QR capacity)');
  await closeNotice(page, 'back'); await mon.assertOk('long');
  return `text ${t.url.length} chars with marker; QR kept`;
});
await chk('SEC-INV', 'no page errors, no CSP violations, INV-SB holds', async () => {
  assert(S.col.errors.length === 0, S.col.errors.slice(0, 2).join(' | '));
  assert(S.col.csp.length === 0, 'CSP ' + S.col.csp.length);
  await mon.assertOk('security');
});
await S.close();
s.finish();
