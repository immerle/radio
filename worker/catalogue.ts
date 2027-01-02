// The search of the catalogue, for Immerle servers. They only ask for what they
// show, so that the list can grow without each of them downloading it.
import { filterWord, fold, type Countries, type Counts, type Manifest, type SearchResult } from '../shared/catalogue.ts';

/** The part of D1 that is used here. */
export interface Database {
  prepare(sql: string): Statement;
  batch<T = unknown>(statements: Statement[]): Promise<{ results: T[] }[]>;
}
interface Statement {
  bind(...values: unknown[]): Statement;
  all<T = unknown>(): Promise<{ results: T[] }>;
}
interface Assets {
  fetch(req: string): Promise<Response>;
}

const PAGE = 48;
/** Past it, a search needs more words, not more pages. */
const MAX_OFFSET = 10_000;
/** An invocation may only do so much: the next one goes on. */
const SHARDS_PER_RUN = 24;

async function asset(assets: Assets, path: string): Promise<Response> {
  const res = await assets.fetch(`https://assets.local${path}`);
  if (!res.ok) throw new Error(`${path} answered ${res.status}`);
  return res;
}

/** Brings the database in line with the deployed files. Returns what it changed. */
export async function syncCatalogue(db: Database, assets: Assets): Promise<number> {
  const manifest = await (await asset(assets, '/catalogue/manifest.json')).json<Manifest>();
  const { results } = await db.prepare('SELECT shard, hash FROM shards').all<{ shard: number; hash: string }>();
  const known = new Map(results.map((r) => [r.shard, r.hash]));
  const stale = manifest.map((hash, shard) => ({ hash, shard })).filter((s) => known.get(s.shard) !== s.hash).slice(0, SHARDS_PER_RUN);
  for (const { hash, shard } of stale) {
    // Handed over as text: SQLite reads it, which costs the Worker nothing.
    const rows = await (await asset(assets, `/catalogue/${shard}.${hash}.json`)).text();
    await db.batch([
      db.prepare(`DELETE FROM stations WHERE shard = ?1 AND id NOT IN (SELECT value ->> 'id' FROM json_each(?2))`).bind(shard, rows),
      db.prepare(
        `INSERT INTO stations (id, shard, sort, name, genres, languages, text, data)
         SELECT value ->> 'id', ?1, value ->> 'sort', value ->> 'name', value -> 'genres', value -> 'languages', value ->> 'text', value -> 'data' FROM json_each(?2) WHERE true
         ON CONFLICT (id) DO UPDATE SET shard = excluded.shard, sort = excluded.sort, name = excluded.name, genres = excluded.genres, languages = excluded.languages, text = excluded.text, data = excluded.data
         WHERE sort <> excluded.sort OR text <> excluded.text OR data <> excluded.data`,
      ).bind(shard, rows),
      db.prepare('INSERT INTO shards (shard, hash) VALUES (?1, ?2) ON CONFLICT (shard) DO UPDATE SET hash = excluded.hash').bind(shard, hash),
    ]);
  }
  return stale.length;
}

export interface Search {
  words: string[];
  country: string;
  genre: string;
  language: string;
  offset: number;
}

/** Undefined when the request makes no sense. */
export function readSearch(params: URLSearchParams): Search | undefined {
  const q = params.get('q') ?? '';
  const [country = '', genre = '', language = ''] = ['country', 'genre', 'language'].map((k) => params.get(k) ?? '');
  const offset = Number(params.get('offset') ?? 0);
  if (q.length > 100 || !/^(?:[a-z]{2,3})?$/.test(country) || !/^[a-z0-9-]{0,32}$/.test(genre) || !/^(?:[a-z]{2,3})?$/.test(language)) return;
  if (!Number.isInteger(offset) || offset < 0 || offset > MAX_OFFSET) return;
  return { words: fold(q).split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 8), country, genre, language, offset };
}

/** The same search always has the same key, however it was typed. */
export const searchKey = (s: Search) =>
  new URLSearchParams({ q: s.words.join(' '), country: s.country, genre: s.genre, language: s.language, offset: String(s.offset) }).toString();

export async function search(db: Database, assets: Assets, s: Search): Promise<string> {
  const found = [...s.words.map((w) => `"${w}"*`), ...(s.country ? [filterWord('country', s.country)] : [])].join(' AND ');
  const filters = [...(s.genre ? [filterWord('genre', s.genre)] : []), ...(s.language ? [filterWord('language', s.language)] : [])];
  const match = [...(found ? [found] : []), ...filters].join(' AND ');
  const from = 'FROM stations_text t CROSS JOIN stations s ON s.n = t.rowid WHERE t.text MATCH ?1';

  // Stations whose name has the words come before those of a country or a genre.
  const page = match
    ? db.prepare(`SELECT s.data ${from} ORDER BY instr(' ' || s.name, ?2) = 0, s.sort LIMIT ?3 OFFSET ?4`).bind(match, ` ${s.words.join(' ')}`, PAGE + 1, s.offset)
    : db.prepare('SELECT data FROM stations ORDER BY sort LIMIT ?1 OFFSET ?2').bind(PAGE + 1, s.offset);
  const statements = [page];
  const first = s.offset === 0;
  if (first && match) statements.push(db.prepare('SELECT count(*) AS n FROM stations_text WHERE text MATCH ?1').bind(match));
  if (first && s.words.length) {
    for (const column of ['genres', 'languages']) {
      statements.push(db.prepare(`SELECT c.value AS code, count(*) AS n ${from.replace(' WHERE', `, json_each(s.${column}) c WHERE`)} GROUP BY c.value`).bind(found));
    }
  }
  const [rows, total, genres, languages] = await db.batch<{ data: string; code: string; n: number }>(statements);

  const more: Omit<SearchResult, 'stations' | 'version'> = { next: rows!.results.length > PAGE ? s.offset + PAGE : null };
  if (first) {
    const counts = (r: typeof genres): Counts => Object.fromEntries(r!.results.map((c) => [c.code, c.n]));
    if (s.words.length) Object.assign(more, { genres: counts(genres), languages: counts(languages) });
    else {
      // Counted by the build: no need to read a whole country for it.
      const all = await (await asset(assets, '/v1/countries.json')).json<Countries>();
      const place = s.country ? all.countries[s.country] : all;
      Object.assign(more, { total: all.total, genres: place?.genres ?? {}, languages: place?.languages ?? {} });
    }
    if (total) more.total = total.results[0]!.n;
  }
  // The stations are JSON already.
  return `{"version":1,"stations":[${rows!.results.slice(0, PAGE).map((r) => r.data).join(',')}],${JSON.stringify(more).slice(1)}`;
}
