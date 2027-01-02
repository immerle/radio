import {
  COUNTRIES, COVER_TYPES, FIELDS, ID_PREFIX, LIMITS, SLUG, inspectCover, serializeStation, slugify, stationErrors, streamKey,
  type ByLang, type FieldError, type PublishedStation, type StationDetails, type StationFile,
} from '../shared/station.ts';
import { readSearch, search, searchKey, syncCatalogue, type Database } from './catalogue.ts';
import { GitHub, GitHubError, NotInstalledError, type Pull, type TreeEntry, type User } from './github.ts';
import { clearCookie, openCookie, sealCookie } from './session.ts';

export interface Env {
  ASSETS: { fetch(req: Request | string): Promise<Response> };
  SUBMIT_LIMITER: { limit(o: { key: string }): Promise<{ success: boolean }> };
  SEARCH_LIMITER: { limit(o: { key: string }): Promise<{ success: boolean }> };
  DB: Database;
  GITHUB_REPO: string;
  /** Comma-separated GitHub user ids that may not contribute. */
  BLOCKED_USER_IDS?: string;
  /** Only set in tests, to talk to a fake GitHub. */
  GITHUB_API_URL?: string;
  GITHUB_WEB_URL?: string;
  // Secrets. Without them the site works, and contributing is off.
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  GITHUB_APP_PRIVATE_KEY?: string;
  SESSION_SECRET?: string;
}

const SESSION_SECONDS = 7 * 24 * 3600;
const OAUTH_SECONDS = 10 * 60;
const MAX_OPEN_PER_USER = 20;
/** One page of the GitHub API: past it, open pull requests need reviews, not company. */
const MAX_OPEN_TOTAL = 100;
/** The cover in base64, and room for the text fields. */
const MAX_BODY = Math.ceil((LIMITS.coverBytes * 4) / 3) + 65_536;

class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields?: FieldError[];
  constructor(status: number, code: string, fields?: FieldError[]) {
    super(code);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

const NO_STORE = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { ...NO_STORE, ...headers } });

function redirect(location: string, ...cookies: string[]): Response {
  const headers = new Headers({ ...NO_STORE, Location: location });
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(null, { status: 302, headers });
}

export default {
  async scheduled(_event: unknown, env: Env): Promise<void> {
    const shards = await syncCatalogue(env.DB, env.ASSETS);
    if (shards) console.log(`search: ${shards} parts updated`);
  },

  async fetch(req: Request, env: Env, ctx?: { waitUntil(p: Promise<unknown>): void }): Promise<Response> {
    const url = new URL(req.url);
    try {
      if (url.pathname === '/v1/search') return await answerSearch(req, env, url, ctx);
      if (!url.pathname.startsWith('/api/')) return await env.ASSETS.fetch(req);
      return await route(req, env, url);
    } catch (e) {
      if (e instanceof NotInstalledError) return json({ error: { code: 'not_open' } }, 503);
      if (e instanceof ApiError) return json({ error: { code: e.code, fields: e.fields } }, e.status);
      console.error(e instanceof Error ? e.message : 'unknown error');
      return json({ error: { code: e instanceof GitHubError ? 'github' : 'internal' } }, e instanceof GitHubError ? 502 : 500);
    }
  },
};

