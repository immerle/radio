// What the build writes for the search, and what /v1/search answers.
import type { PublishedStation } from './station.ts';

/** One row of the search database. */
export interface CatalogueRow {
  id: string;
  /** The order of the list. */
  sort: string;
  name: string;
  genres: string[];
  languages: string[];
  /** The words that find the station, and its filters as words. */
  text: string;
  data: PublishedStation;
}

/** /catalogue/manifest.json: the hash of each /catalogue/<shard>.<hash>.json. */
export type Manifest = string[];

/** How many stations have each code. */
export type Counts = Record<string, number>;

/** /v1/countries.json. Read by Immerle servers in the wild, like /v1/search. */
export interface Countries {
  version: 1;
  total: number;
  genres: Counts;
  languages: Counts;
  countries: Record<string, { count: number; genres: Counts; languages: Counts }>;
}

export interface SearchResult {
  version: 1;
  stations: PublishedStation[];
  /** Where the next page starts, or null. */
  next: number | null;
  /** Only on the first page. Genres and languages ignore their own filters. */
  total?: number;
  genres?: Counts;
  languages?: Counts;
}

/** Without case or accents. */
export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** A filter as a word that nobody types. */
export const filterWord = (kind: 'country' | 'genre' | 'language', code: string) => `zq${kind[0]}${code.replaceAll('-', '')}`;
