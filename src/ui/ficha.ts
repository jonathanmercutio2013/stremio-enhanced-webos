// Movie / series card ("Ficha", beta.17). On the detail page the description is cut at 6 lines (beta.19) and a "See more" button
// (always there, beta.17b) or a click on the text opens a full-screen card in the app's style: logo or title, year,
// runtime, IMDb rating, genres, the full overview in a scrolling box (the arrows scroll it), cast, directors, writers,
// and, for IMDb titles, country and awards from Cinemeta (Stremio's public metadata service; only the IMDb id is sent).
// Everything is built with textContent; images only from the meta itself. Back or Close closes it.
import { core, h } from './dom';
import { pushOverlay } from './overlays';
import { hintSpanish } from './profiles';
import { syncRelatedButton } from './related';

interface Card {
  type: string; id: string; name: string; logo: string; background: string; poster: string;
  year: string; runtime: string; rating: string; description: string;
  age: string; genres: string[]; cast: string[]; directors: string[]; writers: string[]; country: string; awards: string;
}

const T = {
  es: { more: 'Ver más', overview: 'Sinopsis', cast: 'Reparto', directors: 'Dirección', writers: 'Guion', country: 'País', awards: 'Premios', genres: 'Géneros', close: 'Cerrar', scroll: 'Usa ▲ ▼ para leer todo' },
  en: { more: 'See more', overview: 'Overview', cast: 'Cast', directors: 'Directed by', writers: 'Written by', country: 'Country', awards: 'Awards', genres: 'Genres', close: 'Close', scroll: 'Use ▲ ▼ to read it all' },
};

