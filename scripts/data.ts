import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  COUNTRIES, FIELDS, ID_PREFIX, SLUG, SLUG_MAX, inspectCover, serializeStation, stationErrors, streamKey,
  type StationDetails, type StationFile,
} from '../shared/station.ts';

// The groups Immerle has always shown first, in its order; others follow by code.
export const FIRST_COUNTRIES = ['fr', 'es', 'gb', 'us', 'ch', 'int'];

export type Loaded = StationDetails & { slug: string; order: number; coverFile: string };

/** Reads and checks every station. Never throws on bad data: it reports it all. */
export function loadStations(root: string): { stations: Loaded[]; errors: string[] } {
  const stations: Loaded[] = [];
  const errors: string[] = [];
  const ids = new Map<string, string>();
  const streams = new Map<string, string>();

  for (const country of readdirSync(root).sort()) {
    const dir = join(root, country);
    if (!COUNTRIES.includes(country) || !statSync(dir).isDirectory()) {
      errors.push(`${country}: not a country folder (ISO 3166-1 alpha-2 in lower case, or "int")`);
      continue;
    }
    const files = readdirSync(dir).sort();
    for (const file of files) {
      const path = `${country}/${file}`;
      const [slug = '', ext = '', ...rest] = file.split('.');
      if (rest.length || !SLUG.test(slug) || slug.length > SLUG_MAX || !['json', 'webp', 'png', 'jpg'].includes(ext)) {
        errors.push(`${path}: unexpected file name`);
        continue;
      }
      if (ext !== 'json') {
        if (!files.includes(`${slug}.json`)) errors.push(`${path}: cover without a station`);
        continue;
      }

      const raw = readFileSync(join(dir, file), 'utf8');
      let data: StationFile;
      try {
        data = JSON.parse(raw);
        if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new Error('not an object');
      } catch (e) {
        errors.push(`${path}: invalid JSON (${(e as Error).message})`);
        continue;
      }
      const invalid = stationErrors(data);
      if (invalid.length) {
        errors.push(...invalid.map((e) => `${path}: ${e.field}: ${e.code}`));
        continue;
      }
      if (raw !== serializeStation(data)) {
        errors.push(`${path}: expected two-space JSON with the keys in this order: ${FIELDS.join(', ')}`);
      }
      const sameId = ids.get(slug);
      if (sameId) errors.push(`${path}: id already used by ${sameId}`);
      ids.set(slug, path);
      const key = streamKey(data.streamUrl);
      const sameStream = streams.get(key);
      if (sameStream) errors.push(`${path}: same stream as ${sameStream}`);
      streams.set(key, path);

      const covers = files.filter((f) => f !== file && f.split('.')[0] === slug);
      if (covers.length > 1) errors.push(`${path}: more than one cover`);
      let cover = '';
      let coverFile = '';
      if (covers[0]) {
        coverFile = join(dir, covers[0]);
        const bytes = readFileSync(coverFile);
        const image = inspectCover(bytes);
        if ('error' in image) errors.push(`${country}/${covers[0]}: ${image.error}`);
        else if (!covers[0].endsWith(`.${image.ext}`)) errors.push(`${country}/${covers[0]}: is really a ${image.ext} image`);
        const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 10);
        cover = `covers/${slug}.${hash}.${covers[0].split('.')[1]}`;
      }
      const { order, ...facts } = data;
      stations.push({
        ...facts,
        slug,
        id: ID_PREFIX + slug,
        homepageUrl: data.homepageUrl ?? '',
        country,
        genres: data.genres ?? [],
        cover,
        updated: '',
        order: order ?? Infinity,
        coverFile,
      });
    }
  }

  const rank = (c: string) => (FIRST_COUNTRIES.includes(c) ? FIRST_COUNTRIES.indexOf(c) : FIRST_COUNTRIES.length);
  stations.sort(
    (a, b) =>
      rank(a.country) - rank(b.country) ||
      a.country.localeCompare(b.country, 'en') ||
      (a.order === b.order ? 0 : a.order - b.order) ||
      a.name.localeCompare(b.name, 'en') ||
      a.id.localeCompare(b.id, 'en'),
  );
  if (!stations.length) errors.push('no station at all');
  return { stations, errors };
}

export function loadOrExit() {
  const { stations, errors } = loadStations(new URL('../stations', import.meta.url).pathname);
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exit(1);
  }
  return stations;
}
