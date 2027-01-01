import { parseFrequency, socialName, streamHost, type ByLang, type Frequency, type StationDetails } from '../shared/station.ts';
import { html, type Html } from './html.ts';
import type { SiteLang } from './lang/index.ts';
import { ORIGIN, REPO, SITE_NAME, localPath, type Page } from './layout.ts';
import { genreText, localeOf, pageText, typeText } from './texts.ts';

/** A page about fewer stations than this says nothing more than theirs. */
const MIN_INDEXED = 2;

export type Station = StationDetails & {
  slug: string;
  /** Classes of the tile of its logo: its tone, and how the logo sits on it. */
  look: string;
};

const slugPath = (s: Station) => `/station/${s.slug}`;
const countryPath = (code: string) => `/country/${code}`;
const genrePath = (genre: string) => `/genre/${genre}`;

export function countryName(lang: SiteLang, code: string): string {
  return code === 'int' ? pageText(lang)('international') : new Intl.DisplayNames([localeOf(lang)], { type: 'region' }).of(code.toUpperCase())!;
}

export function languageName(lang: SiteLang, code: string): string {
  const name = new Intl.DisplayNames([localeOf(lang)], { type: 'language' }).of(code)!;
  return name[0]!.toUpperCase() + name.slice(1);
}

/** The text in the language of the page, else in English, else in any. */
export function textIn(lang: string, texts: ByLang = {}): { lang: string; text: string } | undefined {
  const found = [lang, 'en', ...Object.keys(texts)].find((l) => texts[l]);
  return found ? { lang: found, text: texts[found]! } : undefined;
}

/** Cuts at a word, for a meta description. */
export function shorten(text: string, max = 158): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 3);
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[\s,;:.]+$/, '')}...`;
}

const count = (lang: SiteLang, n: number) => (n === 1 ? pageText(lang)('station1') : pageText(lang)('stationN', { n }));
const latest = (list: Station[]) => list.map((s) => s.updated).sort().at(-1) ?? '';
const byName = (a: Station, b: Station) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
const place = (lang: SiteLang, s: Station) => [s.city, (s.country !== 'int' || !s.city) && countryName(lang, s.country)].filter(Boolean).join(', ');

/** Place and genres. */
export const subtitle = (lang: SiteLang, s: Station) => [place(lang, s), ...s.genres.map((g) => genreText(lang, g))].join(' · ');
export const stationPath = (lang: SiteLang, s: Station) => localPath(lang, slugPath(s));

/**
 * The logo on a tile of its own color. Logos are small squares: they keep their
 * size, and the tile grows. site.ts builds the same for the player.
 */
const tile = (s: Station, opts: { alt?: string; eager?: boolean } = {}): Html =>
  html`<span class="tile ${s.look}">${
    s.cover
      ? html`<img src="/v1/${s.cover}" alt="${opts.alt ?? ''}" width="64" height="64"${!opts.eager && html` loading="lazy"`}>`
      : html`<b aria-hidden="true">${[...s.name.toUpperCase()][0]}</b>`
  }${s.look.includes('tiny') && html`<b aria-hidden="true">${s.name}</b>`}</span>`;

/** The logo blown up and blurred: the light of the header. */
const art = (s: Station): Html => html`<div class="art ${s.look}" aria-hidden="true">${s.cover && html`<img src="/v1/${s.cover}" alt="" width="64" height="64">`}</div>`;

const PLAY = html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>`;

/** Without JavaScript this opens the stream itself, which browsers can play. */
const playLink = (lang: SiteLang, s: Station, className: string, label?: Html): Html =>
  html`<a class="${className}" href="${s.streamUrl}" rel="nofollow noopener" data-play="${s.slug}"${!label && html` aria-label="${pageText(lang)('play', { name: s.name })}"`}>${PLAY}${label}</a>`;

/** Stations as thumbnails. site.ts builds the same for the results of a search. */
const thumbs = (lang: SiteLang, list: Station[], sub = (s: Station) => place(lang, s)): Html => {
  return html`<ul class="thumbs">${list.map(
    (s) => html`
<li class="thumb">${tile(s)}<a class="name" href="${stationPath(lang, s)}">${s.name}</a><small>${sub(s)}</small>${playLink(lang, s, 'play')}</li>`,
  )}
</ul>`;
};

function groupBy(stations: Station[], keys: (s: Station) => string[]): Map<string, Station[]> {
  const groups = new Map<string, Station[]>();
  for (const s of stations) for (const k of keys(s)) groups.set(k, [...(groups.get(k) ?? []), s]);
  return groups;
}

