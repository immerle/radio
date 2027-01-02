// Rules shared by the website form, the Worker and the CI. No dependency and no
// platform API, so that the same code decides everywhere.

export const COUNTRIES = (
  'ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bl bm bn bo bq br bs bt bv bw by bz ' +
  'ca cc cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg eh er es et fi fj fk fm fo fr ' +
  'ga gb gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il im in io iq ir is it je jm jo jp ' +
  'ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mf mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw mx my mz ' +
  'na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru rw ' +
  'sa sb sc sd se sg sh si sj sk sl sm sn so sr ss st sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ' +
  'ua ug um us uy uz va vc ve vg vi vn vu wf ws ye yt za zm zw int'
).split(' ');

export const GENRES = [
  'ambient', 'blues', 'classical', 'country', 'culture', 'dance', 'eclectic', 'electronic', 'folk', 'hiphop', 'hits',
  'indie', 'jazz', 'kids', 'latin', 'metal', 'news', 'oldies', 'pop', 'reggae', 'religious', 'rnb', 'rock', 'soul',
  'sports', 'talk', 'world',
];

/** On the air, online only from a station that is on the air, or online only. */
export const TYPES = ['broadcast', 'webchannel', 'web'];

// ISO 639-1.
export const LANGUAGES = (
  'aa ab ae af ak am an ar as av ay az ba be bg bh bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz ee el en eo es et eu ' +
  'fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii ik io is it iu ja jv ka kg ki kj kk kl km kn ' +
  'ko kr ks ku kv kw ky la lb lg li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or os ' +
  'pa pi pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta te tg th ti tk tl tn to tr ts tt tw ' +
  'ty ug uk ur uz ve vi vo wa wo xh yi yo za zh zu'
).split(' ');

/** One text per language, by ISO 639-1 code: any of them, not only those of the site. */
export type ByLang = Record<string, string>;

/** Where a social link may point, and how it is called. */
export const SOCIAL: Record<string, string> = {
  'facebook.com': 'Facebook',
  'instagram.com': 'Instagram',
  'x.com': 'X',
  'youtube.com': 'YouTube',
  'tiktok.com': 'TikTok',
  'bsky.app': 'Bluesky',
  'mastodon.social': 'Mastodon',
  'threads.net': 'Threads',
  'twitch.tv': 'Twitch',
};

export const LIMITS = {
  name: 80, url: 500, genres: 3, coverBytes: 150_000, coverMin: 64, coverMax: 512,
  description: 600, texts: 12, city: 80, languages: 3, owner: 100, frequencies: 30, frequencyArea: 60, social: 8, sources: 10,
};

/** What a stations/<country>/<slug>.json file holds. */
export interface StationFile {
  name: string;
  streamUrl: string;
  homepageUrl?: string;
  /** One of TYPES. */
  type?: string;
  genres?: string[];
  /** Plain text, one paragraph per language. */
  description?: ByLang;
  city?: string;
  languages?: string[];
  /** Year. */
  founded?: number;
  owner?: string;
  /** "100.3 FM Paris", "9A DAB+ Paris", "1026 AM". */
  frequencies?: string[];
  wikidata?: string;
  wikipedia?: ByLang;
  social?: string[];
  /** Where the facts come from. */
  sources?: string[];
  /** Position within the country; stations without it follow, by name. */
  order?: number;
}

export interface FieldError {
  field: string;
  code: string;
}

export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const SLUG_MAX = 60;
export const ID_PREFIX = 'builtin:';

// Control, bidi and other invisible characters that can make a name lie.
const UNSAFE_TEXT = /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Zl}\p{Zp}<>`]/u;

function textError(v: unknown, max: number): string | null {
  if (typeof v !== 'string' || v.trim() === '') return 'required';
  if ([...v].length > max) return 'too_long';
  if (v !== v.trim() || v !== v.normalize('NFC') || UNSAFE_TEXT.test(v)) return 'invalid_text';
  return null;
}

/** A public http(s) URL: no credentials, no IP literal, no local host name. */
export function urlError(v: unknown): string | null {
  if (typeof v !== 'string' || v === '') return 'required';
  if (v.length > LIMITS.url) return 'too_long';
  if (!/^https?:\/\/[^\s<>"'`\\]+$/i.test(v) || UNSAFE_TEXT.test(v)) return 'invalid_url';
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return 'invalid_url';
  }
  if (u.username || u.password) return 'invalid_url';
  const host = u.hostname.replace(/\.$/, '');
  // URL normalizes every IPv4 spelling to dotted digits, and brackets IPv6.
  if (!/\.[a-z][a-z0-9-]*$/i.test(host) || /\.(?:local|localhost|internal|lan|home|test|invalid|example|onion)$/i.test(host)) {
    return 'private_host';
  }
  return null;
}

/** For the links that enrich a page, where plain http has no excuse. */
const httpsError = (v: unknown) => urlError(v) ?? (/^https:/i.test(v as string) ? null : 'https_only');

