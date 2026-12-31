import { parseFrequency, socialName, streamHost, type SiteLang, type StationDetails } from '../shared/station.ts';
import { html, type Html } from './html.ts';
import { ORIGIN, REPO, SITE_NAME, localPath, type Page } from './layout.ts';
import { genreText, pageText } from './text.ts';

/** A page about fewer stations than this says nothing more than theirs. */
const MIN_INDEXED = 2;

export type Station = StationDetails & { slug: string };

const slugPath = (s: Station) => `/station/${s.slug}`;
const countryPath = (code: string) => `/country/${code}`;
const genrePath = (genre: string) => `/genre/${genre}`;

export function countryName(lang: SiteLang, code: string): string {
  return code === 'int' ? pageText(lang)('international') : new Intl.DisplayNames([lang], { type: 'region' }).of(code.toUpperCase())!;
}

export function languageName(lang: SiteLang, code: string): string {
  const name = new Intl.DisplayNames([lang], { type: 'language' }).of(code)!;
  return name[0]!.toUpperCase() + name.slice(1);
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
const place = (lang: SiteLang, s: Station) => [s.city, countryName(lang, s.country)].filter(Boolean).join(', ');

/** The logo, or the first letter for a station without one. */
const cover = (s: Station, size: number, alt = '', lazy = true): Html =>
  s.cover
    ? html`<img class="cover" src="/v1/${s.cover}" alt="${alt}" width="${size}" height="${size}"${lazy && html` loading="lazy"`}>`
    : html`<span class="cover letter" aria-hidden="true">${[...s.name.toUpperCase()][0]}</span>`;

/** Without JavaScript this opens the stream itself, which browsers can play. */
const playLink = (lang: SiteLang, s: Station, className: string, label: Html | null): Html =>
  html`<a class="${className}" href="${s.streamUrl}" rel="nofollow noopener" data-play="${s.slug}" data-name="${s.name}" data-cover="${s.cover}" data-page="${localPath(lang, slugPath(s))}"${!label && html` aria-label="${pageText(lang)('play', { name: s.name })}"`}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>${label}</a>`;

function table(lang: SiteLang, list: Station[], opts: { hidePlace?: boolean } = {}): Html {
  const t = pageText(lang);
  const genreLinks = (s: Station) => s.genres.map((g, i) => html`${i > 0 && ', '}<a href="${localPath(lang, genrePath(g))}">${genreText(lang, g)}</a>`);
  return html`<table class="stations">
<thead><tr><th scope="col">${t('colStation')}</th><th scope="col">${opts.hidePlace ? t('city') : t('colPlace')}</th><th scope="col">${t('colGenres')}</th><th scope="col">${t('colFounded')}</th></tr></thead>
<tbody>
${list.map(
  (s) => html`<tr data-station="${[s.name, place(lang, s), ...s.genres.map((g) => genreText(lang, g))].join(' ')}"><th scope="row">${playLink(lang, s, 'play', null)}${cover(s, 40)}<a class="name" href="${localPath(lang, slugPath(s))}">${s.name}</a></th><td>${opts.hidePlace ? s.city : place(lang, s)}</td><td>${genreLinks(s)}</td><td>${s.founded}</td></tr>
`,
)}</tbody>
</table>`;
}

function groupBy(stations: Station[], keys: (s: Station) => string[]): Map<string, Station[]> {
  const groups = new Map<string, Station[]>();
  for (const s of stations) for (const k of keys(s)) groups.set(k, [...(groups.get(k) ?? []), s]);
  return groups;
}

export const countriesOf = (stations: Station[]) => groupBy(stations, (s) => [s.country]);
export const genresOf = (stations: Station[]) => groupBy(stations, (s) => s.genres);

/** The countries, or the genres, as a list of links with their size. */
function index(lang: SiteLang, id: string, title: string, groups: Map<string, Station[]>, name: (k: string) => string, path: (k: string) => string): Html | false {
  if (!groups.size) return false;
  const entries = [...groups].map(([k, list]) => ({ name: name(k), path: path(k), n: list.length })).sort((a, b) => a.name.localeCompare(b.name, lang));
  return html`<nav class="index" aria-labelledby="${id}"><h2 id="${id}">${title}</h2>
<ul>${entries.map((e) => html`<li><a href="${localPath(lang, e.path)}">${e.name}</a> <span>${e.n}</span></li>`)}</ul></nav>`;
}

const indexes = (lang: SiteLang, stations: Station[]) => html`<div class="indexes">
${index(lang, 'countries', pageText(lang)('countries'), countriesOf(stations), (c) => countryName(lang, c), countryPath)}
${index(lang, 'genres', pageText(lang)('genres'), genresOf(stations), (g) => genreText(lang, g), genrePath)}
</div>`;

const itemList = (lang: SiteLang, list: Station[]) => ({
  '@type': 'ItemList',
  numberOfItems: list.length,
  itemListElement: list.map((s, i) => ({ '@type': 'ListItem', position: i + 1, name: s.name, url: ORIGIN + localPath(lang, slugPath(s)) })),
});

export function homePage(lang: SiteLang, stations: Station[]): Page {
  const t = pageText(lang);
  const list = stations.toSorted(byName);
  const n = stations.length;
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
    main: html`<header class="intro"><h1>${t('homeH1')}</h1>
<p>${t('homeIntro', { n })}</p></header>
<div class="browse">
${indexes(lang, stations)}
<section aria-labelledby="all"><h2 id="all">${t('allStations')} <span class="n" id="found" role="status">${n}</span></h2>
${table(lang, list)}
<p class="none" id="none" hidden>${t('noMatch')} <a href="${localPath(lang, '/contribute')}">${t('add')}</a></p>
</section>
</div>`,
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
    main: html`<header class="intro"><h1>${name}</h1>
<p>${count(lang, list.length)}</p></header>
${table(lang, sorted, opts)}`,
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
  // A description in the other language is better than none, and says so.
  const textLang = s.description?.[lang] ? lang : lang === 'en' ? 'fr' : 'en';
  const text = s.description?.[textLang];
  const frequencies = (s.frequencies ?? []).map((f) => parseFrequency(f)!);
  const genres = s.genres.map((g) => genreText(lang, g));
  const wikis = Object.entries(s.wikipedia ?? {});
  const link = (href: string, label: string, hreflang?: string) => html`<a href="${href}" rel="noopener"${hreflang && html` hreflang="${hreflang}"`}>${label}</a>`;
  const fact = (label: string, value: Html | string | number | undefined | false) => value !== undefined && value !== false && value !== '' && html`<div><dt>${label}</dt><dd>${value}</dd></div>`;
  const joined = (items: Html[]) => items.length > 0 && html`${items.map((x, i) => html`${i > 0 && ', '}${x}`)}`;

  const metaFacts = [place(lang, s), ...genres, s.owner, s.founded && `${t('founded').toLowerCase()} ${s.founded}`].filter(Boolean).join(', ');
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
    html`<section class="related" aria-labelledby="${id}"><h2 id="${id}">${title}</h2>
<ul>${list.slice(0, 6).map((o) => html`<li><a href="${localPath(lang, slugPath(o))}">${cover(o, 40)}<span>${o.name}</span></a></li>`)}${more && html`<li class="more"><a href="${localPath(lang, more.path)}">${more.name}</a></li>`}</ul></section>`;

  const sameAs = [...wikis.map(([, u]) => u), ...(s.wikidata ? [`https://www.wikidata.org/wiki/${s.wikidata}`] : []), ...(s.social ?? [])];
  return {
    path,
    title: s.country === 'int' ? t('stationTitleInt', { name: s.name }) : t('stationTitle', { name: s.name, country }),
    description,
    updated: s.updated,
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
        ...(text && textLang === lang && { description: text }),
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
    main: html`<article>
<header class="station-head">
${cover(s, 88, t('logoOf', { name: s.name }), false)}
<div><h1>${s.name}</h1>
<p>${[place(lang, s), ...genres].join(' · ')}</p></div>
<div class="actions">${playLink(lang, s, 'button primary', html`<span>${t('listen')}</span>`)}${s.homepageUrl && html`<a class="button" href="${s.homepageUrl}" rel="noopener">${t('visit')}</a>`}</div>
</header>
<div class="columns">
<aside class="facts" aria-labelledby="facts"><h2 id="facts">${t('facts')}</h2>
<dl>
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
</aside>
<div class="body">
<section aria-labelledby="about"><h2 id="about">${t('about')}</h2>
${text ? html`<p${textLang !== lang && html` lang="${textLang}"`}>${text}</p>` : html`<p class="muted">${t('noText')} <a href="${editPath}">${t('writeIt')}</a></p>`}
</section>
${frequencies.length > 0 && html`<section aria-labelledby="frequencies"><h2 id="frequencies">${t('frequencies')}</h2>
<table class="freq"><thead><tr><th scope="col">${t('freqArea')}</th><th scope="col">${t('freqValue')}</th></tr></thead><tbody>${frequencies.map((f) => html`<tr><td>${f.area || country}</td><td>${f.value} ${f.band}</td></tr>`)}</tbody></table></section>`}
${related('same-genre', t('sameGenre'), sameGenre)}
${related('same-country', t('sameCountry'), sameCountry, { path: countryPath(s.country), name: `${country} (${others.filter((o) => o.country === s.country).length + 1})` })}
${s.sources && html`<section class="sources" aria-labelledby="sources"><h2 id="sources">${t('sources')}</h2>
<ul>${s.sources.map((u) => html`<li><a href="${u}" rel="noopener">${host(u)}${decodeURI(new URL(u).pathname).replace(/\/$/, '')}</a></li>`)}</ul></section>`}
</div>
</div>
<footer class="page-foot">
<a class="button" href="${editPath}">${t('edit')}</a>
<p>${s.updated && html`${t('updated')} <time datetime="${s.updated}">${new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(s.updated))}</time>. `}<a href="${REPO}/commits/main/stations/${s.country}/${s.slug}.json">${t('history')}</a></p>
</footer>
</article>`,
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
<p>${t('404Text')}</p></header>
${indexes(lang, stations)}`,
  };
}
