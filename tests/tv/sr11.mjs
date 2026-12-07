// SR-11 flow (SPEC 10.8) for the tester's TV scripts. Same steps and safety rules as tools/perf/lib.mjs selectConfiguredProfile, with ONE
// difference: the configured profile is matched by the tile's NAME ELEMENT (the `header-` child of the tile), not by the whole tile
// text. The tile text of a labelled (admin) profile is name + label, so the exact whole-text match of the runner can never succeed
// for it (B3-BUG-3). The match is still exact and still in Node memory only.
// Never prints or stores a name, a text or the PIN. AT MOST ONE PIN attempt per call; the caller must stop after any rejection.
import { sleep, evalJs, waitFor, press } from '../../tools/perf/lib.mjs';

const Q_PICKER = '[class*="user-profiles-container"]';
const Q_PIN = '[class*="code-modal"]';
const TILES_JS = `(function(){var c=document.querySelector(${JSON.stringify(Q_PICKER)});if(!c)return [];
  var out=[];[].slice.call(c.querySelectorAll('[class]')).forEach(function(e){
    var cl=(e.getAttribute('class')||'').split(/\\s+/);
    if(!cl.some(function(x){return /^profile-[A-Za-z0-9_]{5}$/.test(x)}))return;
    var h=e.querySelector('[class*="header-"]');
    out.push({name:h?(h.textContent||'').trim():null,text:(e.textContent||'').trim(),focused:e===document.activeElement||e.contains(document.activeElement),locked:cl.some(function(x){return /^locked-/.test(x)})})});
  return out})()`;
const readTiles = (cdp) => evalJs(cdp, TILES_JS);

// SEC-B3-5: the one-PIN-attempt rule is enforced HERE, not only by the callers. Once a PIN has been typed in this process, any later call
// returns 'skipped' without touching the page.
let attempted = false;

export async function selectConfiguredProfileByName(cdp, secrets, { acceptTimeout = 15000 } = {}) {
  if (attempted) return { status: 'skipped', notes: ['skipped: a PIN attempt was already made in this process (one attempt per invocation)'] };
  if (!secrets) return { status: 'skipped', notes: ['skipped: no configured profile (ETV_SECRETS_FILE)'] };
  const tiles = await readTiles(cdp);
  const idx = tiles.findIndex((t) => t.name === secrets.name);
  if (idx < 0) return { status: 'not-found', notes: ['configured profile not found (' + tiles.length + ' tiles)'] };
  let cur = tiles.findIndex((t) => t.focused);
  if (cur < 0) return { status: 'not-found', notes: ['no tile focused: cannot navigate by D-pad (B3-3 rule 2 not met)'] };
  for (let guard = 0; cur !== idx && guard < tiles.length + 2; guard++) {
    await press(cdp, idx > cur ? 'ArrowRight' : 'ArrowLeft');
    await sleep(250);
    cur = (await readTiles(cdp)).findIndex((t) => t.focused);
  }
  const f = (await readTiles(cdp)).find((t) => t.focused);
  if (!f || f.name !== secrets.name) return { status: 'not-found', notes: ['could not focus the configured profile by D-pad'] };
  await press(cdp, 'Enter');
  const pinUp = await waitFor(cdp, `!!document.querySelector(${JSON.stringify(Q_PIN)})`, 5000, 100);
  if (!pinUp) {
    const gone = await waitFor(cdp, `!document.querySelector(${JSON.stringify(Q_PICKER)})`, acceptTimeout, 200);
    return { status: gone ? 'accepted' : 'selected', pinAcceptedAt: gone ? await evalJs(cdp, 'performance.now()') : undefined, notes: ['no PIN screen opened (the profile has no PIN)'] };
  }
  const tPin = Date.now();
  const focused = await waitFor(cdp, `(function(){var a=document.activeElement;return !!(a&&a.tagName==='INPUT'&&a.closest&&a.closest(${JSON.stringify(Q_PIN)}))})()`, 2000, 50);
  const pinFocusMs = Date.now() - tPin;
  if (!focused) return { status: 'no-pin-focus', notes: ['B3-3 rule 4 failed: no PIN digit input focused within 2 s; the PIN was NOT typed'], pinFocusMs };
  attempted = true; // from the first typed digit on, this process has used its one attempt
  for (const d of secrets.pin) {
    const code = d.charCodeAt(0);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: d, code: 'Digit' + d, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, text: d, unmodifiedText: d });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: d, code: 'Digit' + d, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
    await sleep(120);
  }
  const pinTypedAt = await evalJs(cdp, 'performance.now()');
  const t1 = Date.now();
  for (;;) {
    const st = await evalJs(cdp, `(function(){return {picker:!!document.querySelector(${JSON.stringify(Q_PICKER)}),pin:!!document.querySelector(${JSON.stringify(Q_PIN)}),board:!!document.querySelector('[class*="meta-item-container"]')}})()`);
    if (!st.picker && !st.pin && st.board) return { status: 'accepted', pinAcceptedAt: await evalJs(cdp, 'performance.now()'), pinTypedAt, pinFocusMs, notes: [] };
    if (Date.now() - t1 > 5000 && (st.picker || st.pin)) return { status: 'pin-rejected', pinFocusMs, notes: ['PIN rejected once; stopped'] };
    if (Date.now() - t1 > acceptTimeout) return { status: 'pin-rejected', pinFocusMs, notes: ['PIN not accepted within ' + acceptTimeout / 1000 + ' s; stopped'] };
    await sleep(200);
  }
}
