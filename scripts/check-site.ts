// Checks the built pages as a search engine would: links, titles, hreflang,
// structured data and sitemap. Run it after `npm run build`.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { SITE_LANGS } from '../pages/lang/index.ts';

const ORIGIN = 'https://radio.immerle.com';
const dist = new URL('../dist/', import.meta.url).pathname;
const errors: string[] = [];
const expect = (ok: unknown, page: string, what: string) => {
  if (!ok) errors.push(`${page}: ${what}`);
};

const decode = (s: string) => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, e: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[e]!);
const all = (html: string, re: RegExp) => [...html.matchAll(re)].map((m) => decode(m[1]!));

/** The page's address, as the assets server gives it. */
const urlOf = (file: string) => `/${file.replace(/(^|\/)index\.html$/, '$1').replace(/\.html$/, '')}`;
const files = readdirSync(dist, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.html'));
const pages = new Map(files.map((f) => [urlOf(f), readFileSync(dist + f, 'utf8')]));
const seen = new Map<string, string>();
const indexed = new Set<string>();

for (const [url, html] of pages) {
  const one = (re: RegExp, what: string) => {
    const found = all(html, re);
    expect(found.length === 1 && found[0], url, `${found.length} ${what}`);
    return found[0] ?? '';
  };
  const lang = SITE_LANGS.find((l) => url.startsWith(`/${l}/`)) ?? 'en';
  expect(html.includes(`<html lang="${lang}">`), url, 'wrong lang');
  one(/<h1[^>]*>([^<]+)<\/h1>/g, 'h1');
  const isError = url.endsWith('/404');
  for (const text of [one(/<title>([^<]+)<\/title>/g, 'title'), one(/<meta name="description" content="([^"]+)"/g, 'description')]) {
    if (isError) continue;
    expect(!seen.has(text), url, `same title or description as ${seen.get(text)}: ${text}`);
    seen.set(text, url);
  }
  if (!html.includes('name="robots" content="noindex')) indexed.add(url);

  for (const href of all(html, /(?:href|src|action)="([^"]*)"/g)) {
    if (/^https?:/.test(href) && !href.startsWith(`${ORIGIN}/`)) continue;
    const path = href.replace(ORIGIN, '').replace(/[?#].*$/, '');
    if (path.startsWith('/api/') || (path === '' && href.startsWith('#') && html.includes(`id="${href.slice(1)}"`))) continue;
    expect(pages.has(path) || (!path.endsWith('/') && existsSync(dist + path.slice(1)) && path.includes('.')), url, `broken link ${href}`);
  }
  for (const img of all(html, /<img ([^>]*)>/g)) expect(/alt="/.test(img) && /width="\d+" height="\d+"/.test(img), url, `image without alt or size: ${img}`);

  if (!isError) {
    expect(one(/<link rel="canonical" href="([^"]+)"/g, 'canonical') === ORIGIN + url, url, 'canonical is another page');
    const alternates = [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)].map((m) => `${m[1]} ${m[2]}`);
    expect(alternates.length === SITE_LANGS.length + 1 && alternates.includes(`${lang} ${ORIGIN}${url}`), url, 'hreflang does not list the page itself');
    for (const a of alternates) {
      const target = pages.get(a.split(' ')[1]!.replace(ORIGIN, '')) ?? '';
      const back = alternates.every((x) => target.includes(`hreflang="${x.split(' ')[0]}" href="${x.split(' ')[1]}"`));
      expect(back, url, `hreflang not returned by ${a}`);
    }
  }
  for (const m of html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)) {
    try {
      const data = JSON.parse(m[1]!) as { '@context': string; '@graph': { '@type': string }[] };
      expect(data['@context'] === 'https://schema.org' && data['@graph'].every((n) => n['@type']), url, 'incomplete JSON-LD');
    } catch (e) {
      expect(false, url, `invalid JSON-LD: ${(e as Error).message}`);
    }
  }
}

const sitemap = readFileSync(`${dist}sitemap.xml`, 'utf8');
const listed = all(sitemap, /<loc>([^<]+)<\/loc>/g).map((u) => u.replace(ORIGIN, ''));
for (const u of indexed) expect(listed.includes(u), 'sitemap.xml', `${u} is missing`);
for (const u of listed) expect(indexed.has(u), 'sitemap.xml', `${u} is not an indexed page`);

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`${pages.size} pages, ${listed.length} in the sitemap, no error`);
