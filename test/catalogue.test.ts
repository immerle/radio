import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { test } from 'node:test';
import { catalogueShards, countryCounts } from '../scripts/catalogue.ts';
import type { SearchResult } from '../shared/catalogue.ts';
import type { PublishedStation } from '../shared/station.ts';
import { readSearch, search, syncCatalogue, type Database } from '../worker/catalogue.ts';

const station = (slug: string, name: string, country: string, genres: string[], languages: string[]): PublishedStation => ({
  id: `builtin:${slug}`, name, streamUrl: `https://${slug}.example.org/live`, homepageUrl: '', country, genres, languages, cover: '',
});
const popularity = { fip: 300, 'us-7': 200, rire: 100 };
const all = [
  station('fip', 'FIP', 'fr', ['jazz', 'eclectic'], ['fr']),
  station('rire', 'Le "Rire" à Gogo', 'fr', ['pop'], ['fr']),
  station('tokyo', 'Tokyo Lounge', 'jp', ['jazz'], ['ja']),
  station('france-swiss', 'Radio France Suisse', 'ch', ['pop'], ['fr']),
  ...Array.from({ length: 60 }, (_, i) => station(`us-${i}`, `Station ${i}`, 'us', ['rock'], ['en'])),
];

/** D1, on the SQLite of Node. */
function setup() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../migrations/0001_catalogue.sql', import.meta.url).pathname, 'utf8'));
  const prepare = (sql: string, values: SQLInputValue[] = []): any => ({
    bind: (...v: SQLInputValue[]) => prepare(sql, v),
    all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
  });
  const db: Database = { prepare, batch: (statements) => Promise.all(statements.map((s) => s.all())) as any };
  let files = new Map<string, string>();
  const assets = { fetch: async (url: string) => new Response(files.get(new URL(url).pathname) ?? null, { status: files.has(new URL(url).pathname) ? 200 : 404 }) };
  const deploy = async (stations: typeof all) => {
    const shards = catalogueShards(stations, popularity);
    files = new Map(shards.map((s, i) => [`/catalogue/${i}.${s.hash}.json`, s.content]));
    files.set('/catalogue/manifest.json', JSON.stringify(shards.map((s) => s.hash)));
    files.set('/v1/countries.json', JSON.stringify(countryCounts(stations)));
    let changed = 0;
    for (let n; (n = await syncCatalogue(db, assets)); ) changed += n;
    return changed;
  };
  const find = async (query: string): Promise<SearchResult> => JSON.parse(await search(db, assets, readSearch(new URLSearchParams(query))!));
  return { deploy, find };
}
const names = (r: SearchResult) => r.stations.map((s) => s.name);

test('finds a station by name, country, genre and language, in any language', async () => {
  const { deploy, find } = setup();
  await deploy(all);
  assert.deepEqual(names(await find('q=japon jazz')), ['Tokyo Lounge']);
  assert.deepEqual(names(await find('q=JAPAN')), ['Tokyo Lounge']);
  assert.deepEqual(names(await find('q=rire a "gogo')), ['Le "Rire" à Gogo']);
  assert.deepEqual(names(await find('q=jazz&country=fr')), ['FIP']);
  assert.deepEqual(names(await find('q=" OR *')), []);
  // Named after it, then from it.
  assert.deepEqual(names(await find('q=france')), ['Radio France Suisse', 'FIP', 'Le "Rire" à Gogo']);
});

test('counts what the filters would give, and applies them', async () => {
  const { deploy, find } = setup();
  await deploy(all);
  const france = await find('country=fr&genre=jazz');
  assert.deepEqual([names(france), france.total], [['FIP'], 1]);
  assert.deepEqual(france.genres, { jazz: 1, eclectic: 1, pop: 1 });
  const found = await find('q=jazz&language=ja');
  assert.deepEqual([names(found), found.total, found.languages], [['Tokyo Lounge'], 1, { fr: 1, ja: 1 }]);
});

test('gives every station once, page after page', async () => {
  const { deploy, find } = setup();
  await deploy(all);
  const first = await find('');
  const second = await find(`offset=${first.next}`);
  assert.equal(first.total, 64);
  assert.equal(second.next, null);
  assert.equal(new Set([...first.stations, ...second.stations].map((s) => s.id)).size, 64);
  // The most popular first, then by name.
  assert.deepEqual(names(first).slice(0, 4), ['FIP', 'Station 7', 'Le "Rire" à Gogo', 'Radio France Suisse']);
});

test('a deploy only rewrites what it changed', async () => {
  const { deploy, find } = setup();
  await deploy(all);
  assert.equal(await deploy(all), 0);
  const [fip, , ...others] = all;
  assert.equal(await deploy([{ ...fip!, name: 'FIP Radio', genres: ['rock'] }, ...others]), 2);
  assert.deepEqual(names(await find('q=rock&country=fr')), ['FIP Radio']);
  assert.deepEqual(names(await find('q=rire')), []);
  assert.deepEqual(names(await find('q=jazz&country=fr')), []);
});

test('refuses a search that makes no sense', () => {
  for (const query of ['country=France', 'genre=a b', 'offset=-1', 'offset=x', 'offset=99999', `q=${'a'.repeat(101)}`]) {
    assert.equal(readSearch(new URLSearchParams(query)), undefined, query);
  }
});
