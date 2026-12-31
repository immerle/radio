import { LIMITS, SITE_LANGS, stationErrors, type FieldError, type SiteLang, type StationDetails, type StationFile } from '../../shared/station.ts';
import { formText } from '../../pages/text-form.ts';
import { $, fillCover, h, lang } from './dom.ts';
import { play, stop } from './player.ts';

const t = formText(lang);
type Key = Parameters<typeof t>[0];

interface Pull {
  number: number;
  url: string;
  title: string;
  status: 'open' | 'merged' | 'closed';
}

const form = $<HTMLFormElement>('#form');
const send = $<HTMLButtonElement>('#send');
const test = $<HTMLButtonElement>('#test');
const params = new URLSearchParams(location.search);
const id = params.get('id');
const draftKey = `draft:${id ?? ''}`;
let cover: { base64: string; url: string } | undefined;

type TextField = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const input = (name: string) => form.elements.namedItem(name) as TextField;
const languages = [...form.querySelectorAll<HTMLSelectElement>('#languages select')];
const checkedGenres = () => [...form.querySelectorAll<HTMLInputElement>('#genres input:checked')].map((c) => c.value);

class ApiFailure extends Error {
  readonly fields: FieldError[];
  constructor(code: string, fields: FieldError[] = []) {
    super(code);
    this.fields = fields;
  }
}

async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/${path}`, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiFailure(data.error?.code ?? 'unknown', data.error?.fields);
  return data as T;
}

const message = (code: string) => {
  const [kind = '', ...name] = code.split(':');
  try {
    return t(`error.${kind}` as Key, { name: name.join(':') });
  } catch {
    return t('error.unknown'); // a code that this version of the page does not know
  }
};

function notice(text: string): void {
  $('#notice').replaceChildren(...(text ? [h('p', { class: 'notice' }, text)] : []));
}

/** Shows each error under its field, and moves to the first one. */
function showErrors(errors: FieldError[]): void {
  for (const el of form.querySelectorAll('.error')) el.remove();
  for (const el of form.querySelectorAll('[aria-invalid]')) {
    el.removeAttribute('aria-invalid');
    el.removeAttribute('aria-errormessage');
  }
  let first: HTMLElement | undefined;
  for (const { field, code } of errors) {
    const el = form.querySelector<HTMLElement>(`#${CSS.escape(field === 'description' || field === 'wikipedia' ? `${field}En` : field)}`);
    if (!el) continue;
    el.closest('details')?.setAttribute('open', '');
    el.closest('.field')!.append(h('p', { class: 'error', id: `${field}-error` }, message(code)));
    el.setAttribute('aria-invalid', 'true');
    el.setAttribute('aria-errormessage', `${field}-error`);
    first ??= el;
  }
  first?.focus();
}

const capital = (l: SiteLang) => (l === 'en' ? 'En' : 'Fr');
const textOf = (name: string) => input(name).value.trim().normalize('NFC');
/** Lines of a text area, or nothing when it is empty. */
const linesOf = (name: string) => {
  const lines = textOf(name).split('\n').map((l) => l.trim().replace(/\s+/g, ' ')).filter(Boolean);
  return lines.length ? lines : undefined;
};
const byLang = (name: string, clean = (v: string) => v) => {
  const entries = SITE_LANGS.map((l) => [l, clean(textOf(name + capital(l)))]).filter(([, v]) => v);
  return entries.length ? (Object.fromEntries(entries) as Partial<Record<SiteLang, string>>) : undefined;
};

/** The form as a station file. Empty fields are left out. */
function read(): StationFile & { country: string } {
  const genres = checkedGenres();
  const spoken = [...new Set(languages.map((l) => l.value).filter(Boolean))];
  const year = textOf('founded');
  const data: StationFile & { country: string } = {
    name: textOf('name'),
    streamUrl: textOf('streamUrl'),
    homepageUrl: textOf('homepageUrl') || undefined,
    genres: genres.length ? genres : undefined,
    description: byLang('description', (v) => v.replace(/\s+/g, ' ')),
    city: textOf('city') || undefined,
    languages: spoken.length ? spoken : undefined,
    founded: year ? Number(year) : undefined,
    owner: textOf('owner') || undefined,
    frequencies: linesOf('frequencies'),
    wikidata: textOf('wikidata').toUpperCase() || undefined,
    wikipedia: byLang('wikipedia'),
    social: linesOf('social'),
    sources: linesOf('sources'),
    country: textOf('country'),
  };
  return Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)) as typeof data;
}

