// beta.35: "The saga" / "More like this" (src/ui/related.ts) without a server: Wikidata rows and Cinemeta catalog items.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { suite, assert } from '../lib/t.mjs';
import { ROOT } from '../lib/paths.mjs';

const require = createRequire(import.meta.url);
const { build } = require(path.join(ROOT, 'node_modules', 'esbuild'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'etv-related-'));
const out = path.join(tmp, 'related.mjs');
await build({ entryPoints: [path.join(ROOT, 'src', 'ui', 'related.ts')], outfile: out, bundle: true, format: 'esm', platform: 'node', logLevel: 'error',
  banner: { js: 'globalThis.HTMLInputElement=class{};globalThis.HTMLTextAreaElement=class{};globalThis.window=globalThis;globalThis.document={addEventListener(){},querySelector(){return null},createElement(){return {}}};' } });
const { sagaQuery, sagaFromWikidata, similarFromCatalog } = await import(pathToFileURL(out).href);
const s = suite('related-unit');

const v = (x) => (x === undefined ? undefined : { value: x });
const row = (imdb, date, es, kind = 'http://www.wikidata.org/entity/Q11424', mul, series) => ({ imdb: v(imdb), date: v(date), es: v(es), mul: v(mul), kind: v(kind), series: v(series) });
const rows = [
  row('tt0079817', '1979-06-15T00:00:00Z', 'Rocky II', undefined, undefined, 'Rocky'),
  row('tt0075148', '1976-11-21T00:00:00Z', undefined, undefined, 'Rocky'),
  row('tt0075148', '1977-03-01T00:00:00Z', undefined, undefined, 'Rocky'),
  row('tt3076658', '2015-11-25T00:00:00Z', 'Creed'),
  row('nott', '2000-01-01T00:00:00Z', 'junk'),
];
const saga = sagaFromWikidata(rows, 'tt0075148');
await s.check('RE-1', 'Wikidata saga: one item per IMDb id, earliest date, oldest first, current marked, "mul" label used', () =>
  assert(saga && saga.name === 'Rocky' && saga.items.map((i) => i.imdb).join() === 'tt0075148,tt0079817,tt3076658' && saga.items[0].current === true && saga.items[0].name === 'Rocky' && saga.items[0].year === '1976' && !saga.items[1].current, JSON.stringify(saga)));
await s.check('RE-2', 'Wikidata saga: fewer than two titles is no saga; a TV series is typed series', () => {
  assert(sagaFromWikidata([row('tt1', '2000')], 'tt1') === null);
  const tv = sagaFromWikidata([row('tt0903747', '2008', 'Breaking Bad', 'http://www.wikidata.org/entity/Q5398426'), row('tt9243946', '2019', 'El Camino')], 'tt0903747');
  assert(tv.items[0].type === 'series' && tv.items[1].type === 'movie');
});
await s.check('RE-3', 'the query only takes the IMDb id given, and uses "part of the series" (P179)', () => {
  const q = sagaQuery('tt0075148');
  assert(q.includes('"tt0075148"') && q.includes('wdt:P179') && !q.includes('P155'));
});
const metas = [
  { id: 'tt0075148', name: 'Rocky', genres: ['Drama', 'Sport'] },
  { id: 'tt0000001', name: 'Drama only', genres: ['Drama'], releaseInfo: '2001' },
  { id: 'tt0000002', name: 'Drama and sport', genres: ['Sport', 'Drama'], releaseInfo: '2010–', poster: 'https://x/p.jpg' },
  { id: 'tt3076658', name: 'Creed', genres: ['Drama', 'Sport'] },
  { id: 'bad', name: 'no imdb' },
  { id: 'tt0000004', name: 'Comedy', genres: ['Comedy'], poster: 'http://insecure/p.jpg' },
];
const sim = similarFromCatalog(metas, ['Drama', 'Sport'], new Set(['tt0075148', 'tt3076658']), 'movie');
await s.check('RE-4', 'more like this: no current or saga titles, more shared genres first, catalog order otherwise, https posters only', () =>
  assert(sim.map((i) => i.imdb).join() === 'tt0000002,tt0000001,tt0000004' && sim[0].year === '2010' && sim[0].poster === 'https://x/p.jpg' && /metahub/.test(sim[2].poster), JSON.stringify(sim)));
await s.check('RE-5', 'more like this: at most 15', () => assert(similarFromCatalog(Array.from({ length: 40 }, (_, i) => ({ id: 'tt' + (100000 + i), name: 'n' + i })), [], new Set(), 'series').length === 15));
const { sagaName } = await import(pathToFileURL(out).href);
await s.check('RE-6', 'saga names lose "Colección" / "Collection" / "Saga de"', () => assert(['Duna - Colección', 'Rocky Collection', 'Saga de Rocky', 'El Señor de los Anillos'].map(sagaName).join('|') === 'Duna|Rocky|Rocky|El Señor de los Anillos', ['Duna - Colección', 'Rocky Collection', 'Saga de Rocky'].map(sagaName).join('|')));
s.finish();
fs.rmSync(tmp, { recursive: true, force: true });
