// Rates the stations from the votes and the plays of Radio Browser, which any
// player may send there, and writes popularity.json. Run it now and then:
//   npm run popularity
import { writeFileSync } from 'node:fs';
import { fold } from '../shared/catalogue.ts';
import { streamKey } from '../shared/station.ts';
import { loadOrExit } from './data.ts';

interface Entry {
  stationuuid: string;
  name: string;
  url: string;
  url_resolved: string;
  countrycode: string;
  votes: number;
  clickcount: number;
}

const res = await fetch('https://de1.api.radio-browser.info/json/stations?hidebroken=true&limit=1000000', { headers: { 'User-Agent': 'immerle-radio' } });
if (!res.ok) throw new Error(`Radio Browser answered ${res.status}`);

/** Votes add up for years and plays are those of a day: neither wins alone. */
const score = (e: Entry) => Math.round(100 * (Math.log10(1 + Math.max(0, e.votes)) + Math.log10(1 + Math.max(0, e.clickcount))));
const nameKey = (name: string, country: string) => `${country.toLowerCase()} ${fold(name).replace(/[^\p{L}\p{N}]+/gu, '')}`;

const best = new Map<string, number>();
const rate = (key: string, value: number) => best.set(key, Math.max(best.get(key) ?? 0, value));
for (const e of (await res.json()) as Entry[]) {
  for (const url of new Set([e.url, e.url_resolved])) if (URL.canParse(url)) rate(streamKey(url), score(e));
  rate(nameKey(e.name, e.countrycode), score(e));
  rate(e.stationuuid, score(e));
}

const stations = loadOrExit();
const rated = stations
  .map((s) => {
    // Imported stations name the entry they come from among their sources.
    const ids = (s.sources ?? []).map((url) => /radio-browser\.info\/history\/([0-9a-f-]{36})/.exec(url)?.[1] ?? '');
    return [s.slug, Math.max(...[streamKey(s.streamUrl), nameKey(s.name, s.country), ...ids].map((k) => best.get(k) ?? 0))] as const;
  })
  .filter(([, value]) => value > 0)
  .sort(([a], [b]) => a.localeCompare(b, 'en'));
writeFileSync(new URL('../popularity.json', import.meta.url).pathname, `${JSON.stringify(Object.fromEntries(rated), null, 1)}\n`);
console.log(`${rated.length} of ${stations.length} stations rated`);
