// Aggregates artifacts/results/*.json into artifacts/results.json and prints a markdown table (used for TEST_REPORT.md appendix).
import fs from 'node:fs';
import path from 'node:path';
import { ARTIFACTS } from './lib/paths.mjs';

const dir = path.join(ARTIFACTS, 'results');
const all = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().flatMap((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
fs.writeFileSync(path.join(ARTIFACTS, 'results.json'), JSON.stringify(all, null, 2));
const cnt = (st) => all.filter((r) => r.status === st).length;
const esc = (t) => String(t ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const lines = [`Totals: PASS ${cnt('PASS')}, FAIL ${cnt('FAIL')}, BLOCKED ${cnt('BLOCKED')}, INFO ${cnt('INFO')} (${all.length} records)`, '', '| Suite | ID | Status | Check | Evidence |', '|---|---|---|---|---|'];
for (const r of all) lines.push(`| ${r.suite} | ${r.id} | ${r.status} | ${esc(r.title).slice(0, 160)} | ${esc(r.evidence).slice(0, 260)} |`);
fs.writeFileSync(path.join(ARTIFACTS, 'results-table.md'), lines.join('\n'));
console.log(lines[0]);
