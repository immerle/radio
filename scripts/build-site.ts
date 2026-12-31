// Writes in dist/ everything that is not a script or a style: the pages in each
// language, the sitemap, and /v1/. The /v1/ format is read by Immerle servers in
// the wild: add fields, never change or remove one.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { contributePage } from '../pages/contribute.ts';
import { countriesOf, countryPage, genresOf, genrePage, homePage, notFoundPage, stationPage } from '../pages/directory.ts';
import { ORIGIN, layout, localPath, type Assets, type Page } from '../pages/layout.ts';
import { SITE_LANGS, type PublishedStation, type SiteLang, type StationDetails } from '../shared/station.ts';
import { loadOrExit } from './data.ts';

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
const stations = loadOrExit().map((s) => {
  const base = `stations/${s.country}/${s.slug}`;
  const updated = [`${base}.json`, `${base}.${s.cover.split('.').at(-1)}`].map((f) => dates.get(f) ?? '').sort().at(-1)!;
  return { ...s, updated };
});

// Data.
mkdirSync(`${dist}v1/covers`, { recursive: true });
for (const s of stations) if (s.cover) copyFileSync(s.coverFile, `${dist}v1/${s.cover}`);
const published = stations.map(({ id, name, streamUrl, homepageUrl, country, genres, cover }): PublishedStation => ({ id, name, streamUrl, homepageUrl, country, genres, cover }));
write('v1/stations.json', `${JSON.stringify({ version: 1, stations: published })}\n`);
for (const { slug, order: _order, coverFile: _coverFile, ...details } of stations) write(`v1/stations/${slug}.json`, `${JSON.stringify(details satisfies StationDetails)}\n`);

// Pages.
const manifest: Record<string, { file: string; css?: string[]; assets?: string[] }> = JSON.parse(readFileSync(`${dist}.vite/manifest.json`, 'utf8'));
rmSync(`${dist}.vite`, { recursive: true });
const site = manifest['src/site.ts']!;
const assets: Assets = {
  script: `/${site.file}`,
  form: `/${manifest['src/contribute.ts']!.file}`,
  styles: Object.values(manifest).flatMap((e) => e.css ?? []).map((f) => `/${f}`),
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
