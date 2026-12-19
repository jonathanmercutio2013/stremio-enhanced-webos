// beta.35: "The saga" / "More like this" on the detail page. A button under "See more" opens a full-screen page with two rows:
// the saga in release order (prequels and sequels, the current title marked) and titles like this one. The button says
// "La saga" when there is one, else "Más como esta", and is not shown when there is nothing.
// Sources: your own server (docs/CLOUD.md: TMDB collections and recommendations, plus Wikidata) when it is set up; otherwise
// public services without a key: Wikidata (saga: follows / followed by / part of the series; CC0) and Cinemeta, Stremio's own
// metadata service (more of the same genres). Only the title's IMDb id is sent. Everything is built with textContent.
import { h } from './dom';
import { pushOverlay } from './overlays';
import { hintSpanish } from './profiles';
import { cloudOn, cloudRelated, Related, RelatedItem } from './cloud';

const T = {
  es: { saga: 'La saga', more: 'Más como esta', here: 'Estás aquí', close: 'Cerrar', of: 'La saga de' },
  en: { saga: 'The saga', more: 'More like this', here: 'You are here', close: 'Close', of: 'The saga of' },
};
const L = () => (hintSpanish() ? T.es : T.en);
const IMDB = /^tt\d{5,10}$/;
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const poster = (imdb: string) => 'https://images.metahub.space/poster/small/' + imdb + '/img';
const safeImg = (u: string): string => (/^https:\/\//i.test(u) ? u : '');

async function getJson(url: string, ms: number, accept?: string): Promise<any> {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const t = setTimeout(() => { if (ctl) ctl.abort(); }, ms);
  try {
    const r = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', headers: accept ? { Accept: accept } : {}, signal: ctl ? ctl.signal : undefined } as RequestInit);
    return r.ok ? await r.json() : null;
  } catch { return null; } finally { clearTimeout(t); }
}

/** Saga from Wikidata: the films and series that are "part of the series" (P179) of this title. */
export function sagaQuery(imdb: string): string {
  return 'SELECT ?imdb ?date ?es ?en ?mul ?kind ?series WHERE {'
    + ' ?cur wdt:P345 "' + imdb + '" . ?cur wdt:P179 ?s0 . ?item wdt:P179 ?s0 .'
    + ' ?item wdt:P345 ?imdb . FILTER(STRSTARTS(?imdb, "tt"))'
    + ' VALUES ?kind { wd:Q11424 wd:Q5398426 wd:Q506240 wd:Q24856 wd:Q21191270 } ?item wdt:P31 ?kind .'
    + ' OPTIONAL { ?item wdt:P577 ?date }'
    + ' OPTIONAL { ?item rdfs:label ?es FILTER(LANG(?es) = "es") } OPTIONAL { ?item rdfs:label ?en FILTER(LANG(?en) = "en") }'
    + ' OPTIONAL { ?item rdfs:label ?mul FILTER(LANG(?mul) = "mul") }'
    + ' OPTIONAL { ?s0 rdfs:label ?series FILTER(LANG(?series) = "es") }'
    + ' } LIMIT 120';
}

/** Rows of the Wikidata answer → one item per IMDb id, oldest first; null when there are fewer than two. */
export function sagaFromWikidata(rows: any[], imdb: string): Related['saga'] {
  const by = new Map<string, RelatedItem & { d: string }>();
  for (const r of rows) {
    const id = str(r.imdb && r.imdb.value);
    if (!IMDB.test(id)) continue;
    const date = str(r.date && r.date.value);
    const prev = by.get(id);
    if (prev) { if (date && (!prev.d || date < prev.d)) { prev.d = date; prev.year = date.slice(0, 4); } continue; }
    const type = /Q(5398426|21191270)$/.test(str(r.kind && r.kind.value)) ? 'series' : 'movie';
    by.set(id, { imdb: id, type, name: str(r.es && r.es.value) || str(r.mul && r.mul.value) || str(r.en && r.en.value) || id, year: date.slice(0, 4), poster: poster(id), d: date, current: id === imdb || undefined });
  }
  const items = Array.from(by.values()).sort((a, b) => (a.d || '9999').localeCompare(b.d || '9999')).slice(0, 20);
  if (items.length < 2) return null;
  const series = rows.map((r) => str(r.series && r.series.value)).filter(Boolean)[0] || '';
  return { name: series, items: items.map(({ d, ...it }) => it) };
}

/** "More like this" without a server: Cinemeta's most popular of the same first genre, those sharing more genres first. */
export function similarFromCatalog(metas: any[], genres: string[], skip: Set<string>, type: string): RelatedItem[] {
  const want = genres.map((g) => g.toLowerCase());
  return metas
    .filter((m) => m && IMDB.test(str(m.id)) && !skip.has(str(m.id)))
    .map((m, i) => ({ m, i, score: (Array.isArray(m.genres) ? m.genres : []).filter((g: unknown) => want.indexOf(str(g).toLowerCase()) >= 0).length }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, 15)
    .map(({ m }) => ({ imdb: str(m.id), type: type === 'series' ? 'series' : 'movie', name: str(m.name), year: str(m.releaseInfo).slice(0, 4), poster: safeImg(str(m.poster)) || poster(str(m.id)) }));
}

async function publicRelated(type: string, imdb: string): Promise<Related> {
  const [wd, meta] = await Promise.all([
    getJson('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(sagaQuery(imdb)), 7000, 'application/sparql-results+json'),
    getJson('https://v3-cinemeta.strem.io/meta/' + type + '/' + imdb + '.json', 6000),
  ]);
  const saga = wd && wd.results && Array.isArray(wd.results.bindings) ? sagaFromWikidata(wd.results.bindings, imdb) : null;
  const genres: string[] = meta && meta.meta && Array.isArray(meta.meta.genres) ? meta.meta.genres.map(str).filter(Boolean) : [];
  let similar: RelatedItem[] = [];
  if (genres.length) {
    // the first and the last genre (the last is often the most telling one: Sport, Animation...), merged
    const pick = genres.length > 1 ? [genres[genres.length - 1], genres[0]] : [genres[0]];
    const cats = await Promise.all(pick.map((g) => getJson('https://v3-cinemeta.strem.io/catalog/' + type + '/top/genre=' + encodeURIComponent(g) + '.json', 6000)));
    const metas: any[] = [];
    const seen = new Set<string>();
    for (const c of cats) for (const m of (c && Array.isArray(c.metas) ? c.metas : [])) { const id = str(m && m.id); if (!seen.has(id)) { seen.add(id); metas.push(m); } }
    const skip = new Set<string>([imdb].concat(saga ? saga.items.map((i) => i.imdb) : []));
    similar = similarFromCatalog(metas, genres, skip, type);
  }
  return { saga, similar };
}

const cache = new Map<string, Promise<Related>>();
export function related(type: string, imdb: string): Promise<Related> {
  const k = type + '/' + imdb;
  let p = cache.get(k);
  if (!p) {
    p = (async () => {
      const own = cloudOn() ? await cloudRelated(type, imdb) : null;
      const r = own && (own.saga || (Array.isArray(own.similar) && own.similar.length)) ? own : await publicRelated(type, imdb);
      const ok = (i: any) => i && IMDB.test(str(i.imdb)) && (i.type === 'movie' || i.type === 'series');
      const saga = r.saga && Array.isArray(r.saga.items) && r.saga.items.filter(ok).length >= 2 ? { name: str(r.saga.name), items: r.saga.items.filter(ok) } : null;
      return { saga, similar: (Array.isArray(r.similar) ? r.similar : []).filter(ok).filter((i) => i.imdb !== imdb).slice(0, 15) };
    })();
    if (cache.size > 30) cache.clear();
    cache.set(k, p);
    p.catch(() => cache.delete(k));
  }
  return p;
}

/** "Duna - Colección", "Rocky Collection", "Saga de Rocky" → the bare name. */
export function sagaName(n: string): string {
  return n.replace(/\s*[-–:]?\s*(colecci[oó]n|collection|saga|serie de pel[ií]culas|film series)\s*$/i, '').replace(/^(saga|serie|colecci[oó]n|collection)\s+(de\s+)?/i, '').trim();
}

function detailTitle(): { type: string; imdb: string } | null {
  const m = /^#\/detail\/(movie|series)\/(tt\d{5,10})(\/|$)/.exec(location.hash);
  return m ? { type: m[1], imdb: m[2] } : null;
}

// ---- the page
let open = false;
function card(it: RelatedItem): HTMLElement {
  const L1 = L();
  const b = h('button', { class: 'etv-rel-card' + (it.current ? ' etv-rel-current' : ''), type: 'button', attrs: { 'aria-label': it.name + (it.year ? ' (' + it.year + ')' : '') } },
    h('span', { class: 'etv-rel-poster' }, h('img', { src: safeImg(it.poster) || poster(it.imdb), alt: '' })),
    h('span', { class: 'etv-rel-name', text: it.name }),
    h('span', { class: 'etv-rel-year', text: it.current ? L1.here : it.year }));
  const img = b.querySelector('img') as HTMLImageElement;
  img.addEventListener('error', () => { if (img.src !== poster(it.imdb)) img.src = poster(it.imdb); else img.style.visibility = 'hidden'; }, { once: false });
  b.addEventListener('click', () => {
    if (it.current) return;
    location.hash = '#/detail/' + it.type + '/' + it.imdb + (it.type === 'series' ? '' : '/' + it.imdb);
  });
  return b;
}

export async function openRelated(): Promise<void> {
  const t = detailTitle();
  if (open || !t) return;
  const r = await related(t.type, t.imdb);
  if (!r.saga && !r.similar.length) return;
  open = true;
  const L1 = L();
  const closeBtn = h('button', { class: 'etv-ficha-close', type: 'button', attrs: { 'aria-label': L1.close } }, h('span', { text: '✕' }));
  const rows: HTMLElement[] = [];
  if (r.saga) rows.push(h('div', { class: 'etv-rel-sec' }, h('div', { class: 'etv-rel-h', text: sagaName(r.saga.name) ? L1.of + ' ' + sagaName(r.saga.name) : L1.saga }), h('div', { class: 'etv-rel-row' }, ...r.saga.items.map(card))));
  if (r.similar.length) rows.push(h('div', { class: 'etv-rel-sec' }, h('div', { class: 'etv-rel-h', text: L1.more }), h('div', { class: 'etv-rel-row' }, ...r.similar.map(card))));
  const el = h('div', { id: 'etv-related', attrs: { role: 'dialog', 'aria-label': r.saga ? L1.saga : L1.more } }, closeBtn, h('div', { class: 'etv-rel-body' }, ...rows));
  let remove: () => void = () => {};
  const route = location.hash;
  const onRoute = () => { if (location.hash !== route) close(); };
  const close = () => { window.removeEventListener('hashchange', onRoute); remove(); open = false; };
  window.addEventListener('hashchange', onRoute);
  closeBtn.addEventListener('click', close);
  const first = el.querySelector<HTMLElement>('.etv-rel-current') || el.querySelector<HTMLElement>('.etv-rel-card');
  remove = pushOverlay({ id: 'related', el, cancel: close, modal: true, initialFocus: first || closeBtn });
}

/** Called from the detail page observer (ficha.ts): the button right after "See more", once we know there is something. */
let shownFor = '';
export function syncRelatedButton(): void {
  const t = detailTitle();
  const more = document.getElementById('etv-more-btn');
  let btn = document.getElementById('etv-related-btn');
  if (!t || !more) { if (btn) btn.remove(); shownFor = ''; return; }
  const key = t.type + '/' + t.imdb;
  if (btn && btn.previousElementSibling === more && btn.getAttribute('data-for') === key) return;
  if (btn) btn.remove();
  if (shownFor === key + '|none') return;
  shownFor = key;
  void related(t.type, t.imdb).then((r) => {
    const now = detailTitle();
    const anchor = document.getElementById('etv-more-btn');
    if (!now || now.type + '/' + now.imdb !== key || !anchor) return;
    if (!r.saga && !r.similar.length) { shownFor = key + '|none'; return; }
    const old = document.getElementById('etv-related-btn');
    if (old) old.remove();
    const b = h('button', { id: 'etv-related-btn', type: 'button', text: r.saga ? L().saga + ' (' + r.saga.items.length + ')' : L().more, attrs: { 'data-for': key } });
    b.addEventListener('click', () => { void openRelated(); });
    anchor.insertAdjacentElement('afterend', b);
  }, () => { /* never breaks the page */ });
}
