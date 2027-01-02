// Writes in dist/ everything that is not a script or a style: the pages in each
// language, the sitemap, and /v1/. The /v1/ format is read by Immerle servers in
// the wild: add fields, never change or remove one.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname } from 'node:path';
import { contributePage } from '../pages/contribute.ts';
import { countriesOf, countryPage, genresOf, genrePage, homePage, notFoundPage, stationPage, stationPath, subtitle, type Station } from '../pages/directory.ts';
import { LANGS, SITE_LANGS, type SiteLang } from '../pages/lang/index.ts';
import { ORIGIN, layout, localPath, type Assets, type Page } from '../pages/layout.ts';
import type { PublishedStation, StationDetails } from '../shared/station.ts';
import { catalogueShards, countryCounts } from './catalogue.ts';
import { loadOrExit } from './data.ts';
import { NEUTRAL, lookOf } from './looks.ts';

const root = new URL('..', import.meta.url).pathname;
const dist = `${root}dist/`;

function write(path: string, content: string): void {
  mkdirSync(dirname(dist + path), { recursive: true });
  writeFileSync(dist + path, content);
}

/** Date of the last commit of each file. Empty in a shallow clone, where git would lie. */
function commitDates(): Map<string, string> {
  const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
  const dates = new Map<string, string>();
  if (git('rev-parse', '--is-shallow-repository').trim() === 'true') return dates;
  let date = '';
  for (const line of git('-c', 'core.quotePath=off', 'log', '--format=%x00%cs', '--name-only', '--', 'stations').split('\n')) {
    if (line.startsWith('\0')) date = line.slice(1);
    else if (line && !dates.has(line)) dates.set(line, date);
  }
  return dates;
}

const dates = commitDates();
let looks = `.look-neutral{--tone:${NEUTRAL}}\n`;
const stations = await Promise.all(loadOrExit().map(async (s) => {
  const base = `stations/${s.country}/${s.slug}`;
  const updated = [`${base}.json`, `${base}.${s.cover.split('.').at(-1)}`].map((f) => dates.get(f) ?? '').sort().at(-1)!;
  if (!s.cover) return { ...s, updated, coverBackground: undefined, look: 'look-neutral letter', css: '' };
  const { tone, tile, kind, tiny } = await lookOf(s.coverFile);
  return { ...s, updated, ...(kind === 'plate' && { coverBackground: 'light' as const }), look: `look-${s.slug} ${kind}${tiny ? ' tiny' : ''}`, css: `.look-${s.slug}{--tone:${tone}${tile ? `;--tile:${tile}` : ''}}\n` };
}));
// In a file of its own: the CSP allows no inline style.
for (const s of stations) looks += s.css;

// Data.
mkdirSync(`${dist}v1/covers`, { recursive: true });
for (const s of stations) if (s.cover) copyFileSync(s.coverFile, `${dist}v1/${s.cover}`);
const published = stations.map(({ id, name, streamUrl, homepageUrl, country, genres, languages, cover, coverBackground }): PublishedStation => ({ id, name, streamUrl, homepageUrl, country, genres, languages, cover, coverBackground }));
write('v1/stations.json', `${JSON.stringify({ version: 1, stations: published })}\n`);
write('v1/countries.json', `${JSON.stringify(countryCounts(published))}\n`);
// For the search database, which the Worker fills from these files.
const shards = catalogueShards(published, JSON.parse(readFileSync(`${root}popularity.json`, 'utf8')));
shards.forEach(({ hash, content }, i) => write(`catalogue/${i}.${hash}.json`, content));
write('catalogue/manifest.json', JSON.stringify(shards.map((s) => s.hash)));
for (const { slug, order: _order, coverFile: _coverFile, look: _look, css: _css, ...details } of stations) write(`v1/stations/${slug}.json`, `${JSON.stringify(details satisfies StationDetails)}\n`);

// Pages.
const manifest: Record<string, { file: string; css?: string[]; assets?: string[] }> = JSON.parse(readFileSync(`${dist}.vite/manifest.json`, 'utf8'));
rmSync(`${dist}.vite`, { recursive: true });
const site = manifest['src/site.ts']!;
/** Named after its content, so that it can be cached for good. */
function writeAsset(name: string, ext: string, content: string): string {
  const path = `assets/${name}-${createHash('sha256').update(content).digest('hex').slice(0, 8)}.${ext}`;
  write(path, content);
  return `/${path}`;
}
const tuner = (lang: SiteLang) =>
  writeAsset(`stations-${lang}`, 'json', JSON.stringify(stations.map((s: Station) => ({ slug: s.slug, name: s.name, cover: s.cover, url: s.streamUrl, page: stationPath(lang, s), sub: subtitle(lang, s), country: s.country, look: s.look }))));
const byLang = (value: (lang: SiteLang) => string) => Object.fromEntries(SITE_LANGS.map((l) => [l, value(l)])) as Record<SiteLang, string>;
const assets: Assets = {
  stations: byLang(tuner),
  flags: byLang((l) => writeAsset(`flag-${l}`, 'svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 15">${LANGS[l].flag}</svg>`)),
  offers: writeAsset('offers', 'json', JSON.stringify(Object.fromEntries(SITE_LANGS.map((l) => [l, LANGS[l].offer])))),
  script: `/${site.file}`,
  form: `/${manifest['src/contribute.ts']!.file}`,
  styles: [...Object.values(manifest).flatMap((e) => e.css ?? []).map((f) => `/${f}`), writeAsset('looks', 'css', looks)],
  font: `/${Object.values(manifest).flatMap((e) => [e.file, ...(e.assets ?? [])]).find((f) => /bricolage-grotesque-latin-wght/.test(f))}`,
};

const pagesIn = (lang: SiteLang): Page[] => [
  homePage(lang, stations),
  contributePage(lang),
  ...[...countriesOf(stations)].map(([code, list]) => countryPage(lang, code, list)),
  ...[...genresOf(stations)].map(([genre, list]) => genrePage(lang, genre, list)),
  ...stations.map((s) => stationPage(lang, s, stations)),
  notFoundPage(lang, stations),
];
const english = pagesIn('en');
for (const lang of SITE_LANGS) {
  for (const page of lang === 'en' ? english : pagesIn(lang)) {
    const path = localPath(lang, page.path);
    write(`${path.slice(1)}${path.endsWith('/') ? 'index' : ''}.html`, layout(lang, page, assets));
  }
}

// Sitemap: every version of a page is an entry, and lists them all.
const indexed = english.filter((p) => !p.noindex);
const alternates = (path: string) =>
  [...SITE_LANGS.map((l) => [l, localPath(l, path)]), ['x-default', path]].map(([l, p]) => `<xhtml:link rel="alternate" hreflang="${l}" href="${ORIGIN}${p}"/>`).join('');
const entries = indexed.flatMap((p) =>
  SITE_LANGS.map((l) => `<url><loc>${ORIGIN}${localPath(l, p.path)}</loc>${p.updated ? `<lastmod>${p.updated}</lastmod>` : ''}${alternates(p.path)}</url>`),
);
write(
  'sitemap.xml',
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${entries.join('\n')}\n</urlset>\n`,
);
write('robots.txt', `User-agent: *\nDisallow: /api/\n\nSitemap: ${ORIGIN}/sitemap.xml\n`);
console.log(`${stations.length} stations, ${english.length * SITE_LANGS.length} pages`);
