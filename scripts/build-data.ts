// Publishes stations/ as web/public/v1/: stations.json and the covers. The /v1/
// format is read by Immerle servers in the wild: add fields, never change or
// remove one.
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { loadOrExit } from './data.ts';

const out = new URL('../web/public/v1/', import.meta.url).pathname;
const stations = loadOrExit();
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}covers`, { recursive: true });
for (const s of stations) if (s.cover) copyFileSync(s.coverFile, out + s.cover);
const published = stations.map(({ order: _order, coverFile: _coverFile, ...s }) => s);
writeFileSync(`${out}stations.json`, `${JSON.stringify({ version: 1, stations: published })}\n`);
console.log(`${stations.length} stations published in web/public/v1`);
