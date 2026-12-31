// How each logo is shown: the tone of its halo, and the tile it sits on. Worked out
// here, so that browsers only get a stylesheet.
import sharp from 'sharp';

/** The blue glow of the site, for logos that are only black, white or grey. */
export const NEUTRAL = '#0e75ee';

export interface Look {
  /** Main color of the logo, neither too dark nor too light to glow. */
  tone: string;
  /** Color of the tile, when the logo has a plain background that can go on. */
  tile?: string;
  /** photo: opaque up to its edges. plate: needs a plate under it, dark when the logo is white. */
  kind: 'flush' | 'photo' | 'plate' | 'plate dark';
  /** A few pixels in the middle of an empty image: cannot stand alone on a large tile. */
  tiny: boolean;
}

const hex = (rgb: number[]) => `#${rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;

/** Same hue, with a saturation and a lightness that glow on black and on white. */
function toTone([r, g, b]: number[]): string {
  const [max, min] = [Math.max(r!, g!, b!), Math.min(r!, g!, b!)];
  const l = (max + min) / 510;
  const s = max === min ? 0 : (max - min) / 255 / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g! - b!) / (max - min) + 6) % 6 : max === g ? (b! - r!) / (max - min) + 2 : (r! - g!) / (max - min) + 4;
  const [S, L] = [Math.min(0.92, Math.max(0.55, s)), Math.min(0.56, Math.max(0.44, l))];
  const f = (n: number) => {
    const k = (n + h * 2) % 12;
    return 255 * (L - S * Math.min(L, 1 - L) * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return hex([f(0), f(8), f(4)]);
}

export async function lookOf(file: string): Promise<Look> {
  const { data, info } = await sharp(file).resize(64, 64, { fit: 'inside', withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const hues = Array.from({ length: 24 }, () => ({ weight: 0, sum: [0, 0, 0] }));
  const edge: number[][] = [];
  let [ink, light, left, right, top, bottom] = [0, 0, width, -1, height, -1];
  let opaqueEdge = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4) as unknown as [number, number, number, number];
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        edge.push([r, g, b]);
        if (a > 250) opaqueEdge++;
      }
      if (a < 60) continue;
      [left, right, top, bottom] = [Math.min(left, x), Math.max(right, x), Math.min(top, y), Math.max(bottom, y)];
      ink++;
      if (Math.min(r, g, b) > 200) light++;
      const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
      const chroma = max - min;
      if (chroma < 30) continue;
      const h = max === r ? ((g - b) / chroma + 6) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4;
      const hue = hues[Math.floor(h * 4) % 24]!;
      const weight = (chroma / 255) ** 2;
      hue.weight += weight;
      hue.sum = hue.sum.map((v, i) => v + [r, g, b][i]! * weight);
    }
  }
  const main = hues.reduce((a, b) => (b.weight > a.weight ? b : a));
  // A few colored pixels do not make a colorful logo.
  const tone = main.weight > ink * 0.015 ? toTone(main.sum.map((v) => v / main.weight)) : NEUTRAL;

  const mean = [0, 1, 2].map((i) => edge.reduce((n, p) => n + p[i]!, 0) / edge.length);
  const plain = edge.every((p) => p.every((v, i) => Math.abs(v - mean[i]!) < 14));
  const isOpaque = opaqueEdge === edge.length;
  const isWhite = Math.min(...mean) > 235;
  return {
    tone,
    ...(isOpaque && plain && !isWhite && { tile: hex(mean) }),
    kind: !isOpaque || isWhite ? (light > ink * 0.9 && !isOpaque ? 'plate dark' : 'plate') : plain ? 'flush' : 'photo',
    tiny: !isOpaque && Math.max(right - left, bottom - top) < 24,
  };
}