function fill(s: Partial<StationFile> & { country?: string }): void {
  for (const name of ['name', 'streamUrl', 'homepageUrl', 'country', 'city', 'owner', 'wikidata'] as const) input(name).value = s[name] ?? '';
  for (const name of ['frequencies', 'social', 'sources'] as const) input(name).value = s[name]?.join('\n') ?? '';
  for (const l of SITE_LANGS) {
    input(`description${capital(l)}`).value = s.description?.[l] ?? '';
    input(`wikipedia${capital(l)}`).value = s.wikipedia?.[l] ?? '';
  }
  input('founded').value = s.founded ? String(s.founded) : '';
  languages.forEach((l, i) => (l.value = s.languages?.[i] ?? ''));
  for (const c of form.querySelectorAll<HTMLInputElement>('#genres input')) c.checked = !!s.genres?.includes(c.value);
  limitGenres();
  // What is already filled in should be seen.
  for (const d of form.querySelectorAll('details')) {
    d.open = [...d.querySelectorAll<TextField>('input, select, textarea')].some((f) => f.value);
  }
}

function limitGenres(): void {
  const full = checkedGenres().length >= LIMITS.genres;
  for (const c of form.querySelectorAll<HTMLInputElement>('#genres input')) c.disabled = full && !c.checked;
}

/** Square, as Immerle shows it, with nothing cut. Null when it is too heavy. */
async function drawSquare(image: ImageBitmap, max: number): Promise<Blob | null> {
  const longest = Math.max(image.width, image.height);
  const scale = Math.min(1, max / longest);
  const canvas = h('canvas');
  canvas.width = canvas.height = Math.round(longest * scale);
  const [width, height] = [image.width * scale, image.height * scale];
  const draw = canvas.getContext('2d')!;
  draw.imageSmoothingQuality = 'high';
  draw.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/webp', 0.9));
  return blob && blob.size <= LIMITS.coverBytes ? blob : null;
}

/** Redraws the picture as a small one: lighter, and without its metadata. */
async function prepareCover(file: File): Promise<{ base64: string; url: string }> {
  const image = await createImageBitmap(file).catch(() => {
    throw new ApiFailure('cover_type');
  });
  if (Math.min(image.width, image.height) < LIMITS.coverMin) throw new ApiFailure('cover_dimensions');
  // Browsers that cannot write WebP give a heavier PNG: the smaller size is for them.
  const blob = (await drawSquare(image, 256)) ?? (await drawSquare(image, 128));
  if (!blob) throw new ApiFailure('cover_too_big');
  const url = await new Promise<string>((done) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.readAsDataURL(blob);
  });
  return { base64: url.slice(url.indexOf(',') + 1), url };
}

function saveDraft(): void {
  try {
    sessionStorage.setItem(draftKey, JSON.stringify(read()));
  } catch {
    // Storage may be blocked or full: the draft is only a comfort.
  }
}

function restoreDraft(): boolean {
  try {
    const draft = sessionStorage.getItem(draftKey);
    if (draft) fill(JSON.parse(draft));
    return !!draft;
  } catch {
    return false;
  }
}

interface Session {
  open: boolean;
  user: { login: string } | null;
}

function account(session: Session): void {
  const box = $('#account');
  box.hidden = false;
  form.hidden = !session.open || !session.user;
  if (!session.open) {
    box.replaceChildren(h('p', {}, t('closed')), h('a', { class: 'button', href: 'https://github.com/immerle/radio/issues' }, t('openIssue')));
    return;
  }
  if (!session.user) {
    const back = location.pathname + (id ? `?id=${encodeURIComponent(id)}` : '');
    box.replaceChildren(h('p', {}, t('why')), h('a', { class: 'button primary', href: `/api/auth/login?return=${encodeURIComponent(back)}` }, t('signIn')));
    return;
  }
  const out = h('button', { type: 'button', class: 'link' }, t('signOut'));
  out.addEventListener('click', async () => {
    await api('auth/logout', {}).catch(() => {});
    location.reload();
  });
  box.replaceChildren(h('p', {}, t('signedAs', { login: session.user.login })), out);
}

