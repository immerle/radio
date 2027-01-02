import { createHash } from 'node:crypto';
import { genreText } from '../pages/texts.ts';
import { countryName, languageName } from '../pages/directory.ts';
import { SITE_LANGS, type SiteLang } from '../pages/lang/index.ts';
import { filterWord, fold, type CatalogueRow, type Countries, type Counts } from '../shared/catalogue.ts';
import { ID_PREFIX, type PublishedStation } from '../shared/station.ts';

/** A station never changes shard, and one that changes only rewrites its own. */
export const SHARDS = 64;

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export function catalogueShards(stations: PublishedStation[], popularity: Record<string, number>): { hash: string; content: string }[] {
  const shards: CatalogueRow[][] = Array.from({ length: SHARDS }, () => []);
  const names = new Map<string, string[]>();
  const inEveryLanguage = (kind: string, code: string, name: (lang: SiteLang, code: string) => string) => {
    const key = `${kind}:${code}`;
    if (!names.has(key)) names.set(key, SITE_LANGS.map((l) => name(l, code)));
    return names.get(key)!;
  };
  for (const s of stations) {
    const languages = s.languages ?? [];
    const words = [
      ...inEveryLanguage('country', s.country, countryName),
      ...s.genres.flatMap((g) => inEveryLanguage('genre', g, genreText)),
      ...languages.flatMap((l) => inEveryLanguage('language', l, languageName)),
    ];
    shards[parseInt(sha(s.id).slice(0, 8), 16) % SHARDS]!.push({
      id: s.id,
      // The most popular first. Not a position in the list: adding a station must
      // not rewrite the next ones.
      sort: `${String(9999 - (popularity[s.id.slice(ID_PREFIX.length)] ?? 0)).padStart(4, '0')} ${fold(s.name)}`,
      name: fold(s.name),
      genres: s.genres,
      languages,
      text: [
        ...new Set(fold([s.name, ...words].join(' ')).split(/[^\p{L}\p{N}]+/u).filter(Boolean)),
        filterWord('country', s.country),
        ...s.genres.map((g) => filterWord('genre', g)),
        ...languages.map((l) => filterWord('language', l)),
      ].join(' '),
      data: s,
    });
  }
  return shards.map((rows) => {
    const content = JSON.stringify(rows);
    return { hash: sha(content).slice(0, 16), content };
  });
}

export function countryCounts(stations: PublishedStation[]): Countries {
  const all: Countries = { version: 1, total: stations.length, genres: {}, languages: {}, countries: {} };
  const add = (counts: Counts, codes: string[] = []) => {
    for (const c of codes) counts[c] = (counts[c] ?? 0) + 1;
  };
  for (const s of stations) {
    const country = (all.countries[s.country] ??= { count: 0, genres: {}, languages: {} });
    country.count++;
    for (const place of [all, country]) {
      add(place.genres, s.genres);
      add(place.languages, s.languages);
    }
  }
  return all;
}