/** Public and the same for everyone, so it is cached. */
async function answerSearch(req: Request, env: Env, url: URL, ctx?: { waitUntil(p: Promise<unknown>): void }): Promise<Response> {
  if (req.method !== 'GET') throw new ApiError(405, 'method_not_allowed');
  const wanted = readSearch(url.searchParams);
  if (!wanted) throw new ApiError(400, 'invalid_search');
  const key = `${url.origin}/v1/search?${searchKey(wanted)}`;
  const cache = (globalThis as unknown as { caches?: { default: Cache } }).caches?.default;
  const known = await cache?.match(key);
  if (known) return known;
  if (!(await env.SEARCH_LIMITER.limit({ key: req.headers.get('CF-Connecting-IP') ?? '' })).success) throw new ApiError(429, 'too_fast');
  const body = await search(env.DB, env.ASSETS, wanted);
  // Nothing found may only mean that the database is being filled.
  const age = body.startsWith('{"version":1,"stations":[]') ? 60 : 3600;
  const res = new Response(body, {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${age}`, 'X-Content-Type-Options': 'nosniff' },
  });
  if (cache) ctx?.waitUntil(cache.put(key, res.clone()));
  return res;
}

async function route(req: Request, env: Env, url: URL): Promise<Response> {
  const { SESSION_SECRET: secret, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, GITHUB_APP_PRIVATE_KEY } = env;
  const configured = !!secret && secret.length >= 32 && !!GITHUB_CLIENT_ID && !!GITHUB_CLIENT_SECRET && !!GITHUB_APP_PRIVATE_KEY;
  const call = `${req.method} ${url.pathname}`;
  if (!configured) {
    if (call === 'GET /api/session') return json({ open: false, user: null });
    throw new ApiError(503, 'not_open');
  }
  const github = new GitHub({
    apiUrl: env.GITHUB_API_URL ?? 'https://api.github.com',
    webUrl: env.GITHUB_WEB_URL ?? 'https://github.com',
    repo: env.GITHUB_REPO,
    clientId: GITHUB_CLIENT_ID,
    clientSecret: GITHUB_CLIENT_SECRET,
    privateKey: GITHUB_APP_PRIVATE_KEY,
  });
  const callback = `${url.origin}/api/auth/callback`;

  const number = Number(/^\/api\/submissions\/([1-9]\d{0,8})$/.exec(url.pathname)?.[1] ?? 0);
  if (number && req.method === 'GET') return json(await readSuggestion(github, await requireUser(req, env, secret), number));
  if (number && req.method === 'POST') {
    const { user, submission, stations } = await receive(req, env, url, secret);
    return json({ submission: pullView(await updateSuggestion(github, user, number, submission, stations)) });
  }

  switch (call) {
    case 'GET /api/session': {
      const user = await openCookie<User>('session', secret, req);
      return json({ open: await github.isInstalled(), user: user && { login: user.login } });
    }

    case 'GET /api/auth/login': {
      const state = crypto.randomUUID();
      const back = safePath(url.searchParams.get('return'));
      return redirect(github.authorizeUrl(callback, state), await sealCookie('oauth', secret, { state, back }, OAUTH_SECONDS));
    }

    case 'GET /api/auth/callback': {
      const pending = await openCookie<{ state: string; back: string }>('oauth', secret, req);
      const code = url.searchParams.get('code');
      if (!pending || !code || url.searchParams.get('state') !== pending.state) {
        return redirect(signInFailed(pending?.back), clearCookie('oauth'));
      }
      let user: User;
      try {
        user = await github.identify(code, callback);
      } catch (e) {
        console.error(e instanceof Error ? e.message : 'sign-in failed');
        return redirect(signInFailed(pending.back), clearCookie('oauth'));
      }
      return redirect(pending.back, clearCookie('oauth'), await sealCookie('session', secret, user, SESSION_SECONDS));
    }

    case 'POST /api/auth/logout':
      requireSameOrigin(req, url);
      return json({}, 200, { 'Set-Cookie': clearCookie('session') });

    case 'GET /api/submissions': {
      const user = await requireUser(req, env, secret);
      const mine = (await github.pulls('all')).filter((p) => isBy(p, user, github));
      return json({ submissions: mine.map(pullView) });
    }

    case 'POST /api/submissions': {
      const { user, submission, stations } = await receive(req, env, url, secret);
      let base: StationDetails | undefined;
      if (submission.slug) {
        const res = await env.ASSETS.fetch(`${url.origin}/v1/stations/${submission.slug}.json`);
        if (res.ok) base = await res.json<StationDetails>();
      }
      return json({ submission: pullView(await submit(github, user, submission, stations, base)) }, 201);
    }
  }
  throw new ApiError(404, 'not_found');
}

/** What every submission goes through before GitHub is asked anything. */
async function receive(req: Request, env: Env, url: URL, secret: string) {
  requireSameOrigin(req, url);
  const user = await requireUser(req, env, secret);
  const submission = await readSubmission(req);
  if (!(await env.SUBMIT_LIMITER.limit({ key: String(user.id) })).success) throw new ApiError(429, 'too_fast');
  const published = await env.ASSETS.fetch(`${url.origin}/v1/stations.json`);
  if (!published.ok) throw new Error(`stations.json answered ${published.status}`);
  const { stations } = await published.json<{ stations: PublishedStation[] }>();
  return { user, submission, stations };
}

/** Browsers always send Origin with a POST, and pages cannot forge it. */
function requireSameOrigin(req: Request, url: URL): void {
  if (req.headers.get('Origin') !== url.origin) throw new ApiError(403, 'bad_origin');
}

async function requireUser(req: Request, env: Env, secret: string): Promise<User> {
  const user = await openCookie<User>('session', secret, req);
  if (!user) throw new ApiError(401, 'signed_out');
  if ((env.BLOCKED_USER_IDS ?? '').split(',').some((id) => id.trim() === String(user.id))) throw new ApiError(403, 'blocked');
  return user;
}

/** Only the form or the home page, in any language, or signing in would be an open redirect. */
function safePath(path: string | null): string {
  return path && /^\/(?:[a-z]{2}\/)?(?:contribute(?:\?[\w=:%&-]*)?)?$/.test(path) ? path : '/contribute';
}

/** Back to the form, in the language it was in. */
const signInFailed = (back = '/contribute') => `${/^\/[a-z]{2}(?=\/)/.exec(back)?.[0] ?? ''}/contribute?error=signin`;

/** A fork may name its branch as it likes: only those of this repository tell who made them. */
const isBy = (p: Pull, user: User, github: GitHub) => p.head.repo?.full_name === github.config.repo && p.head.ref.startsWith(`contrib/${user.id}/`);

const pullView = (p: Pull) => ({
  number: p.number,
  url: p.html_url,
  title: p.title,
  status: p.merged_at ? 'merged' : p.state,
  createdAt: p.created_at,
});

interface Submission {
  /** Set when the submission edits a station. */
  slug: string | null;
  country: string;
  station: StationFile;
  cover: { base64: string; ext: string } | null;
}

async function readBody(req: Request): Promise<unknown> {
  if (!/^application\/json\b/i.test(req.headers.get('Content-Type') ?? '')) throw new ApiError(415, 'invalid_body');
  if (Number(req.headers.get('Content-Length')) > MAX_BODY) throw new ApiError(413, 'too_big');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  const reader = req.body?.getReader();
  try {
    for (;;) {
      const chunk = await reader?.read();
      if (!chunk || chunk.done) break;
      size += chunk.value.length;
      if (size > MAX_BODY) throw new ApiError(413, 'too_big');
      text += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(400, 'invalid_body');
  }
}

async function readSubmission(req: Request): Promise<Submission> {
  const body = await readBody(req);
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new ApiError(400, 'invalid_body');
  const { id, country, cover, ...station } = body as Record<string, unknown>;
  const errors: FieldError[] = stationErrors(station as unknown as StationFile);
  if ('order' in station) errors.push({ field: 'order', code: 'unknown_field' }); // maintainers only
  if (typeof country !== 'string' || !COUNTRIES.includes(country)) errors.push({ field: 'country', code: 'invalid_country' });

  let slug: string | null = null;
  if (id !== undefined) {
    slug = typeof id === 'string' && id.startsWith(ID_PREFIX) ? id.slice(ID_PREFIX.length) : '';
    if (!SLUG.test(slug)) errors.push({ field: 'id', code: 'invalid_id' });
  }

  let image: Submission['cover'] = null;
  if (cover !== undefined) {
    let bytes: Uint8Array | null = null;
    try {
      if (typeof cover === 'string') bytes = Uint8Array.from(atob(cover), (c) => c.charCodeAt(0));
    } catch {
      // Not base64: reported below as a bad image.
    }
    const found = bytes ? inspectCover(bytes) : { error: 'cover_type' };
    if ('error' in found) errors.push({ field: 'cover', code: found.error });
    else image = { base64: cover as string, ext: found.ext };
  }
  if (errors.length) throw new ApiError(422, 'invalid', errors);
  return { slug, country: country as string, station: station as unknown as StationFile, cover: image };
}

/**
 * What the contributor changed, on top of the file as it is now. The form was
 * filled from the deployed site, which may be older than main: a field left as it
 * was there must not undo what was merged since. Each language counts as a field.
 */
function mergeEdit(current: StationFile, edited: StationFile, base: StationDetails | undefined): StationFile {
  const same = (a: unknown, b: unknown) => serializeValue(a) === serializeValue(b);
  const byLang = (now: ByLang = {}, mine: ByLang = {}, was: ByLang = {}) => {
    const langs = Object.keys({ ...now, ...mine });
    const merged = langs.map((l) => [l, base && mine[l] === was[l] ? now[l] : mine[l]]).filter(([, v]) => v !== undefined);
    return merged.length ? (Object.fromEntries(merged) as ByLang) : undefined;
  };
  const pick = (f: keyof StationFile) => {
    if (f === 'description' || f === 'wikipedia') return byLang(current[f], edited[f], base?.[f]);
    return f === 'order' || (base && same(edited[f], base[f as keyof StationDetails])) ? current[f] : edited[f];
  };
  return Object.fromEntries(FIELDS.map((f) => [f, pick(f)]).filter(([, v]) => v !== undefined)) as unknown as StationFile;
}

/** Published stations have "" and [] where files have nothing. */
const serializeValue = (v: unknown) => {
  if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) return '';
  return JSON.stringify(v, typeof v === 'object' && !Array.isArray(v) ? Object.keys(v as object).sort() : undefined);
};

function refuseDuplicate(station: StationFile, published: PublishedStation[], id: string | null): void {
  const key = streamKey(station.streamUrl);
  const same = published.find((p) => p.id !== id && streamKey(p.streamUrl) === key);
  if (same) throw new ApiError(409, 'duplicate', [{ field: 'streamUrl', code: `duplicate:${same.name}` }]);
}

async function submit(github: GitHub, user: User, s: Submission, published: PublishedStation[], base?: StationDetails): Promise<Pull> {
  refuseDuplicate(s.station, published, s.slug && ID_PREFIX + s.slug);

  const open = await github.pulls('open');
  if (open.length >= MAX_OPEN_TOTAL) throw new ApiError(429, 'queue_full');
  if (open.filter((p) => isBy(p, user, github)).length >= MAX_OPEN_PER_USER) throw new ApiError(429, 'too_many_open');

  const { commit, files } = await github.branch('main');
  const slugs = stationsIn(files);
  let slug: string;
  let station = s.station;
  const existing = s.slug ? slugs.get(s.slug) : undefined;
  if (s.slug) {
    slug = s.slug;
    if (!existing) throw new ApiError(404, 'unknown_station');
    const before = await github.readText(files.get(existing.json)!);
    station = mergeEdit(JSON.parse(before) as StationFile, station, base);
    // Same rule for the country, which is the folder.
    if (base?.country === s.country) s.country = existing.country;
    if (existing.country === s.country && !s.cover && serializeStation(station) === before) throw new ApiError(422, 'no_change');
  } else {
    slug = freeSlug(station, s.country, slugs);
  }
  return github.propose({
    parent: commit,
    branch: `contrib/${user.id}/${slug}-${crypto.randomUUID().slice(0, 8)}`,
    entries: await changes(github, files, existing, slug, station, s),
    ...describe(user, slug, station, s, !!s.slug),
    author: user,
  });
}

/** A suggestion that is still in review, with its files as they are on its branch. */
async function openSuggestion(github: GitHub, user: User, number: number) {
  const pull = await github.pull(number).catch((e) => {
    if (e instanceof GitHubError && e.status === 404) return undefined;
    throw e;
  });
  const slug = /^contrib\/\d+\/([a-z0-9-]+)-[0-9a-f]{8}$/.exec(pull?.head.ref ?? '')?.[1];
  // Only its author may open it, whoever else signs in.
  if (!pull || !slug || pull.state !== 'open' || !isBy(pull, user, github)) throw new ApiError(404, 'not_editable');
  const { commit, files } = await github.branch(pull.head.ref);
  const existing = stationsIn(files).get(slug);
  if (!existing) throw new ApiError(404, 'not_editable');
  return { pull, slug, commit, files, existing, before: await github.readText(files.get(existing.json)!) };
}

async function readSuggestion(github: GitHub, user: User, number: number) {
  const { pull, files, existing, before } = await openSuggestion(github, user, number);
  const { order: _, ...station } = JSON.parse(before) as StationFile;
  const type = COVER_TYPES[existing.cover?.split('.').pop() as keyof typeof COVER_TYPES];
  const cover = existing.cover ? `data:${type};base64,${await github.readBase64(files.get(existing.cover)!)}` : '';
  return { submission: pullView(pull), station: { ...station, country: existing.country }, cover };
}

/** One more commit on the branch of the suggestion. */
async function updateSuggestion(github: GitHub, user: User, number: number, s: Submission, published: PublishedStation[]): Promise<Pull> {
  const { pull, slug, commit, files, existing, before } = await openSuggestion(github, user, number);
  refuseDuplicate(s.station, published, ID_PREFIX + slug);
  const { order } = JSON.parse(before) as StationFile;
  const station = { ...s.station, ...(order !== undefined && { order }) };
  if (existing.country === s.country && !s.cover && serializeStation(station) === before) throw new ApiError(422, 'no_change');
  return github.update({
    number,
    parent: commit,
    branch: pull.head.ref,
    entries: await changes(github, files, existing, slug, station, s),
    ...describe(user, slug, station, s, pull.title.startsWith('fix')),
    author: user,
  });
}

interface StationPaths {
  country: string;
  json: string;
  cover?: string;
}

function stationsIn(files: Map<string, string>): Map<string, StationPaths> {
  const found = new Map<string, StationPaths>();
  for (const path of files.keys()) {
    const [, country = '', slug = ''] = /^stations\/([a-z]{2,3})\/([a-z0-9-]+)\.json$/.exec(path) ?? [];
    if (!slug) continue;
    const cover = ['webp', 'png', 'jpg'].map((ext) => `stations/${country}/${slug}.${ext}`).find((p) => files.has(p));
    found.set(slug, { country, json: path, cover });
  }
  return found;
}

/** What to write and remove so that the station is as submitted, in the folder of its country. */
async function changes(github: GitHub, files: Map<string, string>, now: StationPaths | undefined, slug: string, station: StationFile, s: Submission): Promise<TreeEntry[]> {
  const file = { mode: '100644', type: 'blob' } as const;
  const path = `stations/${s.country}/${slug}`;
  const entries: TreeEntry[] = [{ ...file, path: `${path}.json`, content: serializeStation(station) }];
  if (s.cover) entries.push({ ...file, path: `${path}.${s.cover.ext}`, sha: await github.createBlob(s.cover.base64) });
  else if (now?.cover && now.country !== s.country) entries.push({ ...file, path: `${path}.${now.cover.split('.').pop()}`, sha: files.get(now.cover)! });
  const kept = new Set(entries.map((e) => e.path));
  if (now?.country === s.country && !s.cover && now.cover) kept.add(now.cover);
  for (const old of [now?.json, now?.cover]) if (old && !kept.has(old)) entries.push({ ...file, path: old, sha: null });
  return entries;
}

function describe(user: User, slug: string, station: StationFile, s: Submission, edit: boolean): { title: string; body: string } {
  // Letters, digits and a few signs: no mention, issue number or link gets through.
  const name = station.name.replace(/[^\p{L}\p{M}\p{N} .,&'+()!-]/gu, ' ').replace(/\s+/g, ' ').trim() || slug;
  return {
    title: edit ? `fix(stations): update ${name} (${s.country})` : `feat(stations): add ${name} (${s.country})`,
    // The contributor's text only appears in a code block, where GitHub renders nothing.
    body: [
      `Proposed by @${user.login} on [radio.immerle.com](https://radio.immerle.com/contribute).`,
      '',
      `Id: \`${ID_PREFIX}${slug}\`, country: \`${s.country}\`, ${s.cover ? 'new cover' : 'no new cover'}.`,
      '',
      '```json',
      serializeStation(station).trimEnd(),
      '```',
      '',
      'Before merging, check that the stream plays, that it is the official one, and that the logo is the right one.',
    ].join('\n'),
  };
}

function freeSlug(station: StationFile, country: string, taken: Map<string, unknown>): string {
  const base = slugify(station.name) || slugify(new URL(station.streamUrl).hostname);
  const candidates = [base, `${base}-${country}`, ...Array.from({ length: 8 }, (_, i) => `${base}-${i + 2}`)];
  const free = candidates.find((c) => !taken.has(c));
  if (!free) throw new ApiError(409, 'name_taken', [{ field: 'name', code: 'name_taken' }]);
  return free;
}