/** Age ratings that some addons put among the genres (PG-13, TV-MA, 16+, ...). */
export const AGE_RE = /^(G|PG|PG-13|R|NC-17|NR|Unrated|Not Rated|TV-(Y|Y7|Y7-FV|G|PG|14|MA)|\+?\d{1,2}\+?|[ABC]|A\d{1,2}|M\/?\d{1,2}|ATP)$/i;
export const isAge = (g: string): boolean => AGE_RE.test(g.trim()) && !/^\d{3,}$/.test(g.trim());
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const safeImg = (u: string): string => (/^https:\/\//i.test(u) ? u : '');
const uniq = (a: string[]): string[] => a.filter((x, i) => x && a.indexOf(x) === i);

async function readCard(): Promise<Card | null> {
  let st: any;
  try { st = await core().stremio.getState('meta_details'); } catch { return null; }
  const mi = st && st.metaItem;
  const c = mi && mi.content && mi.content.content;
  if (!c) return null;
  const links: any[] = Array.isArray(c.links) ? c.links : [];
  const by = (cat: RegExp) => uniq(links.filter((l) => cat.test(str(l && l.category))).map((l) => str(l.name).trim()));
  const card: Card = {
    type: str(c.type), id: str(c.id), name: str(c.name), logo: safeImg(str(c.logo)), background: safeImg(str(c.background)), poster: safeImg(str(c.poster)),
    year: str(c.releaseInfo), runtime: str(c.runtime), rating: (by(/^imdb$/i)[0] || ''), description: str(c.description),
    age: '', genres: by(/^genres?$/i), cast: by(/^cast$/i), directors: by(/^directors?$/i), writers: by(/^writers?$/i), country: '', awards: '',
  };
  card.age = card.genres.filter(isAge)[0] || '';
  card.genres = card.genres.filter((g) => !isAge(g));
  return card;
}

/** Cinemeta extras for IMDb ids (public; only the id is sent). Never throws. */
async function enrich(card: Card): Promise<void> {
  if (!/^tt\d{5,10}$/.test(card.id) || !/^(movie|series)$/.test(card.type)) return;
  try {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const t = setTimeout(() => { if (ctl) ctl.abort(); }, 6000);
    const r = await fetch('https://v3-cinemeta.strem.io/meta/' + card.type + '/' + card.id + '.json', { credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl ? ctl.signal : undefined } as RequestInit);
    clearTimeout(t);
    if (!r.ok) return;
    const j: any = await r.json();
    const m = j && j.meta;
    if (!m) return;
    const list = (v: unknown) => (Array.isArray(v) ? v.map(str).map((s) => s.trim()).filter(Boolean) : []);
    if (!card.cast.length) card.cast = list(m.cast);
    if (!card.directors.length) card.directors = list(m.director);
    if (!card.writers.length) card.writers = list(m.writer);
    if (!card.rating) card.rating = str(m.imdbRating);
    card.country = str(m.country).slice(0, 200);
    card.awards = str(m.awards).slice(0, 300);
  } catch { /* offline or blocked: the card works without it */ }
}

const COUNTRY_ES: Record<string, string> = {
  'United States': 'Estados Unidos', 'United Kingdom': 'Reino Unido', Canada: 'Canadá', France: 'Francia', Spain: 'España', Mexico: 'México',
  Germany: 'Alemania', Italy: 'Italia', Japan: 'Japón', 'South Korea': 'Corea del Sur', China: 'China', India: 'India', Australia: 'Australia',
  'New Zealand': 'Nueva Zelanda', Ireland: 'Irlanda', Iceland: 'Islandia', Argentina: 'Argentina', Colombia: 'Colombia', Brazil: 'Brasil',
  Chile: 'Chile', Peru: 'Perú', Belgium: 'Bélgica', Netherlands: 'Países Bajos', Sweden: 'Suecia', Norway: 'Noruega', Denmark: 'Dinamarca',
  Finland: 'Finlandia', Hungary: 'Hungría', 'Czech Republic': 'República Checa', Czechia: 'Chequia', Poland: 'Polonia', 'South Africa': 'Sudáfrica',
  Morocco: 'Marruecos', Portugal: 'Portugal', Switzerland: 'Suiza', Austria: 'Austria', Greece: 'Grecia', Turkey: 'Turquía', Russia: 'Rusia',
  'Hong Kong': 'Hong Kong', Taiwan: 'Taiwán', Thailand: 'Tailandia', Malta: 'Malta', Jordan: 'Jordania', 'United Arab Emirates': 'Emiratos Árabes Unidos',
  Israel: 'Israel', Egypt: 'Egipto', Nigeria: 'Nigeria', Bulgaria: 'Bulgaria', Romania: 'Rumania', Serbia: 'Serbia', Croatia: 'Croacia', Luxembourg: 'Luxemburgo',
};
export function countryEs(v: string): string { return v.split(/\s*,\s*/).map((c) => COUNTRY_ES[c] || c).join(', '); }

/** Cinemeta award lines in Spanish; '' when the pattern is unknown (then the row is left out). */
export function awardsEs(v: string): string {
  const parts: string[] = [];
  let rest = v.trim();
  const lead = /^(Won|Nominated for) (\d+) (Oscars?|Primetime Emmys?|Golden Globes?|BAFTA Film Awards?|Emmys?)\.?\s*/i.exec(rest);
  if (lead) {
    const n = +lead[2]; const prize = /oscar/i.test(lead[3]) ? (n === 1 ? 'Óscar' : 'Óscar') : /emmy/i.test(lead[3]) ? (n === 1 ? 'Emmy' : 'Emmy') : /globe/i.test(lead[3]) ? (n === 1 ? 'Globo de Oro' : 'Globos de Oro') : 'BAFTA';
    parts.push((/^won/i.test(lead[1]) ? 'Ganó ' : 'Nominada a ') + n + ' ' + prize);
    rest = rest.slice(lead[0].length);
  }
  const tot = /^(?:(\d+) wins?)?(?:\s*&\s*)?(?:(\d+) nominations?)?\s*total\.?$/i.exec(rest);
  if (tot && (tot[1] || tot[2])) {
    const w = tot[1] ? tot[1] + (tot[1] === '1' ? ' premio' : ' premios') : '';
    const nn = tot[2] ? tot[2] + (tot[2] === '1' ? ' nominación' : ' nominaciones') : '';
    parts.push([w, nn].filter(Boolean).join(' y ') + ' en total');
  } else if (rest) return '';
  return parts.join('. ');
}

function initials(name: string): string {
  const p = name.split(/\s+/).filter(Boolean);
  return ((p[0] || '').charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : '')).toUpperCase();
}

let open = false;