export const countriesOf = (stations: Station[]) => groupBy(stations, (s) => [s.country]);
export const genresOf = (stations: Station[]) => groupBy(stations, (s) => s.genres);

/** More pills than this hide the others behind a button: the largest stay. */
const MAX_PILLS = 30;

/** The genres, or the countries, as pills with their size. */
function pills(lang: SiteLang, title: string, groups: Map<string, Station[]>, name: (k: string) => string, path: (k: string) => string): Html | false {
  if (!groups.size) return false;
  const entries = [...groups].map(([k, list]) => ({ name: name(k), path: path(k), n: list.length })).sort((a, b) => b.n - a.n);
  const list = (some: typeof entries) =>
    html`<ul>${some.toSorted((a, b) => a.name.localeCompare(b.name, localeOf(lang))).map((e) => html`<li><a href="${localPath(lang, e.path)}">${e.name} <small>${e.n}</small></a></li>`)}</ul>`;
  const rest = entries.slice(MAX_PILLS);
  return html`<nav class="pills" aria-label="${title}"><h2>${title}</h2>
<div>${list(entries.slice(0, MAX_PILLS))}${rest.length > 0 && html`<details><summary>${pageText(lang)('seeAll')} <small>${entries.length}</small></summary>${list(rest)}</details>`}</div></nav>`;
}

const allPills = (lang: SiteLang, stations: Station[]) => html`<div class="browse">
${pills(lang, pageText(lang)('genres'), genresOf(stations), (g) => genreText(lang, g), genrePath)}
${pills(lang, pageText(lang)('countries'), countriesOf(stations), (c) => countryName(lang, c), countryPath)}
</div>`;

/** One station per genre to start with, picked by hand: they are well known and their streams answer. */
const STARTERS: Record<string, string> = {
  eclectic: 'fip', news: 'bbc-ws', hits: 'los40', classical: 'classicfm', pop: 'cadenadial',
  jazz: 'fipjazz', talk: 'lbc', rock: 'fiprock', electronic: 'radiofg', ambient: 'somafm-groovesalad',
};

/** Columns of the widest grid of thumbnails. */
const COLUMNS = 8;
/** The home page shows the largest countries. The others are a pill, or a search, away. */
const MAX_COUNTRIES = 16;

/** Largest countries first, then the smaller ones that fit next to each other. */
function inRows(groups: Map<string, Station[]>): [string, Station[]][] {
  const left = [...groups].sort((a, b) => b[1].length - a[1].length).slice(0, MAX_COUNTRIES);
  const sorted: [string, Station[]][] = [];
  while (left.length) {
    let room = COLUMNS;
    for (let i; (i = left.findIndex(([, list]) => Math.min(list.length, COLUMNS) <= room)) >= 0; ) {
      const [group] = left.splice(i, 1);
      sorted.push(group!);
      room -= Math.min(group![1].length, COLUMNS);
    }
  }
  return sorted;
}

const itemList = (lang: SiteLang, list: Station[]) => ({
  '@type': 'ItemList',
  numberOfItems: list.length,
  itemListElement: list.map((s, i) => ({ '@type': 'ListItem', position: i + 1, name: s.name, url: ORIGIN + localPath(lang, slugPath(s)) })),
});

