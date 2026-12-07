// TV-4 check: is the RELEASE build running? Prints booleans/strings about the build only (no profile data). Read-only.
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT, APP_ID, sleep, getJson, connectWs, evalJs } from '../../tools/perf/lib.mjs';
const p = spawn(process.execPath, [path.join(ROOT, 'node_modules/@webos-tools/cli/bin/ares-inspect.js'), '--device', 'lgtv', APP_ID], { stdio: ['ignore', 'pipe', 'pipe'] });
let b = '';
const ep = await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('no url')), 60000); const f = (d) => { b += d; const m = /(https?:\/\/[^\s/]+)/.exec(b); if (m) { clearTimeout(t); res(m[1]); } }; p.stdout.on('data', f); p.stderr.on('data', f); });
let cdp;
for (let i = 0; i < 30 && !cdp; i++) { try { const l = await getJson(ep + '/json'); const pg = l.find((x) => x.type === 'page'); if (pg) cdp = await connectWs(pg.webSocketDebuggerUrl.replace(/^ws:\/\/[^/]+/, 'ws://' + ep.replace(/^https?:\/\//, ''))); } catch { await sleep(1000); } }
try {
  await sleep(3000);
  console.log(JSON.stringify(await evalJs(cdp, `(function(){var h=document.documentElement.innerHTML;var m=h.match(/1\.3\.0-beta\.\d+/);var t=document.body?document.body.innerText:'';return {perfApi:!!(window.EnhancedTV&&typeof window.EnhancedTV.perf==='function'),versionInDom:m?m[0]:null,startupLine:/Startup: early compile/.test(t),loc:location.pathname.split('/').slice(-2).join('/')}})()`)));
} finally { cdp && cdp.close(); p.kill(); }
process.exit(0);