/** The earlier suggestions are only a comfort: whatever happens, the form stays. */
async function showMine(): Promise<void> {
  const list = $('#mine .pulls');
  try {
    const { submissions } = await api<{ submissions: Pull[] }>('submissions');
    $('#mine').hidden = !submissions.length;
    list.replaceChildren(
      ...submissions.map((p) => h('li', {}, h('a', { href: p.url }, `#${p.number} ${p.title}`), h('span', { class: `status ${p.status}` }, t(`status.${p.status}`)))),
    );
  } catch {
    $('#mine').hidden = false;
    list.replaceChildren(h('li', { class: 'muted' }, t('mineFailed')));
  }
}

function showDone(p: Pull): void {
  form.hidden = true;
  const done = $('#done');
  done.replaceChildren(
    h('h2', {}, t('doneTitle')),
    h('p', {}, t('doneBody', { number: p.number })),
    h('p', { class: 'actions' }, h('a', { class: 'button primary', href: p.url }, t('doneOpen')), h('a', { class: 'button', href: location.pathname }, t('doneAgain'))),
  );
  done.hidden = false;
  done.focus();
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  notice('');
  const data = read();
  const { country, ...station } = data;
  const errors = stationErrors(station);
  if (!country) errors.push({ field: 'country', code: 'invalid_country' });
  showErrors(errors);
  if (errors.length) return;
  send.disabled = true;
  send.textContent = t('sending');
  stop();
  try {
    const { submission } = await api<{ submission: Pull }>('submissions', { ...data, ...(id && { id }), ...(cover && { cover: cover.base64 }) });
    sessionStorage.removeItem(draftKey);
    showDone(submission);
    await showMine();
  } catch (err) {
    const failure = err instanceof ApiFailure ? err : new ApiFailure('unknown');
    if (failure.message === 'signed_out') {
      saveDraft();
      account({ open: true, user: null });
    }
    if (failure.message === 'not_open') account({ open: false, user: null });
    notice(message(failure.fields[0]?.code.startsWith('duplicate:') ? failure.fields[0].code : failure.message));
    showErrors(failure.fields);
  } finally {
    send.disabled = false;
    send.textContent = t('send');
  }
});
form.addEventListener('input', () => {
  limitGenres();
  saveDraft();
});

$<HTMLInputElement>('#cover').addEventListener('change', async (e) => {
  const field = e.target as HTMLInputElement;
  const file = field.files?.[0];
  cover = undefined;
  showErrors([]);
  if (!file) return;
  try {
    cover = await prepareCover(file);
    $('#preview').replaceChildren(h('img', { src: cover.url, alt: '' }));
  } catch (err) {
    field.value = '';
    showErrors([{ field: 'cover', code: err instanceof ApiFailure ? err.message : 'cover_type' }]);
  }
});

let testing = false;
test.addEventListener('click', () => {
  const result = $('#test-result');
  if (testing) return stop();
  const url = input('streamUrl').value.trim();
  const invalid = stationErrors({ name: 'x', streamUrl: url });
  showErrors(invalid);
  if (invalid.length) return;
  result.textContent = '';
  void play(url, (state) => {
    testing = state === 'loading' || state === 'live';
    test.textContent = t(testing ? 'testStop' : 'test');
    if (state === 'live') result.textContent = t('testOk');
    if (state === 'failed') result.textContent = t('testBad');
  });
});

async function loadEdited(): Promise<StationDetails | undefined> {
  if (!id) return undefined;
  const res = /^builtin:[a-z0-9-]+$/.test(id) ? await fetch(`/v1/stations/${id.slice(8)}.json`) : undefined;
  if (!res?.ok) {
    notice(t('error.unknown_station'));
    return undefined;
  }
  const station = (await res.json()) as StationDetails;
  const title = t('editTitle', { name: station.name });
  $('#title').textContent = title;
  $('#intro').textContent = t('editLede');
  document.title = document.title.replace(/^[^|]+/, `${title} `);
  return station;
}

if (params.get('error') === 'signin') {
  notice(t('error.signin'));
  history.replaceState(null, '', location.pathname);
}
try {
  const [session, edited] = await Promise.all([api<Session>('session'), loadEdited()]);
  if (edited) {
    fill(edited);
    fillCover($('#preview'), edited);
  }
  restoreDraft();
  if (!id || edited) account(session);
  if (session.open && session.user) void showMine();
} catch {
  notice(t('error.unknown'));
}
