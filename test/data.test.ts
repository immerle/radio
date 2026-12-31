import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadStations } from '../scripts/data.ts';
import { LANGS } from '../pages/lang/index.ts';
import { textIn } from '../pages/directory.ts';
import { LIMITS, LANGUAGES, serializeStation, slugify, stationErrors, type StationFile } from '../shared/station.ts';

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

test('texts may be in any language, and errors tell which one', () => {
  const errors = (description: unknown) => stationErrors({ name: 'A', streamUrl: 'https://a.example.org/x', description } as StationFile);
  assert.deepEqual(errors({ ja: 'ラジオ', ar: 'راديو' }), []);
  assert.deepEqual(errors({ en: 'ok', br: '<b>', de: 'a'.repeat(601) }), [{ field: 'description.br', code: 'invalid_text' }, { field: 'description.de', code: 'too_long' }]);
  for (const key of ['__proto__', 'constructor', 'EN', 'en-US', 'xx']) {
    assert.deepEqual(errors(JSON.parse(`{"${key}":"x"}`)), [{ field: 'description', code: 'invalid_language' }], key);
  }
  const many = Object.fromEntries(LANGUAGES.slice(0, LIMITS.texts + 1).map((l) => [l, 'x']));
  assert.deepEqual(errors(many), [{ field: 'description', code: 'too_many' }]);
  const file = serializeStation({ name: 'A', streamUrl: 'https://a.example.org/x', description: { fr: 'f', de: 'd', en: 'e' } });
  assert.deepEqual(Object.keys(JSON.parse(file).description), ['en', 'de', 'fr']);
});

test('a page falls back to English, then to any language', () => {
  assert.equal(textIn('de', { en: 'e', de: 'd' })!.lang, 'de');
  assert.equal(textIn('de', { fr: 'f', en: 'e' })!.lang, 'en');
  assert.equal(textIn('de', { fr: 'f' })!.lang, 'fr');
  assert.equal(textIn('de', {}), undefined);
});

// Typecheck finds the missing keys; this finds what it cannot see.
test('translations have the same variables as English, and no blank', () => {
  const flat = (o: object, at = ''): [string, string][] => Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [[at + k, v] as [string, string]] : flat(v, `${at}${k}.`)));
  const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  const english = flat(LANGS.en);
  for (const [lang, texts] of Object.entries(LANGS)) {
    const all = new Map(flat(texts));
    for (const [key, text] of english) {
      assert.ok(all.get(key)?.trim(), `${lang} ${key}`);
      assert.equal(vars(all.get(key)!), vars(text), `${lang} ${key}`);
    }
  }
});