export async function openFicha(): Promise<void> {
  if (open) return;
  const card = await readCard();
  if (!card) return;
  open = true;
  const L = hintSpanish() ? T.es : T.en;
  const scrollBox = h('div', { class: 'etv-ficha-desc', tabindex: 0, attrs: { 'data-etv-scroll': '1', role: 'region', 'aria-label': L.overview } }, h('p', { text: card.description }));
  const facts = h('div', { class: 'etv-ficha-facts' },
    card.year ? h('span', { class: 'etv-ficha-fact', text: card.year }) : null,
    card.runtime ? h('span', { class: 'etv-ficha-fact', text: card.runtime }) : null,
    card.age ? h('span', { class: 'etv-ficha-fact etv-age', text: card.age }) : null,
    card.rating ? h('span', { class: 'etv-ficha-fact etv-ficha-imdb' }, h('b', { text: card.rating }), h('i', { text: 'IMDb' })) : null);
  const genres = card.genres.length ? h('div', { class: 'etv-ficha-genres' }, ...card.genres.slice(0, 8).map((g) => h('span', { class: 'etv-ficha-pill', text: g }))) : null;
  const castBox = h('div', { class: 'etv-ficha-section etv-ficha-cast-sec' });
  const credits = h('div', { class: 'etv-ficha-credits' });
  const fill = () => {
    castBox.textContent = '';
    credits.textContent = '';
    if (card.cast.length) {
      castBox.appendChild(h('div', { class: 'etv-ficha-h', text: L.cast }));
      castBox.appendChild(h('div', { class: 'etv-ficha-cast' }, ...card.cast.slice(0, 12).map((n) => h('div', { class: 'etv-ficha-person' }, h('span', { class: 'etv-ficha-avatar', text: initials(n) }), h('span', { class: 'etv-ficha-pname', text: n })))));
    }
    const row = (label: string, value: string) => { if (value) credits.appendChild(h('div', { class: 'etv-ficha-credit' }, h('div', { class: 'etv-ficha-h', text: label }), h('div', { class: 'etv-ficha-v', text: value }))); };
    row(L.directors, card.directors.slice(0, 4).join(', '));
    row(L.writers, card.writers.slice(0, 4).join(', '));
    const es = L === T.es;
    row(L.country, es ? countryEs(card.country) : card.country);
    row(L.awards, es ? awardsEs(card.awards) : card.awards);
  };
  fill();
  const closeBtn = h('button', { class: 'etv-ficha-close', type: 'button', attrs: { 'aria-label': L.close } }, h('span', { text: '✕' }));
  const hint = h('div', { class: 'etv-ficha-hint', text: L.scroll });
  const el = h('div', { id: 'etv-ficha', attrs: { role: 'dialog', 'aria-label': card.name } },
    card.background ? h('div', { class: 'etv-ficha-bg', style: 'background-image:url("' + card.background.replace(/["\\\n\r]/g, '') + '")' }) : null,
    h('div', { class: 'etv-ficha-shade' }),
    closeBtn,
    h('div', { class: 'etv-ficha-body' },
      card.poster ? h('img', { class: 'etv-ficha-poster', src: card.poster, alt: '' }) : null,
      h('div', { class: 'etv-ficha-main' },
        h('div', { class: 'etv-ficha-head' },
          card.logo ? h('img', { class: 'etv-ficha-logo', src: card.logo, alt: card.name }) : h('div', { class: 'etv-ficha-title', text: card.name }),
          h('div', { class: 'etv-ficha-meta' }, facts, genres)),
        h('div', { class: 'etv-ficha-h etv-ficha-h-top', text: L.overview }),
        scrollBox, hint, castBox, credits)));
  let remove: () => void = () => {};
  const route = location.hash;
  const onRoute = () => { if (location.hash !== route) close(); };
  const close = () => { window.removeEventListener('hashchange', onRoute); remove(); open = false; };
  window.addEventListener('hashchange', onRoute);
  closeBtn.addEventListener('click', close);
  remove = pushOverlay({ id: 'ficha', el, cancel: close, modal: true, initialFocus: scrollBox });
  const fitHint = () => { hint.style.display = scrollBox.scrollHeight > scrollBox.clientHeight + 4 ? '' : 'none'; };
  setTimeout(fitHint, 50);
  const before = card.cast.length + card.directors.length + card.writers.length;
  await enrich(card);
  if (open && (card.country || card.awards || card.cast.length + card.directors.length + card.writers.length !== before)) fill();
}

/** Scroll a focused [data-etv-scroll] box with ▲/▼. True when it scrolled (the key is consumed). */
export function scrollFocusedBox(el: HTMLElement | null, up: boolean): boolean {
  if (!el || !el.hasAttribute('data-etv-scroll')) return false;
  const max = el.scrollHeight - el.clientHeight;
  if (max <= 2) return false;
  if (up ? el.scrollTop <= 0 : el.scrollTop >= max - 1) return false;
  el.scrollTop = Math.max(0, Math.min(max, el.scrollTop + (up ? -1 : 1) * Math.max(60, el.clientHeight * 0.6)));
  return true;
}

// ---- detail page: "See more" always (beta.17b), under the description (or the facts when there is none)
function syncMore(): void {
  const onDetail = /^#\/detail\//.test(location.hash);
  const anchor = onDetail ? document.querySelector<HTMLElement>('.hero-xD2Bo .description-hxlWz') || document.querySelector<HTMLElement>('.hero-xD2Bo .facts-BdLyr') : null;
  let btn = document.getElementById('etv-more-btn');
  if (!anchor) { if (btn) btn.remove(); return; }
  if (btn && btn.previousElementSibling === anchor) return;
  if (btn) btn.remove();
  btn = h('button', { id: 'etv-more-btn', type: 'button', text: hintSpanish() ? T.es.more : T.en.more });
  btn.addEventListener('click', () => { void openFicha(); });
  anchor.insertAdjacentElement('afterend', btn);
}

// ---- beta.21: the detail column must fit without scrolling (an episode adds its still above the title): the description
// keeps at most 6 lines and loses lines, down to 3, until the column's content fits; See more still opens the full text.
let fitKey = '';
function fitHero(): void {
  const d = document.querySelector<HTMLElement>('.hero-xD2Bo .description-hxlWz');
  const col = d && d.closest('.hero-ZcW1c') as HTMLElement | null;
  if (!d || !col) { fitKey = ''; return; }
  const key = location.hash + '|' + innerHeight + '|' + (d.textContent || '').length + '|' + col.childElementCount + '|' + (col.querySelector('.hero-xD2Bo') as HTMLElement).childElementCount;
  if (key === fitKey && col.scrollHeight <= col.clientHeight + 1) return;
  fitKey = key;
  d.style.removeProperty('-webkit-line-clamp');
  for (let lines = 5; lines >= 3 && col.scrollHeight > col.clientHeight + 1; lines--) d.style.setProperty('-webkit-line-clamp', String(lines), 'important');
  if (col.scrollTop && col.scrollHeight <= col.clientHeight + 1) col.scrollTop = 0;
}

// ---- age rating: out of the genre pills, shown as a badge next to the facts (detail page and side panel)
const AGE_SPOTS: Array<[string, string, string]> = [
  ['.hero-xD2Bo', '.pill-dDgpt', '.facts-BdLyr'],
  ['.meta-preview-cxfDT', '.pill-NOEIy', '.facts-eEF3U'],
];
function syncAge(): void {
  for (const [rootSel, pillSel, factsSel] of AGE_SPOTS) {
    const root = document.querySelector(rootSel);
    if (!root) continue;
    let age = '';
    const pills = Array.prototype.slice.call(root.querySelectorAll(pillSel)) as HTMLElement[];
    for (const p of pills) {
      const t = (p.textContent || '').trim();
      const hit = isAge(t);
      if (hit) { if (!age) age = t; if (!p.hasAttribute('data-etv-age')) p.setAttribute('data-etv-age', '1'); }
      else if (p.hasAttribute('data-etv-age')) p.removeAttribute('data-etv-age');
    }
    // a genre row left with only the rating disappears
    const rows = Array.prototype.slice.call(root.querySelectorAll('[class*="links-"]')) as HTMLElement[];
    for (const r of rows) {
      const ps = r.querySelectorAll(pillSel);
      const only = ps.length > 0 && r.querySelectorAll(pillSel + '[data-etv-age]').length === ps.length;
      if (only !== r.hasAttribute('data-etv-age-row')) { if (only) r.setAttribute('data-etv-age-row', '1'); else r.removeAttribute('data-etv-age-row'); }
    }
    const facts = root.querySelector(factsSel);
    let badge = root.querySelector<HTMLElement>('.etv-age-badge');
    if (!age || !facts) { if (badge) badge.remove(); continue; }
    if (badge && badge.parentElement === facts && badge.textContent === age) continue;
    if (badge) badge.remove();
    badge = h('span', { class: 'etv-age etv-age-badge', text: age });
    facts.appendChild(badge);
  }
}

export function installFicha(): void {
  let t: number | null = null;
  new MutationObserver(() => {
    if (t !== null) return;
    t = window.setTimeout(() => { t = null; syncMore(); syncRelatedButton(); syncAge(); fitHero(); }, 200);
  }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('resize', () => { syncMore(); fitKey = ''; fitHero(); });
  // the logo and the episode still load after the text: refit when an image in the column finishes
  document.addEventListener('load', (e) => {
    const el = e.target as Element | null;
    if (el && el.tagName === 'IMG' && el.closest && el.closest('.hero-ZcW1c')) { fitKey = ''; fitHero(); }
  }, true);
  // a click on the (cut) description opens the card too
  document.addEventListener('click', (e) => {
    const d = (e.target as Element | null) && (e.target as Element).closest ? (e.target as Element).closest('.hero-xD2Bo .description-hxlWz') : null;
    if (d) void openFicha();
  }, true);
}
