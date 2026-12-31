import { COUNTRIES, GENRES, LIMITS, stationErrors, type FieldError, type PublishedStation, type StationFile } from '../../shared/station.ts';
import { $, fillCover, h, loadStations } from './common.ts';
import { countryName, hasKey, t, type Key } from './i18n.ts';
import { play, stop } from './player.ts';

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

const input = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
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
  return t(hasKey(`error.${kind}`) ? (`error.${kind}` as Key) : 'error.unknown', { name: name.join(':') });
};

function notice(text: string): void {
  $('#notice').replaceChildren(...(text ? [h('p', {}, text)] : []));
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
    const el = field === 'genres' ? $('#genres') : form.querySelector<HTMLElement>(`[name="${CSS.escape(field)}"]`);
    if (!el) continue;
    el.closest('.field')!.append(h('p', { class: 'error', id: `${field}-error` }, message(code)));
    el.setAttribute('aria-invalid', 'true');
    el.setAttribute('aria-errormessage', `${field}-error`);
    first ??= el;
  }
  first?.focus();
}

function read(): StationFile & { country: string } {
  const genres = checkedGenres();
  const homepageUrl = input('homepageUrl').value.trim();
  return {
    name: input('name').value.trim().normalize('NFC'),
    streamUrl: input('streamUrl').value.trim(),
    ...(homepageUrl && { homepageUrl }),
    ...(genres.length && { genres }),
    country: input('country').value,
  };
}

function fill(s: Partial<StationFile> & { country?: string }): void {
  input('name').value = s.name ?? '';
  input('streamUrl').value = s.streamUrl ?? '';
  input('homepageUrl').value = s.homepageUrl ?? '';
  input('country').value = s.country ?? '';
  for (const c of form.querySelectorAll<HTMLInputElement>('#genres input')) c.checked = !!s.genres?.includes(c.value);
  limitGenres();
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

function account(session: { configured: boolean; user: { login: string } | null }): void {
  const box = $('#account');
  if (!session.configured) {
    box.replaceChildren(h('p', {}, t('account.off')), h('a', { class: 'secondary', href: 'https://github.com/immerle/radio/issues' }, t('account.issue')));
    return;
  }
  if (!session.user) {
    const back = `/contribute${id ? `?id=${encodeURIComponent(id)}` : ''}`;
    box.replaceChildren(h('p', {}, t('account.why')), h('a', { class: 'primary', href: `/api/auth/login?return=${encodeURIComponent(back)}` }, t('account.signIn')));
    form.hidden = true;
    return;
  }
  const out = h('button', { type: 'button', class: 'link' }, t('account.signOut'));
  out.addEventListener('click', async () => {
    await api('auth/logout', {}).catch(() => {});
    location.reload();
  });
  box.replaceChildren(h('p', {}, t('account.as', { login: session.user.login })), out);
  form.hidden = false;
}

async function showMine(): Promise<void> {
  const { submissions } = await api<{ submissions: Pull[] }>('submissions');
  $('#mine').hidden = !submissions.length;
  $('#mine .pulls').replaceChildren(
    ...submissions.map((p) =>
      h('li', {}, h('a', { href: p.url, target: '_blank', rel: 'noopener noreferrer' }, `#${p.number} ${p.title}`), h('span', { class: `status ${p.status}` }, t(`status.${p.status}`))),
    ),
  );
}

function showDone(p: Pull): void {
  form.hidden = true;
  const done = $('#done');
  done.replaceChildren(
    h('h2', {}, t('done.title')),
    h('p', {}, t('done.body', { number: p.number })),
    h('p', { class: 'ctas' }, h('a', { class: 'primary', href: p.url, target: '_blank', rel: 'noopener noreferrer' }, t('done.open')), h('a', { class: 'secondary', href: '/contribute' }, t('done.again'))),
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
  send.textContent = t('add.sending');
  stop();
  try {
    const { submission } = await api<{ submission: Pull }>('submissions', { ...data, ...(id && { id }), ...(cover && { cover: cover.base64 }) });
    sessionStorage.removeItem(draftKey);
    showDone(submission);
    await showMine().catch(() => {});
  } catch (err) {
    const failure = err instanceof ApiFailure ? err : new ApiFailure('unknown');
    if (failure.message === 'signed_out') {
      saveDraft();
      account({ configured: true, user: null });
    }
    notice(message(failure.fields[0]?.code.startsWith('duplicate:') ? failure.fields[0].code : failure.message));
    showErrors(failure.fields);
  } finally {
    send.disabled = false;
    send.textContent = t('add.send');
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
    test.textContent = t(testing ? 'add.stop' : 'add.test');
    if (state === 'live') result.textContent = t('add.testOk');
    if (state === 'failed') result.textContent = t('add.testBad');
  });
});

$('#country').append(
  h('option', { value: '' }, t('add.pickCountry')),
  h('option', { value: 'int' }, countryName('int')),
  ...COUNTRIES.filter((c) => c !== 'int')
    .map((c): [string, string] => [c, countryName(c)])
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([value, name]) => h('option', { value }, name)),
);
$('#genres .chips').append(
  ...GENRES.map((g): [string, string] => [g, t(`genre.${g}` as Key)])
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([value, name]) => h('label', {}, h('input', { type: 'checkbox', value }), h('span', {}, name))),
);

async function loadEdited(): Promise<PublishedStation | undefined> {
  if (!id) return undefined;
  const station = (await loadStations()).find((s) => s.id === id);
  if (!station) {
    notice(t('edit.unknown'));
    return undefined;
  }
  $('#title').textContent = t('edit.title');
  $('#intro').textContent = t('edit.lede', { name: station.name });
  document.title = `${t('edit.title')} | Immerle`;
  return station;
}

if (params.get('error') === 'signin') {
  notice(t('error.signin'));
  history.replaceState(null, '', location.pathname);
}
try {
  const [session, edited] = await Promise.all([api<Parameters<typeof account>[0]>('session'), loadEdited()]);
  if (edited) {
    fill(edited);
    fillCover($('#preview'), edited);
  }
  restoreDraft();
  if (id && !edited) $('#account').hidden = true;
  else account(session);
  if (session.user) await showMine();
} catch {
  notice(t('error.unknown'));
}