const listError = (v: unknown, max: number, check: (x: unknown) => string | null): string | null => {
  if (!Array.isArray(v) || v.length === 0) return 'invalid_list';
  if (v.length > max) return 'too_many';
  if (new Set(v).size !== v.length) return 'repeated';
  for (const x of v) {
    const code = check(x);
    if (code) return code;
  }
  return null;
};

/** Checks an object with one value per language. An error tells which one: "description.fr". */
const byLangErrors = (field: string, v: unknown, check: (x: unknown, lang: string) => string | null): FieldError[] => {
  if (typeof v !== 'object' || v === null || Array.isArray(v) || !Object.keys(v).length) return [{ field, code: 'invalid_list' }];
  const entries = Object.entries(v);
  if (entries.length > LIMITS.texts) return [{ field, code: 'too_many' }];
  if (entries.some(([lang]) => !LANGUAGES.includes(lang))) return [{ field, code: 'invalid_language' }];
  return entries.flatMap(([lang, x]) => {
    const code = check(x, lang);
    return code ? [{ field: `${field}.${lang}`, code }] : [];
  });
};

export interface Frequency {
  value: string;
  band: 'FM' | 'AM' | 'DAB+';
  area: string;
}

/** Reads "100.3 FM Paris". Null when it is not a frequency of that band. */
export function parseFrequency(raw: unknown): Frequency | null {
  if (typeof raw !== 'string') return null;
  const [, value = '', band = '', area = ''] = /^(\S+) (FM|AM|DAB\+)(?: (\S.*))?$/.exec(raw) ?? [];
  const number = /^\d{2,4}(?:\.\d{1,2})?$/.test(value) ? Number(value) : NaN;
  const ok = band === 'FM' ? number >= 65 && number <= 108 : band === 'AM' ? number >= 148 && number <= 1710 : /^(?:[5-9]|1[0-3])[A-F]$/.test(value);
  if (!ok || (area && textError(area, LIMITS.frequencyArea))) return null;
  return { value, band: band as Frequency['band'], area };
}

export function socialName(raw: string): string | undefined {
  return SOCIAL[new URL(raw).hostname.replace(/^www\./, '')];
}

/** The fields of a station file, in the order they are written. */
export const FIELDS = [
  'name', 'streamUrl', 'homepageUrl', 'type', 'genres', 'description', 'city', 'languages', 'founded', 'owner', 'frequencies', 'wikidata',
  'wikipedia', 'social', 'sources', 'order',
] as const satisfies (keyof StationFile)[];

export function stationErrors(s: StationFile): FieldError[] {
  const errors: FieldError[] = [];
  const add = (field: string, code: string | null) => {
    if (code) errors.push({ field, code });
  };
  for (const k of Object.keys(s)) if (!(FIELDS as readonly string[]).includes(k)) add(k, 'unknown_field');
  add('name', textError(s.name, LIMITS.name));
  add('streamUrl', urlError(s.streamUrl));
  if (s.homepageUrl !== undefined) add('homepageUrl', urlError(s.homepageUrl));
  const check = (field: keyof StationFile, code: (v: unknown) => string | null) => {
    if (s[field] !== undefined) add(field, code(s[field]));
  };
  check('type', (v) => (TYPES.includes(v as string) ? null : 'invalid_type'));
  check('genres', (v) => listError(v, LIMITS.genres, (g) => (GENRES.includes(g as string) ? null : 'invalid_genres')) && 'invalid_genres');
  if (s.description !== undefined) errors.push(...byLangErrors('description', s.description, (x) => textError(x, LIMITS.description)));
  check('city', (v) => textError(v, LIMITS.city));
  check('languages', (v) => listError(v, LIMITS.languages, (l) => (LANGUAGES.includes(l as string) ? null : 'invalid_language')));
  check('founded', (v) => (Number.isInteger(v) && (v as number) >= 1900 && (v as number) <= new Date().getFullYear() ? null : 'invalid_year'));
  check('owner', (v) => textError(v, LIMITS.owner));
  check('frequencies', (v) => listError(v, LIMITS.frequencies, (f) => (parseFrequency(f) ? null : 'invalid_frequency')));
  check('wikidata', (v) => (typeof v === 'string' && /^Q[1-9]\d{0,11}$/.test(v) ? null : 'invalid_wikidata'));
  if (s.wikipedia !== undefined) {
    const isPage = (x: string, lang: string) => new RegExp(`^https://${lang}\\.wikipedia\\.org/wiki/[^?#]+$`).test(x);
    errors.push(...byLangErrors('wikipedia', s.wikipedia, (x, lang) => httpsError(x) ?? (isPage(x as string, lang) ? null : 'invalid_wikipedia')));
  }
  check('social', (v) => listError(v, LIMITS.social, (x) => httpsError(x) ?? (socialName(x as string) ? null : 'invalid_social')));
  check('sources', (v) => listError(v, LIMITS.sources, httpsError));
  if (s.order !== undefined && (!Number.isInteger(s.order) || s.order < 1 || s.order > 9999)) add('order', 'invalid_order');
  return errors;
}

