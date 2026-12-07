import * as acorn from 'acorn';
import { suite } from '../lib/t.mjs';
const s = suite('registry-syntax');
const reg = await (await fetch('https://raw.githubusercontent.com/REVENGE977/stremio-enhanced-registry/refs/heads/main/registry.json')).json();
const bad = [], ok = [], err = [];
await Promise.all(reg.plugins.map(async (p) => {
  try {
    const t = await (await fetch(p.download)).text();
    // class fields OK on 79: parse with latest, then flag only 80+ syntax by scanning AST
    const ast = acorn.parse(t, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true });
    const why = new Set(); const st = [ast];
    while (st.length) { const n = st.pop(); if (!n || typeof n.type !== 'string') continue;
      if (n.type === 'ChainExpression') why.add('?.'); if (n.type === 'LogicalExpression' && n.operator === '??') why.add('??');
      if (n.type === 'AssignmentExpression' && ['??=','||=','&&='].includes(n.operator)) why.add(n.operator);
      if (n.type === 'PrivateIdentifier') why.add('#private'); if (n.type==='StaticBlock') why.add('static{}');
      for (const k in n) { const v = n[k]; if (k==='type') continue; if (Array.isArray(v)) v.forEach(c => c && typeof c.type==='string' && st.push(c)); else if (v && typeof v.type==='string') st.push(v); } }
    (why.size ? bad : ok).push(p.name + (why.size ? ' [' + [...why].join(',') + ']' : ''));
  } catch (e) { err.push(p.name + ': ' + String(e.message).slice(0, 60)); }
}));
s.note('REG-79', `registry plugins that parse on Chromium 79 (webOS 6): ${ok.length}/${reg.plugins.length}; ${bad.length} use ?. / ?? (Chromium 80+) and fail to run on webOS 6; unparsed ${err.length}`, bad.join(' | ') + (err.length ? ' || ERR: ' + err.join(' | ') : ''));
s.finish();
