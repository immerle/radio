import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadStations } from '../scripts/data.ts';
import { serializeStation, slugify, type StationFile } from '../shared/station.ts';

function load(files: Record<string, StationFile | string>) {
  const root = mkdtempSync(join(tmpdir(), 'radio-'));
  try {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(join(root, path, '..'), { recursive: true });
      writeFileSync(join(root, path), typeof content === 'string' ? content : serializeStation(content));
    }
    return loadStations(root);
  } finally {
    rmSync(root, { recursive: true });
  }
}

test('stations are sorted by country, order, then name', () => {
  const s = (name: string, order?: number): StationFile => ({ name, streamUrl: `https://${name}.example.org/`, order });
  const { stations, errors } = load({ 'de/b.json': s('b'), 'int/i.json': s('i'), 'fr/z.json': s('z', 1), 'fr/c.json': s('c'), 'fr/a.json': s('a', 2), 'fr/d.json': s('d') });
  assert.deepEqual(errors, []);
  assert.deepEqual(stations.map((x) => x.id), ['builtin:z', 'builtin:a', 'builtin:c', 'builtin:d', 'builtin:i', 'builtin:b']);
});

test('bad data is reported', () => {
  const ok = { name: 'A', streamUrl: 'https://a.example.org/x' };
  const { errors } = load({
    'fr/a.json': ok,
    'gb/a.json': { ...ok, streamUrl: 'http://a.example.org/x/' },
    'fr/b.json': '{"streamUrl":"https://b.example.org/","name":"B"}',
    'fr/c.json': '{',
    'fr/d.webp': 'x',
    'fr/e.svg': '<svg/>',
    'fr/Up.json': ok,
    'france/f.json': ok,
  });
  const all = errors.join('\n');
  for (const expected of [
    'gb/a.json: id already used by fr/a.json', 'gb/a.json: same stream as fr/a.json', 'fr/b.json: expected two-space JSON', 'fr/c.json: invalid JSON',
    'fr/d.webp: cover without a station', 'fr/e.svg: unexpected file name', 'fr/Up.json: unexpected file name', 'france: not a country folder',
  ]) assert.ok(all.includes(expected), `${expected}\nnot in\n${all}`);
});

test('slugs', () => {
  assert.equal(slugify('FIP Nouveautés !'), 'fip-nouveautes');
  assert.equal(slugify('ラジオ'), '');
});