/** Same stream whatever the scheme, the case of the host or a final slash. */
export function streamKey(raw: string): string {
  const u = new URL(raw);
  const port = u.port === '80' || u.port === '443' ? '' : u.port;
  return `${u.hostname}${port && `:${port}`}${u.pathname.replace(/\/+$/, '')}${u.search}`;
}

export const streamHost = (raw: string) => new URL(raw).hostname;

export function slugify(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 48) // room for a suffix when the slug is taken
    .replace(/^-+|-+$/g, '');
}

/** English first, then by code. */
const sortLangs = (codes: string[]) => codes.toSorted((a, b) => Number(b === 'en') - Number(a === 'en') || (a < b ? -1 : 1));

/** Canonical file content, so that a diff only shows what changed. */
export function serializeStation(s: StationFile): string {
  const byLang = (v: ByLang) => Object.fromEntries(sortLangs(Object.keys(v)).map((l) => [l, v[l]]));
  const ordered = { ...s, ...(s.description && { description: byLang(s.description) }), ...(s.wikipedia && { wikipedia: byLang(s.wikipedia) }) };
  return `${JSON.stringify(Object.fromEntries(FIELDS.map((f) => [f, ordered[f]])), null, 2)}\n`;
}

export type CoverExt = 'webp' | 'png' | 'jpg';
export const COVER_TYPES: Record<CoverExt, string> = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg' };

/** Identifies a cover from its bytes only: a file name or a MIME type proves nothing. */
export function inspectCover(b: Uint8Array): { ext: CoverExt; width: number; height: number } | { error: string } {
  if (b.length > LIMITS.coverBytes) return { error: 'cover_too_big' };
  const img = webpSize(b) ?? pngSize(b) ?? jpegSize(b);
  if (!img) return { error: 'cover_type' };
  const { coverMin, coverMax } = LIMITS;
  if (Math.min(img.width, img.height) < coverMin || Math.max(img.width, img.height) > coverMax) return { error: 'cover_dimensions' };
  return img;
}

const ascii = (b: Uint8Array, at: number, len: number) => String.fromCharCode(...b.subarray(at, at + len));
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

function pngSize(b: Uint8Array) {
  if (b.length < 45 || ascii(b, 0, 8) !== '\x89PNG\r\n\x1a\n' || ascii(b, 12, 4) !== 'IHDR') return null;
  if (ascii(b, b.length - 8, 4) !== 'IEND') return null; // cut, or something appended
  return { ext: 'png' as const, width: view(b).getUint32(16), height: view(b).getUint32(20) };
}

function webpSize(b: Uint8Array) {
  if (b.length < 30 || ascii(b, 0, 4) !== 'RIFF' || ascii(b, 8, 4) !== 'WEBP') return null;
  const v = view(b);
  if (v.getUint32(4, true) + 8 !== b.length) return null;
  const u24 = (at: number) => v.getUint16(at, true) | (v.getUint8(at + 2) << 16);
  switch (ascii(b, 12, 4)) {
    case 'VP8 ':
      if (u24(23) !== 0x2a019d) return null;
      return { ext: 'webp' as const, width: v.getUint16(26, true) & 0x3fff, height: v.getUint16(28, true) & 0x3fff };
    case 'VP8L': {
      if (b[20] !== 0x2f) return null;
      const bits = v.getUint32(21, true);
      return { ext: 'webp' as const, width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    case 'VP8X':
      return { ext: 'webp' as const, width: u24(24) + 1, height: u24(27) + 1 };
  }
  return null;
}

function jpegSize(b: Uint8Array) {
  if (b.length < 20 || b[0] !== 0xff || b[1] !== 0xd8 || b[b.length - 2] !== 0xff || b[b.length - 1] !== 0xd9) return null;
  const v = view(b);
  for (let at = 2; at + 9 < b.length; ) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1]!;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { ext: 'jpg' as const, width: v.getUint16(at + 7), height: v.getUint16(at + 5) };
    }
    at += 2 + v.getUint16(at + 2);
  }
  return null;
}

/** One entry of /v1/stations.json, the list that Immerle servers sync. */
export interface PublishedStation {
  id: string;
  name: string;
  streamUrl: string;
  homepageUrl: string;
  country: string;
  genres: string[];
  languages?: string[];
  /** Relative to stations.json; changes with the image. Empty without a cover. */
  cover: string;
  /** The logo has no background of its own, and needs a light one to be readable. */
  coverBackground?: 'light';
}

/** /v1/stations/<slug>.json: everything known about one station. */
export type StationDetails = PublishedStation & Omit<StationFile, 'order' | keyof PublishedStation> & { updated: string };
