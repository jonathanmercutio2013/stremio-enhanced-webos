// Minimal result recorder. Every check records {suite, id, name, status: PASS|FAIL|BLOCKED, evidence}.
import fs from 'node:fs';
import path from 'node:path';
import { ARTIFACTS } from './paths.mjs';

export class Blocked extends Error {}
export const blocked = (msg) => { throw new Blocked(msg); };

export function suite(name) {
  const results = [];
  const log = (s) => process.stdout.write(s + '\n');
  async function check(id, title, fn) {
    const t0 = Date.now();
    let status = 'PASS', evidence = '';
    try {
      const r = await fn();
      evidence = r === undefined ? '' : (typeof r === 'string' ? r : JSON.stringify(r));
    } catch (e) {
      if (e instanceof Blocked) { status = 'BLOCKED'; evidence = e.message; }
      else { status = 'FAIL'; evidence = String(e && e.message || e).slice(0, 1500); }
    }
    results.push({ suite: name, id, title, status, evidence: evidence.slice(0, 2000), ms: Date.now() - t0 });
    log(`[${status}] ${id} ${title}${evidence ? '  -- ' + evidence.slice(0, 300).replace(/\s+/g, ' ') : ''}`);
    return status === 'PASS';
  }
  function note(id, title, evidence) { results.push({ suite: name, id, title, status: 'INFO', evidence: String(evidence).slice(0, 2000), ms: 0 }); log(`[INFO] ${id} ${title} -- ${String(evidence).slice(0, 300)}`); }
  function finish() {
    const dir = path.join(ARTIFACTS, 'results');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name + '.json'), JSON.stringify(results, null, 2));
    const c = (s) => results.filter((r) => r.status === s).length;
    log(`== suite ${name}: PASS ${c('PASS')} FAIL ${c('FAIL')} BLOCKED ${c('BLOCKED')}`);
    return results;
  }
  return { check, note, finish, results };
}

export function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
export function eq(a, b, msg) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((msg || 'not equal') + ': got ' + JSON.stringify(a) + ' expected ' + JSON.stringify(b)); }