export function homePage(lang: SiteLang, stations: Station[]): Page {
  const t = pageText(lang);
  const n = stations.length;
  const groups = countriesOf(stations);
  // A station may leave the directory, or change genre.
  const starters = Object.entries(STARTERS).flatMap(([genre, slug]) => stations.filter((s) => s.slug === slug && s.genres.includes(genre)).map((station) => ({ genre, station })));
  const first = starters[0]?.station ?? stations[0]!;
  const max = COLUMNS * 2;
  return {
    path: '/',
    title: t('homeTitle'),
    description: t('homeDescription', { n }),
    updated: latest(stations),
    graph: [
      {
        '@type': 'WebSite',
        '@id': `${ORIGIN}/#website`,
        name: SITE_NAME,
        description: t('tagline'),
        url: ORIGIN + localPath(lang, '/'),
        inLanguage: lang,
        publisher: { '@type': 'Organization', name: 'Immerle', url: 'https://immerle.com/', logo: 'https://immerle.com/img/logo-512.png' },
      },
    ],
    main: html`<header class="intro"><p class="kicker">${count(lang, n)}, ${t('countriesN', { n: [...groups.keys()].filter((c) => c !== 'int').length })}</p>
<h1>${t('homeH1')}</h1></header>
<div class="hero">
<section class="deck" id="deck" aria-label="${t('player')}">
<div class="light">${art(first)}</div>
<div class="deck-now">${tile(first, { eager: true })}
<div><p class="kicker" data-status role="status">${t('idle')}</p>
<p class="deck-name"><a href="${stationPath(lang, first)}" data-name>${first.name}</a></p>
<p class="deck-sub" data-sub>${subtitle(lang, first)}</p></div></div>
<div class="deck-keys"><button type="button" class="ghost needs-js" data-step="-1" aria-label="${t('previous')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 6h2v12H7zm3.5 6L18 18V6z"/></svg></button>
${playLink(lang, first, 'play')}
<button type="button" class="ghost needs-js" data-step="1" aria-label="${t('next')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6h2v12h-2zM6 18l7.5-6L6 6z"/></svg></button>
<div class="dial needs-js"><input type="range" min="0" max="${n - 1}" step="1" value="0" aria-label="${t('dial')}"><div class="bands" aria-hidden="true"></div></div></div>
</section>
<section class="starters" aria-labelledby="starters"><h2 id="starters">${t('onePerGenre')}</h2>
<ul>${starters.map(
      ({ genre, station: s }) => html`
<li data-row="${s.slug}">${tile(s)}<p><a href="${stationPath(lang, s)}">${s.name}</a><small>${genreText(lang, genre)}</small></p>${playLink(lang, s, 'play')}</li>`,
    )}
</ul></section>
</div>
${allPills(lang, stations)}
<h2 class="sr" id="all">${t('allStations')}</h2>
<p class="found" id="found" role="status" hidden></p>
<ul class="thumbs" id="results" hidden></ul>
<div class="groups">
${inRows(groups).map(
  ([code, list]) => html`<section class="group w${Math.min(list.length, COLUMNS)}" aria-labelledby="c-${code}"><div class="head"><h2 id="c-${code}">${countryName(lang, code)} <small>${list.length}</small></h2>${list.length > max && html`<a href="${localPath(lang, countryPath(code))}">${t('seeAll')}<span class="sr"> ${countryName(lang, code)}</span></a>`}</div>
${thumbs(lang, list.slice(0, max), (s) => s.genres.map((g) => genreText(lang, g)).join(', '))}</section>
`,
)}</div>
<p class="none" id="none" hidden>${t('noMatch')} <a href="${localPath(lang, '/contribute')}">${t('add')}</a></p>
<section class="card open"><p>${t('homeIntro', { n })}</p><a class="button primary" href="${localPath(lang, '/contribute')}">${t('add')}</a></section>`,
  };
}

function listPage(lang: SiteLang, path: string, name: string, list: Station[], description: string, opts: { hidePlace?: boolean; about?: object } = {}): Page {
  const t = pageText(lang);
  const sorted = list.toSorted(byName);
  const title = t('listTitle', { name, count: count(lang, list.length) });
  return {
    path,
    title,
    description,
    updated: latest(list),
    noindex: list.length < MIN_INDEXED,
    crumbs: [{ name, path }],
    graph: [{ '@type': 'CollectionPage', name: title, url: ORIGIN + localPath(lang, path), inLanguage: lang, ...(opts.about && { about: opts.about }), mainEntity: itemList(lang, sorted) }],
    main: html`${thumbs(lang, sorted, (s) => (opts.hidePlace ? s.genres.map((g) => genreText(lang, g)).join(', ') || (s.city ?? '') : place(lang, s)))}`,
    head: (crumbs) => html`<header class="bb list"><div class="light">${art(sorted[0]!)}</div><div class="wrap">
<div class="bb-text">${crumbs}<h1>${name}</h1><p class="kicker">${count(lang, list.length)}</p></div>
<div class="fan" aria-hidden="true">${sorted.filter((s) => s.cover).slice(0, 3).map((s) => tile(s, { eager: true }))}</div>
</div></header>`,
  };
}

const someNames = (list: Station[]) => list.toSorted(byName).slice(0, 4).map((s) => s.name).join(', ');

export function countryPage(lang: SiteLang, code: string, list: Station[]): Page {
  const name = countryName(lang, code);
  const key = code === 'int' ? 'internationalDescription' : 'countryDescription';
  const description = pageText(lang)(key, { count: count(lang, list.length), name, names: someNames(list) });
  return listPage(lang, countryPath(code), name, list, description, { hidePlace: code !== 'int', ...(code !== 'int' && { about: { '@type': 'Country', name } }) });
}

