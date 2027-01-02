import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeEach, test } from 'node:test';
import { serializeStation, type StationFile } from '../shared/station.ts';
import worker, { type Env } from '../worker/index.ts';
import { sealCookie } from '../worker/session.ts';

const ORIGIN = 'https://radio.immerle.com';
const SECRET = 's'.repeat(40);
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const nrjCover = readFileSync(new URL('../stations/fr/nrj.webp', import.meta.url).pathname);

const published = [
  { id: 'builtin:nrj', name: 'NRJ', streamUrl: 'https://nrj.example.org/live', homepageUrl: '', country: 'fr', genres: [], cover: '' },
];
const nrj = { name: 'NRJ', streamUrl: 'https://nrj.example.org/live' };
/** The file on main, and what the site was built from. */
let nrjFile: StationFile;
let deployed: object;

interface Call {
  method: string;
  path: string;
  auth: string;
  body: any;
}
const BRANCH = 'contrib/42/ouest-0123abcd';
const ours = { full_name: 'immerle/radio' };
const ouest = { name: 'Radio Ouest', streamUrl: 'https://ouest.example.org/live' };
/** Pull request 9, by alice and in review. */
let suggestion: any;
let calls: Call[] = [];
let pulls: unknown[] = [];
let failPull = false;
let allowed = true;
let installation = 200;

const env: Env = {
  ASSETS: { fetch: async (req) => (String(req).endsWith('/nrj.json') ? Response.json(deployed) : Response.json({ version: 1, stations: published })) },
  SUBMIT_LIMITER: { limit: async () => ({ success: allowed }) },
  SEARCH_LIMITER: { limit: async () => ({ success: true }) },
  DB: undefined as never, // see catalogue.test.ts
  GITHUB_REPO: 'immerle/radio',
  GITHUB_CLIENT_ID: 'Iv1.test',
  GITHUB_CLIENT_SECRET: 'client-secret',
  GITHUB_APP_PRIVATE_KEY: privateKey.export({ type: 'pkcs1', format: 'pem' }) as string,
  SESSION_SECRET: SECRET,
};

globalThis.fetch = async (input, init) => {
  const url = new URL(String(input));
  const path = url.pathname.replace('/repos/immerle/radio/', '') + url.search;
  const method = init?.method ?? 'GET';
  const body = init?.body ? JSON.parse(init.body as string) : undefined;
  calls.push({ method, path, auth: new Headers(init?.headers).get('Authorization') ?? '', body });
  const routes: Record<string, () => Response> = {
    'POST /login/oauth/access_token': () => Response.json(body.code === 'good' ? { access_token: 'user-token' } : { error: 'bad_verification_code' }),
    'GET /user': () => Response.json({ id: 42, login: 'alice' }),
    'GET installation': () => Response.json({ id: 7 }, { status: installation }),
    'POST /app/installations/7/access_tokens': () => Response.json({ token: 'app-token', expires_at: new Date(Date.now() + 3_600_000).toISOString() }),
    'GET git/ref/heads/main': () => Response.json({ object: { sha: 'main-sha' } }),
    'GET git/trees/main-sha?recursive=1': () =>
      Response.json({ tree: [['stations/fr/nrj.json', 'nrj-json'], ['stations/fr/nrj.webp', 'nrj-cover']].map(([path, sha]) => ({ path, sha, type: 'blob' })) }),
    'GET git/blobs/nrj-json': () => Response.json({ content: Buffer.from(serializeStation(nrjFile)).toString('base64') }),
    'POST git/blobs': () => Response.json({ sha: 'new-cover' }),
    'POST git/trees': () => Response.json({ sha: 'new-tree' }),
    'POST git/commits': () => Response.json({ sha: 'new-commit' }),
    'POST git/refs': () => Response.json({}),
    'GET pulls/9': () => Response.json(suggestion),
    [`GET git/ref/heads/${BRANCH}`]: () => Response.json({ object: { sha: 'branch-sha' } }),
    'GET git/trees/branch-sha?recursive=1': () =>
      Response.json({ tree: [['stations/fr/nrj.json', 'nrj-json'], ['stations/fr/ouest.json', 'ouest-json'], ['stations/fr/ouest.webp', 'ouest-cover']].map(([path, sha]) => ({ path, sha, type: 'blob' })) }),
    'GET git/blobs/ouest-json': () => Response.json({ content: Buffer.from(serializeStation(ouest)).toString('base64') }),
    'GET git/blobs/ouest-cover': () => Response.json({ content: nrjCover.toString('base64') }),
    [`PATCH git/refs/heads/${BRANCH}`]: () => Response.json({}),
    'PATCH pulls/9': () => Response.json({ ...suggestion, title: body.title }),
    'POST pulls': () =>
      failPull
        ? new Response('{}', { status: 422 })
        : Response.json({ number: 12, html_url: 'https://github.com/immerle/radio/pull/12', title: body.title, state: 'open', merged_at: null, created_at: '', head: { ref: body.head } }),
  };
  if (method === 'GET' && path.startsWith('pulls?')) return Response.json(pulls);
  if (method === 'DELETE') return new Response(null, { status: 204 });
  return (routes[`${method} ${path}`] ?? (() => new Response('{}', { status: 404 })))();
};

