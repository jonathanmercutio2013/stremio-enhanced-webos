// Read-only diagnosis (no key presses, no PIN): why does the configured profile not match a tile text exactly? Prints booleans, counts and
// lengths only, plus a suffix ONLY when it is a known UI label word. Never prints a tile text or the configured name.
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { ROOT, APP_ID, sleep, getJson, connectWs, evalJs, waitFor, loadProfileSecrets } from '../../tools/perf/lib.mjs';
const DEVICE = 'lgtv';
const cli = (n) => path.join(ROOT, 'node_modules', '@webos-tools', 'cli', 'bin', n + '.js');
const secrets = loadProfileSecrets();
if (!secrets) { console.log('skipped: no configured profile (ETV_SECRETS_FILE)'); process.exit(0); }
const p = spawn(process.execPath, [cli('ares-inspect'), '--device', DEVICE, APP_ID], { stdio: ['ignore', 'pipe', 'pipe'] });
const endpoint = await new Promise((res, rej) => { let b = ''; const t = setTimeout(() => rej(new Error('no inspector url')), 60000); const f = (d) => { b += d; const m = /(https?:\/\/[^\s/]+)/.exec(b); if (m) { clearTimeout(t); res(m[1]); } }; p.stdout.on('data', f); p.stderr.on('data', f); });
let cdp;
for (let i = 0; i < 40 && !cdp; i++) { try { const l = await getJson(endpoint + '/json'); const pg = l.find((x) => x.type === 'page'); if (pg) cdp = await connectWs(pg.webSocketDebuggerUrl.replace(/^ws:\/\/[^/]+/, 'ws://' + endpoint.replace(/^https?:\/\//, ''))); } catch { await sleep(1000); } }
try {
  await waitFor(cdp, `!!document.querySelector('[class*="user-profiles-container"]')`, 120000, 300);
  await sleep(1500);
  const tiles = await evalJs(cdp, `(function(){var c=document.querySelector('[class*="user-profiles-container"]');var out=[];[].slice.call(c.querySelectorAll('[class]')).forEach(function(e){var cl=(e.getAttribute('class')||'').split(/\s+/);if(!cl.some(function(x){return /^profile-[A-Za-z0-9_]{5}$/.test(x)}))return;out.push({text:(e.textContent||'').trim(),headers:[].map.call(e.querySelectorAll('[class*="header-"]'),function(h){return (h.textContent||'').trim()}),labels:[].map.call(e.querySelectorAll('[class*="label-"]'),function(h){return (h.textContent||'').trim()})})});return out})()`);
  const wrap = await evalJs(cdp, `(function(){var w=document.querySelector('[class*="profiles-wrapper"]');return w?{children:w.children.length,lens:[].map.call(w.children,function(c){return (c.textContent||'').trim().length}),nameInKids:null,kinds:[].map.call(w.children,function(c){return (c.getAttribute('class')||'').replace(/-[A-Za-z0-9_]{5}/g,'')})}:null})()`);
  console.log('wrapper', JSON.stringify(wrap));
  const kidTexts = await evalJs(cdp, `[].map.call((document.querySelector('[class*="profiles-wrapper"]')||{children:[]}).children,function(c){return (c.textContent||'').trim()})`);
  console.log('kidMatch', JSON.stringify(kidTexts.map((k) => ({ exact: k === secrets.name, includes: k.includes(secrets.name), ci: k.toLowerCase().includes(secrets.name.toLowerCase()), startsWith: k.startsWith(secrets.name), len: k.length }))));
  const dbg = await evalJs(cdp, `(function(){var c=document.querySelector('[class*="user-profiles-container"]');var all=[].slice.call(c.querySelectorAll('[class]'));return all.filter(function(e){return /profile-/.test(e.getAttribute('class'))}).map(function(e){return {cls:(e.getAttribute('class')||'').replace(/[A-Za-z0-9_]{5}/g,'#'),tokens:(e.getAttribute('class')||'').split(/s+/).filter(Boolean).length,len:(e.textContent||'').trim().length,tag:e.tagName}})})()`);
  console.log('dbg', JSON.stringify(dbg));
  // the same tile query the runner (tools/perf/lib.mjs readTiles) uses
  const RUNNER_TILES = `(function(){var c=document.querySelector('[class*="user-profiles-container"]');if(!c)return [];
    var out=[];[].slice.call(c.querySelectorAll('[class]')).forEach(function(e){
      var cl=(e.getAttribute('class')||'').split(/\\s+/);
      if(!cl.some(function(x){return /^profile-[A-Za-z0-9_]{5}$/.test(x)}))return;
      out.push({len:(e.textContent||'').trim().length,focused:e===document.activeElement||e.contains(document.activeElement),locked:cl.some(function(x){return /^locked-/.test(x)})})});
    return out})()`;
  console.log('runnerTiles', JSON.stringify(await evalJs(cdp, RUNNER_TILES)));
  const parts = await evalJs(cdp, `[].map.call((document.querySelector('[class*="profiles-wrapper"]')||{children:[]}).children,function(c){var h=c.querySelector('[class*="header-"]');var l=c.querySelector('[class*="label-"]');return {header:h?(h.textContent||'').trim():null,label:l?(l.textContent||'').trim():null,text:(c.textContent||'').trim()}})`);
  console.log('parts', JSON.stringify(parts.map((p) => ({ headerEqualsConfigured: p.header === secrets.name, headerLen: p.header && p.header.length, labelWord: p.label && /^(admin|administrator)$/i.test(p.label) ? p.label : (p.label ? 'len' + p.label.length : null), textIsHeaderPlusLabel: p.header !== null && p.text === (p.header + (p.label || '')) }))));
  const n = secrets.name;
  const KNOWN = ['Admin', 'ADMIN', 'Master', 'Supporter'];
  console.log(JSON.stringify({
    tiles: tiles.length,
    exactText: tiles.filter((t) => t.text === n).length,
    startsWithName: tiles.filter((t) => t.text.startsWith(n)).length,
    includesName: tiles.filter((t) => t.text.includes(n)).length,
    headerExact: tiles.filter((t) => t.headers.some((h) => h === n)).length,
    ci: tiles.filter((t) => t.text.toLowerCase().includes(n.toLowerCase())).length,
    suffixOfMatching: tiles.filter((t) => t.text.startsWith(n) && t.text !== n).map((t) => { const s = t.text.slice(n.length); return KNOWN.includes(s) ? s : 'len' + s.length; }),
    tileTextLens: tiles.map((x) => x.text.length), tileHasAdminWord: tiles.map((x) => /admin/i.test(x.text)), tileLockedOrPinHint: undefined, labelsSeen: tiles.map((t) => t.labels.map((l) => (KNOWN.includes(l) ? l : 'len' + l.length))),
  }));
} finally { cdp && cdp.close(); try { p.kill(); } catch { /* ignore */ } }
process.exit(0);
