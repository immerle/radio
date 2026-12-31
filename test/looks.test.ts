import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import { NEUTRAL, lookOf } from '../scripts/looks.ts';

/** The look of a square of one color, in the middle of a 64 pixel image. */
async function look(color: string, size: number, background = '#0000') {
  const dir = mkdtempSync(join(tmpdir(), 'look-'));
  try {
    const ink = await sharp({ create: { width: size, height: size, channels: 4, background: color } }).png().toBuffer();
    const file = join(dir, 'x.png');
    await sharp({ create: { width: 64, height: 64, channels: 4, background } }).composite([{ input: ink }]).png().toFile(file);
    return await lookOf(file);
  } finally {
    rmSync(dir, { recursive: true });
  }
}

test('logos without a color of their own get the blue of the site', async () => {
  for (const color of ['#fff', '#000', '#808080']) assert.equal((await look(color, 40)).tone, NEUTRAL, color);
});

test('a dark or a pale color becomes one that glows, of the same hue', async () => {
  for (const color of ['#5a0000', '#ff9a9a']) {
    const tone = (await look(color, 40)).tone;
    const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(tone.slice(i, i + 2), 16));
    assert.ok(r! > 150 && g! < 120 && b! < 120, tone);
  }
});

test('the tile follows the background of the logo', async () => {
  const kinds = [await look('#e00', 40), await look('#fff', 40), await look('#fff', 40, '#00f'), await look('#e00', 40, '#fff')];
  assert.deepEqual(kinds.map((l) => l.kind), ['plate', 'plate dark', 'flush', 'plate']);
  assert.deepEqual(kinds.map((l) => l.tile), [undefined, undefined, '#0000ff', undefined]);
  assert.deepEqual([(await look('#e00', 16)).tiny, (await look('#e00', 40)).tiny], [true, false]);
});