beforeEach(() => {
  calls = [];
  pulls = [];
  failPull = false;
  allowed = true;
  installation = 200;
  suggestion = { number: 9, html_url: 'u', title: 'feat(stations): add Radio Ouest (fr)', state: 'open', merged_at: null, created_at: '', head: { ref: BRANCH, repo: ours } };
  nrjFile = { ...nrj, order: 1 };
  deployed = { ...published[0], ...nrj };
});

const cookieOf = (setCookie: string) => setCookie.split(';')[0]!;
const session = async () => cookieOf(await sealCookie('session', SECRET, { id: 42, login: 'alice' }, 60));
const valid = { name: 'FIP Reggae', streamUrl: 'https://fip.example.org/reggae.mp3', country: 'fr' };
const writes = () => calls.filter((c) => c.method !== 'GET' && !c.path.startsWith('/'));
const sent = (path: string) => calls.find((c) => c.method === 'POST' && c.path === path)?.body;

async function submit(body: unknown, headers: Record<string, string> = {}, e: Env = env, path = '') {
  const res = await worker.fetch(
    new Request(`${ORIGIN}/api/submissions${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: await session(), ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    e,
  );
  return { status: res.status, body: (await res.json()) as any };
}

test('a new station becomes a commit of the contributor and a pull request', async () => {
  const res = await submit({ ...valid, genres: ['reggae'], cover: nrjCover.toString('base64') });
  assert.equal(res.status, 201);
  assert.deepEqual(res.body.submission, { number: 12, url: 'https://github.com/immerle/radio/pull/12', title: 'feat(stations): add FIP Reggae (fr)', status: 'open', createdAt: '' });

  const tree = sent('git/trees');
  assert.equal(tree.base_tree, 'main-sha');
  assert.deepEqual(tree.tree.map((e: any) => [e.path, e.sha]), [['stations/fr/fip-reggae.json', undefined], ['stations/fr/fip-reggae.webp', 'new-cover']]);
  assert.equal(tree.tree[0].content, '{\n  "name": "FIP Reggae",\n  "streamUrl": "https://fip.example.org/reggae.mp3",\n  "genres": [\n    "reggae"\n  ]\n}\n');
  const commit = sent('git/commits');
  assert.deepEqual(commit.author, { name: 'alice', email: '42+alice@users.noreply.github.com' });
  assert.deepEqual(commit.parents, ['main-sha']);
  assert.match(sent('git/refs').ref, /^refs\/heads\/contrib\/42\/fip-reggae-[0-9a-f]{8}$/);
  const pull = sent('pulls');
  assert.equal(pull.base, 'main');
  assert.match(pull.body, /^Proposed by @alice /);
  assert.ok(writes().every((c) => c.auth === 'Bearer app-token'));
});

test('the app token is asked with a valid JWT, for one repository and two permissions', async () => {
  // Another API address, so that the token cached by the other tests is not used.
  await submit(valid, {}, { ...env, GITHUB_API_URL: 'https://other.example' });
  const asked = calls.find((c) => c.path.endsWith('/access_tokens'))!;
  assert.deepEqual(asked.body, { repositories: ['radio'], permissions: { contents: 'write', pull_requests: 'write' } });
  const [head, payload, signature] = asked.auth.replace('Bearer ', '').split('.');
  assert.ok(verify('RSA-SHA256', Buffer.from(`${head}.${payload}`), publicKey, Buffer.from(signature!, 'base64url')));
  assert.equal(JSON.parse(Buffer.from(payload!, 'base64url').toString()).iss, 'Iv1.test');
});

test('an edit keeps the order, and moves the files with the country', async () => {
  const res = await submit({ id: 'builtin:nrj', name: 'NRJ Suisse', streamUrl: 'https://nrj.example.org/live', country: 'ch' });
  assert.equal(res.status, 201);
  const entries = sent('git/trees').tree.map((e: any) => [e.path, e.sha === undefined ? JSON.parse(e.content).order : e.sha]);
  assert.deepEqual(new Map(entries), new Map<string, unknown>([
    ['stations/fr/nrj.json', null],
    ['stations/fr/nrj.webp', null],
    ['stations/ch/nrj.webp', 'nrj-cover'],
    ['stations/ch/nrj.json', 1],
  ]));
});

test('an edit only changes the fields that the contributor changed', async () => {
  // main moved on since the site was deployed: a city, and another founding year.
  nrjFile = { ...nrj, genres: ['hits'], city: 'Paris', founded: 1981, owner: 'Old', order: 1 };
  deployed = { ...published[0], ...nrj, genres: ['hits'], founded: 1980, owner: 'Old' };
  const res = await submit({ ...nrj, id: 'builtin:nrj', country: 'fr', genres: ['hits'], founded: 1980, description: { en: 'Hits.' } });
  assert.equal(res.status, 201);
  const file = JSON.parse(sent('git/trees').tree[0].content);
  assert.deepEqual(file, { ...nrj, genres: ['hits'], description: { en: 'Hits.' }, city: 'Paris', founded: 1981, order: 1 });
});

test('an edit in one language keeps what was merged since in the others', async () => {
  nrjFile = { ...nrj, description: { en: 'New.', fr: 'Neuf.' } };
  deployed = { ...published[0], ...nrj, description: { en: 'Old.' } };
  const res = await submit({ ...nrj, id: 'builtin:nrj', country: 'fr', description: { en: 'Old.', ja: 'ラジオ' } });
  assert.equal(res.status, 201);
  assert.deepEqual(JSON.parse(sent('git/trees').tree[0].content).description, { en: 'New.', fr: 'Neuf.', ja: 'ラジオ' });
});

test('refused submissions never write to GitHub', async (t) => {
  const field = (f: string, code: string) => (r: any) => assert.deepEqual(r.body.error.fields, [{ field: f, code }]);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const cases: [string, unknown, Record<string, string>, number, ((r: any) => void)?][] = [
    ['no session', valid, { Cookie: '' }, 401],
    ['tampered session', valid, { Cookie: `${(await session()).slice(0, -3)}AAA` }, 401],
    ['OAuth cookie used as a session', valid, { Cookie: cookieOf(await sealCookie('oauth', SECRET, { id: 42, login: 'alice' }, 60)).replace('oauth', 'session') }, 401],
    ['expired session', valid, { Cookie: cookieOf(await sealCookie('session', SECRET, { id: 42, login: 'alice' }, -1)) }, 401],
    ['other origin', valid, { Origin: 'https://evil.example' }, 403],
    ['form content type', valid, { 'Content-Type': 'text/plain' }, 415],
    ['not JSON', '{', {}, 400],
    ['oversized body', { ...valid, cover: 'A'.repeat(400_000) }, {}, 413],
    ['javascript URL', { ...valid, streamUrl: 'javascript:alert(1)' }, {}, 422, field('streamUrl', 'invalid_url')],
    ['credentials in URL', { ...valid, streamUrl: 'https://a:b@c.example.org/' }, {}, 422, field('streamUrl', 'invalid_url')],
    ['loopback', { ...valid, streamUrl: 'http://2130706433/' }, {}, 422, field('streamUrl', 'private_host')],
    ['HTML in the name', { ...valid, name: '<img src=x>' }, {}, 422, field('name', 'invalid_text')],
    ['hidden characters', { ...valid, name: 'FIP\u202e' }, {}, 422, field('name', 'invalid_text')],
    ['traversal in the country', { ...valid, country: '../../.github' }, {}, 422, field('country', 'invalid_country')],
    ['traversal in the id', { ...valid, id: 'builtin:../../x' }, {}, 422, field('id', 'invalid_id')],
    ['unknown field', { ...valid, path: 'x' }, {}, 422, field('path', 'unknown_field')],
    ['HTML in a description', { ...valid, description: { en: 'a <b>b</b>' } }, {}, 422, field('description.en', 'invalid_text')],
    ['description that is too long', { ...valid, description: { fr: 'a'.repeat(601) } }, {}, 422, field('description.fr', 'too_long')],
    ['description in another language', { ...valid, description: { __html: 'x' } }, {}, 422],
    ['link without https', { ...valid, sources: ['http://example.org/'] }, {}, 422, field('sources', 'https_only')],
    ['script as a source', { ...valid, sources: ['javascript:alert(1)'] }, {}, 422],
    ['another site as Wikipedia', { ...valid, wikipedia: { en: 'https://en.wikipedia.org.evil.com/wiki/X' } }, {}, 422, field('wikipedia.en', 'invalid_wikipedia')],
    ['another site as a social network', { ...valid, social: ['https://evil.com/x.com'] }, {}, 422, field('social', 'invalid_social')],
    ['unknown type', { ...valid, type: 'pirate' }, {}, 422, field('type', 'invalid_type')],
    ['year to come', { ...valid, founded: 3000 }, {}, 422, field('founded', 'invalid_year')],
    ['order set by a contributor', { ...valid, order: 1 }, {}, 422, field('order', 'unknown_field')],
    ['SVG cover', { ...valid, cover: btoa('<svg xmlns="http://www.w3.org/2000/svg"/>') }, {}, 422, field('cover', 'cover_type')],
    ['HTML after a PNG', { ...valid, cover: Buffer.concat([png, Buffer.from('<script>')]).toString('base64') }, {}, 422, field('cover', 'cover_type')],
    ['tiny cover', { ...valid, cover: png.toString('base64') }, {}, 422, field('cover', 'cover_dimensions')],
    ['heavy cover', { ...valid, cover: Buffer.alloc(151_000).toString('base64') }, {}, 422, field('cover', 'cover_too_big')],
    ['same stream', { ...valid, streamUrl: 'http://NRJ.example.org/live/' }, {}, 409, field('streamUrl', 'duplicate:NRJ')],
    ['unknown station', { ...valid, id: 'builtin:nope' }, {}, 404],
    ['edit without a change', { id: 'builtin:nrj', name: 'NRJ', streamUrl: 'https://nrj.example.org/live', country: 'fr' }, {}, 422],
  ];
  for (const [name, body, headers, status, check] of cases) {
    await t.test(name, async () => {
      calls = [];
      const res = await submit(body, headers);
      assert.equal(res.status, status, JSON.stringify(res.body));
      check?.(res);
      assert.deepEqual(writes(), []);
    });
  }
});

test('limits: per minute, per user, in total, and blocked users', async () => {
  allowed = false;
  assert.equal((await submit(valid)).body.error.code, 'too_fast');
  allowed = true;
  pulls = Array.from({ length: 20 }, () => ({ head: { ref: 'contrib/42/x', repo: ours } }));
  assert.equal((await submit(valid)).body.error.code, 'too_many_open');
  pulls = Array.from({ length: 100 }, () => ({ head: { ref: 'contrib/421/x', repo: ours } }));
  assert.equal((await submit(valid)).body.error.code, 'queue_full');
  pulls = [];
  assert.equal((await submit(valid, {}, { ...env, BLOCKED_USER_IDS: '1, 42' })).body.error.code, 'blocked');
  assert.deepEqual(writes(), []);
});

test('text of the contributor cannot ping, close issues or leave its code block', async () => {
  await submit({ ...valid, name: '@everyone closes immerle/immerle#1 [x](http://y)' });
  const pull = sent('pulls');
  assert.equal(pull.title, 'feat(stations): add everyone closes immerle immerle 1 x (http y) (fr)');
  assert.equal(sent('git/commits').message, pull.title);
  assert.ok(pull.body.indexOf('@everyone') > pull.body.indexOf('```json'));
  assert.equal(pull.body.split('```').length, 3);
});

test('the branch is removed when the pull request cannot be opened', async () => {
  failPull = true;
  const res = await submit(valid);
  assert.equal(res.status, 502);
  assert.match(calls.find((c) => c.method === 'DELETE')!.path, /^git\/refs\/heads\/contrib\/42\/fip-reggae-/);
});

test('signing in: state is checked, no scope is asked, and the way back stays on the site', async () => {
  const get = (path: string, cookie = '') => worker.fetch(new Request(ORIGIN + path, { headers: { Cookie: cookie } }), env);
  const login = await get('/api/auth/login?return=/contribute?id=builtin:nrj');
  const to = new URL(login.headers.get('Location')!);
  assert.equal(to.origin + to.pathname, 'https://github.com/login/oauth/authorize');
  assert.equal(to.searchParams.has('scope'), false);
  assert.equal(to.searchParams.get('redirect_uri'), `${ORIGIN}/api/auth/callback`);
  const state = to.searchParams.get('state')!;
  const oauth = cookieOf(login.headers.get('Set-Cookie')!);

  const ok = await get(`/api/auth/callback?code=good&state=${state}`, oauth);
  assert.equal(ok.headers.get('Location'), '/contribute?id=builtin:nrj');
  const set = ok.headers.getSetCookie().find((c) => c.startsWith('__Host-radio-session'))!;
  assert.match(set, /; HttpOnly; Secure; SameSite=Lax$/);
  assert.deepEqual(await (await get('/api/session', cookieOf(set))).json(), { open: true, user: { login: 'alice' } });

  for (const [query, cookie] of [[`code=good&state=${state}`, ''], ['code=good&state=other', oauth], [`code=bad&state=${state}`, oauth], [`error=access_denied&state=${state}`, oauth]]) {
    const res = await get(`/api/auth/callback?${query}`, cookie);
    assert.equal(res.headers.get('Location'), '/contribute?error=signin');
    assert.equal(res.headers.getSetCookie().some((c) => c.startsWith('__Host-radio-session')), false);
  }
  const german = await get('/api/auth/login?return=/de/contribute');
  assert.equal((await get('/api/auth/callback?code=bad', cookieOf(german.headers.get('Set-Cookie')!))).headers.get('Location'), '/de/contribute?error=signin');
  for (const path of ['//evil.example', 'https://evil.example', '/\\evil.example', '/contribute/../..//evil.example']) {
    const res = await get(`/api/auth/login?return=${encodeURIComponent(path)}`);
    const s = new URL(res.headers.get('Location')!).searchParams.get('state');
    const back = await get(`/api/auth/callback?code=good&state=${s}`, cookieOf(res.headers.get('Set-Cookie')!));
    assert.equal(back.headers.get('Location'), '/contribute');
  }
});

test('only the pull requests of the user are listed', async () => {
  const pull = (ref: string, over: object) => ({ number: 1, html_url: 'u', title: 't', state: 'closed', merged_at: null, created_at: '', head: { ref, repo: ours }, ...over });
  const fork = { head: { ref: 'contrib/42/d', repo: { full_name: 'mallory/radio' } } };
  pulls = [pull('', fork), pull('contrib/42/a', { merged_at: 'x' }), pull('contrib/42/b', {}), pull('contrib/421/c', {}), pull('fix/ci', {})];
  const res = await worker.fetch(new Request(`${ORIGIN}/api/submissions`, { headers: { Cookie: await session() } }), env);
  const { submissions } = (await res.json()) as any;
  assert.deepEqual(submissions.map((s: any) => s.status), ['merged', 'closed']);
});

test('the author of a suggestion in review can read and change it', async () => {
  const res = await worker.fetch(new Request(`${ORIGIN}/api/submissions/9`, { headers: { Cookie: await session() } }), env);
  const read = (await res.json()) as any;
  assert.deepEqual(read.station, { ...ouest, country: 'fr' });
  assert.equal(read.cover, `data:image/webp;base64,${nrjCover.toString('base64')}`);

  assert.equal((await submit({ ...ouest, country: 'fr' }, {}, env, '/9')).body.error.code, 'no_change');
  assert.deepEqual(writes(), []);
  const sentBack = await submit({ ...ouest, city: 'Nantes', country: 'ch' }, {}, env, '/9');
  assert.equal(sentBack.body.submission.title, 'feat(stations): add Radio Ouest (ch)');
  assert.deepEqual(new Map(sent('git/trees').tree.map((e: any) => [e.path, e.sha === undefined ? JSON.parse(e.content).city : e.sha])), new Map<string, unknown>([
    ['stations/ch/ouest.json', 'Nantes'],
    ['stations/ch/ouest.webp', 'ouest-cover'],
    ['stations/fr/ouest.json', null],
    ['stations/fr/ouest.webp', null],
  ]));
  assert.deepEqual(sent('git/commits').parents, ['branch-sha']);
  assert.deepEqual(calls.find((c) => c.path === `git/refs/heads/${BRANCH}`)!.body, { sha: 'new-commit', force: false });
  assert.equal(sent('pulls'), undefined);
});

test('a suggestion of someone else, from a fork or already reviewed stays closed', async () => {
  const open = suggestion;
  for (const other of [
    { ...open, head: { ref: 'contrib/421/ouest-0123abcd', repo: ours } },
    { ...open, head: { ref: BRANCH, repo: { full_name: 'mallory/radio' } } },
    { ...open, head: { ref: BRANCH, repo: null } },
    { ...open, head: { ref: 'main', repo: ours } },
    { ...open, state: 'closed' },
  ]) {
    suggestion = other;
    const read = await worker.fetch(new Request(`${ORIGIN}/api/submissions/9`, { headers: { Cookie: await session() } }), env);
    assert.equal(read.status, 404);
    assert.equal((await submit({ ...ouest, city: 'Nantes', country: 'fr' }, {}, env, '/9')).body.error.code, 'not_editable');
  }
  assert.equal((await submit({ ...ouest, country: 'fr' }, { Origin: 'https://evil.example' }, env, '/9')).status, 403);
  assert.equal((await submit({ ...ouest, country: 'fr' }, { Cookie: '' }, env, '/9')).status, 401);
  assert.deepEqual(writes(), []);
});

test('without its secrets the site says that contributing is off', async () => {
  const off = { ...env, SESSION_SECRET: undefined };
  const res = await worker.fetch(new Request(`${ORIGIN}/api/session`), off);
  assert.deepEqual(await res.json(), { open: false, user: null });
  assert.equal((await submit(valid, {}, off)).status, 503);
});

test('without the app on the repository, suggestions are closed rather than broken', async () => {
  // Other API addresses, so that nothing cached by the other tests is used.
  const ask = async (e: Env, path: string) => worker.fetch(new Request(ORIGIN + path, { headers: { Cookie: await session() } }), e);
  const missing = { ...env, GITHUB_API_URL: 'https://missing.example' };
  installation = 404;
  assert.deepEqual(await (await ask(missing, '/api/session')).json(), { open: false, user: { login: 'alice' } });
  const asked = calls.length;
  assert.equal((await ask(missing, '/api/submissions')).status, 503);
  assert.equal((await submit(valid, {}, missing)).body.error.code, 'not_open');
  assert.equal(calls.length, asked, 'the answer is remembered');

  installation = 500;
  const down = { ...env, GITHUB_API_URL: 'https://down.example' };
  assert.equal(((await (await ask(down, '/api/session')).json()) as any).open, true);
  assert.equal((await ask(down, '/api/submissions')).status, 502);
});