export function genrePage(lang: SiteLang, genre: string, list: Station[]): Page {
  const name = genreText(lang, genre);
  return listPage(lang, genrePath(genre), name, list, pageText(lang)('genreDescription', { count: count(lang, list.length), name, names: someNames(list) }));
}

const host = (url: string) => new URL(url).hostname.replace(/^www\./, '');

export function stationPage(lang: SiteLang, s: Station, stations: Station[]): Page {
  const t = pageText(lang);
  const country = countryName(lang, s.country);
  const path = slugPath(s);
  const url = ORIGIN + localPath(lang, path);
  const editPath = `${localPath(lang, '/contribute')}?id=${encodeURIComponent(s.id)}`;
  const about = textIn(lang, s.description);
  const frequencies = (s.frequencies ?? []).map((f) => parseFrequency(f)!);
  const frequencyValue = (f: Frequency) => (f.band === 'DAB+' ? f.value : Number(f.value).toLocaleString(localeOf(lang), { useGrouping: false }));
  const genres = s.genres.map((g) => genreText(lang, g));
  const wikis = Object.entries(s.wikipedia ?? {});
  const link = (href: string, label: string, hreflang?: string) => html`<a href="${href}" rel="noopener"${hreflang && html` hreflang="${hreflang}"`}>${label}</a>`;
  const fact = (label: string, value: Html | string | number | undefined | false) => value !== undefined && value !== false && value !== '' && html`<div><dt>${label}</dt><dd>${value}</dd></div>`;
  const joined = (items: Html[]) => items.length > 0 && html`${items.map((x, i) => html`${i > 0 && ', '}${x}`)}`;

  const metaFacts = [s.type && typeText(lang, s.type), place(lang, s), ...genres, s.owner, s.founded && t('since', { year: s.founded }).toLowerCase()].filter(Boolean).join(', ');
  const description = shorten(s.description?.[lang] ?? t('stationMeta', { name: s.name, facts: metaFacts }));

  const others = stations.filter((o) => o !== s);
  const sameGenre = others
    .map((o) => ({ o, shared: o.genres.filter((g) => s.genres.includes(g)).length }))
    .filter((x) => x.shared > 0)
    .sort((a, b) => b.shared - a.shared || byName(a.o, b.o))
    .map((x) => x.o)
    .slice(0, 6);
  const sameCountry = others.filter((o) => o.country === s.country && !sameGenre.includes(o)).toSorted(byName);
  const related = (id: string, title: string, list: Station[], more?: { path: string; name: string }) =>
    list.length > 0 &&
    html`<section aria-labelledby="${id}"><div class="head"><h2 id="${id}">${title}</h2>${more && html`<a href="${localPath(lang, more.path)}">${more.name}</a>`}</div>
${thumbs(lang, list.slice(0, 5))}</section>`;

  const sameAs = [...wikis.map(([, u]) => u), ...(s.wikidata ? [`https://www.wikidata.org/wiki/${s.wikidata}`] : []), ...(s.social ?? [])];
  return {
    path,
    title: s.country === 'int' ? t('stationTitleInt', { name: s.name }) : t('stationTitle', { name: s.name, country }),
    description,
    updated: s.updated,
    // Without a text, thousands of these pages would only differ by a name.
    noindex: !s.description,
    crumbs: [{ name: country, path: countryPath(s.country) }, { name: s.name, path }],
    graph: [
      {
        '@type': 'WebPage',
        '@id': url,
        url,
        name: s.name,
        inLanguage: lang,
        isPartOf: { '@id': `${ORIGIN}/#website` },
        ...(s.updated && { dateModified: s.updated }),
        mainEntity: { '@id': `${ORIGIN}${path}#station` },
      },
      {
        '@type': 'BroadcastService',
        '@id': `${ORIGIN}${path}#station`,
        name: s.name,
        broadcastDisplayName: s.name,
        ...(about?.lang === lang && { description: about.text }),
        ...(s.homepageUrl && { url: s.homepageUrl }),
        ...(s.cover && { logo: `${ORIGIN}/v1/${s.cover}` }),
        ...(s.languages && { inLanguage: s.languages }),
        ...(s.country !== 'int' && { areaServed: { '@type': 'Country', name: country } }),
        ...(s.owner && { broadcaster: { '@type': 'Organization', name: s.owner } }),
        ...(frequencies.length > 0 && {
          broadcastFrequency: frequencies.map((f) => ({
            '@type': 'BroadcastFrequencySpecification',
            broadcastFrequencyValue: f.band === 'DAB+' ? f.value : Number(f.value),
            broadcastSignalModulation: f.band,
          })),
        }),
        ...(sameAs.length > 0 && { sameAs }),
        potentialAction: { '@type': 'ListenAction', target: s.streamUrl },
      },
    ],
    head: (crumbs) => html`<header class="bb"><div class="light">${art(s)}</div><div class="wrap">
<div class="bb-text">${crumbs}<h1${s.name.length > 18 && html` class="long"`}>${s.name}</h1>
<ul class="bb-meta"><li>${place(lang, s)}</li>${s.type && html`<li>${typeText(lang, s.type)}</li>`}${s.genres.map((g) => html`<li><a href="${localPath(lang, genrePath(g))}">${genreText(lang, g)}</a></li>`)}${s.founded && html`<li>${t('since', { year: s.founded })}</li>`}</ul>
${about ? html`<p class="bb-lead"${about.lang !== lang && html` lang="${about.lang}" dir="auto"`}>${about.text}</p>` : html`<p class="bb-lead">${t('noText')} <a href="${editPath}">${t('writeIt')}</a></p>`}
<div class="actions">${playLink(lang, s, 'button primary', html`<span>${t('listen')}</span>`)}<a class="button" href="${editPath}">${t('edit')}</a>${s.homepageUrl && html`<a class="button" href="${s.homepageUrl}" rel="noopener">${t('visit')}</a>`}</div></div>
<div class="bb-aside ${s.look}">${tile(s, { alt: t('logoOf', { name: s.name }), eager: true })}</div>
</div></header>`,
    main: html`<div class="columns">
<div class="body">
${frequencies.length > 0 && html`<section aria-labelledby="frequencies"><h2 id="frequencies">${t('frequencies')}</h2>
<table class="freq"><thead><tr><th scope="col">${t('freqArea')}</th><th scope="col">${t('freqValue')}</th></tr></thead><tbody>${frequencies.map((f) => html`<tr><td>${f.area || country}</td><td>${frequencyValue(f)} ${f.band}</td></tr>`)}</tbody></table></section>`}
${related('same-genre', t('sameGenre'), sameGenre, s.genres[0] ? { path: genrePath(s.genres[0]), name: t('seeAll') } : undefined)}
${related('same-country', t('sameCountry'), sameCountry, { path: countryPath(s.country), name: t('seeAll') })}
${s.sources && html`<section class="sources" aria-labelledby="sources"><h2 id="sources">${t('sources')}</h2>
<ul>${s.sources.map((u) => html`<li><a href="${u}" rel="noopener">${host(u)}${decodeURI(new URL(u).pathname).replace(/\/$/, '')}</a></li>`)}</ul></section>`}
</div>
<aside class="facts" aria-labelledby="facts"><h2 id="facts">${t('facts')}</h2>
<dl>
${fact(t('type'), s.type && typeText(lang, s.type))}
${fact(t('country'), html`<a href="${localPath(lang, countryPath(s.country))}">${country}</a>`)}
${fact(t('city'), s.city)}
${fact(t('language'), s.languages?.map((l) => languageName(lang, l)).join(', '))}
${fact(t('genre'), joined(s.genres.map((g) => html`<a href="${localPath(lang, genrePath(g))}">${genreText(lang, g)}</a>`)))}
${fact(t('founded'), s.founded)}
${fact(t('owner'), s.owner)}
${fact(t('website'), s.homepageUrl && link(s.homepageUrl, host(s.homepageUrl)))}
${fact(t('wikipedia'), joined(wikis.map(([l, u]) => link(u, languageName(lang, l), l))))}
${fact('Wikidata', s.wikidata && link(`https://www.wikidata.org/wiki/${s.wikidata}`, s.wikidata))}
${fact(t('elsewhere'), joined((s.social ?? []).map((u) => link(u, socialName(u)!))))}
${fact(t('stream'), link(s.streamUrl, streamHost(s.streamUrl)))}
</dl>
<p class="help">${s.updated && html`${t('updated')} <time datetime="${s.updated}">${new Intl.DateTimeFormat(localeOf(lang), { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(s.updated))}</time>. `}<a href="${REPO}/commits/main/stations/${s.country}/${s.slug}.json">${t('history')}</a></p>
</aside>
</div>`,
  };
}

export function notFoundPage(lang: SiteLang, stations: Station[]): Page {
  const t = pageText(lang);
  return {
    path: '/404',
    title: t('404Title'),
    description: t('404Text'),
    noindex: true,
    main: html`<header class="intro"><h1>${t('404H1')}</h1>
<p class="lede">${t('404Text')}</p></header>
${allPills(lang, stations)}`,
  };
}
