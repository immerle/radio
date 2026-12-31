// On every page: the theme, the search and the player. The pages work without it.
import './style.css';
import { siteText } from '../../pages/text-site.ts';
import { $, fillCover, h, icon, lang } from './dom.ts';
import { play, stop, type PlayerState } from './player.ts';

const t = siteText(lang);

// ---- theme ----

const theme = $<HTMLButtonElement>('#theme');
theme.hidden = false;
theme.addEventListener('click', () => {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
  try {
    localStorage.setItem('theme', root.dataset.theme);
  } catch {
    // Storage may be blocked: the choice then lasts as long as the page.
  }
});

// ---- language: same page, with the same search or station to edit ----

const other = $<HTMLAnchorElement>('[data-lang-link]');
other.addEventListener('click', () => (other.search = location.search));

// ---- search: filters the home page as one types, leads to it elsewhere ----

const q = $<HTMLInputElement>('#q');
const found = document.querySelector('#found');
if (found) {
  const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  const rows = [...document.querySelectorAll<HTMLElement>('tr[data-station]')].map((el) => ({ el, text: fold(el.dataset.station!) }));
  const filter = () => {
    const words = fold(q.value).split(/\s+/).filter(Boolean);
    let n = 0;
    for (const { el, text } of rows) {
      el.hidden = !words.every((w) => text.includes(w));
      if (!el.hidden) n++;
    }
    found.replaceChildren(h('span', { 'aria-hidden': 'true' }, String(n)), h('span', { class: 'sr' }, n === 1 ? t('found1') : t('foundN', { n })));
    $('#none').hidden = n > 0;
  };
  q.value = new URLSearchParams(location.search).get('q') ?? '';
  if (q.value) filter();
  q.addEventListener('input', () => {
    history.replaceState(null, '', q.value ? `?q=${encodeURIComponent(q.value)}` : location.pathname);
    filter();
  });
  $('.search').addEventListener('submit', (e) => {
    e.preventDefault();
    $('#all').scrollIntoView();
  });
}

// ---- player ----

interface Tuned {
  slug: string;
  name: string;
  cover: string;
  page: string;
  url: string;
}

const STORE = 'player';
let tuned: Tuned | undefined;
let state: PlayerState = 'idle';

const cover = h('span', { class: 'cover' });
const name = h('a');
const status = h('span', { role: 'status' });
const button = h('button', { type: 'button', class: 'play' });
const close = h('button', { type: 'button', class: 'tool', 'aria-label': t('close') }, icon('close'));
const bar = h('section', { class: 'player', 'aria-label': t('player') }, h('div', { class: 'wrap' }, button, cover, h('p', {}, name, status), close));

const isOn = () => state === 'loading' || state === 'live';

function render(): void {
  if (!tuned) {
    bar.remove();
  } else {
    if (!bar.isConnected) document.body.append(bar);
    bar.dataset.state = state;
    fillCover(cover, tuned);
    name.textContent = tuned.name;
    name.href = tuned.page;
    status.textContent = state === 'failed' && tuned.url.startsWith('http:') ? t('http') : t(state);
    button.replaceChildren(icon(isOn() ? 'stop' : 'play'));
    button.setAttribute('aria-label', t(isOn() ? 'stop' : 'play', { name: tuned.name }));
  }
  for (const link of document.querySelectorAll<HTMLElement>('[data-play]')) {
    const on = link.dataset.play === tuned?.slug && isOn();
    link.setAttribute('aria-pressed', String(on));
    link.querySelector('svg')!.replaceWith(icon(on ? 'stop' : 'play'));
  }
}

/** The next page picks the station up from here. */
function save(): void {
  try {
    if (tuned) sessionStorage.setItem(STORE, JSON.stringify({ ...tuned, on: isOn() }));
    else sessionStorage.removeItem(STORE);
  } catch {
    // Storage may be blocked: playback then stops with the page.
  }
}

function start(s: Tuned): void {
  tuned = s;
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: s.name, artwork: s.cover ? [{ src: `/v1/${s.cover}` }] : [] });
  }
  void play(s.url, (next) => {
    if (tuned !== s) return;
    state = next;
    render();
    save();
  });
}

function halt(): void {
  stop();
  state = 'idle';
  render();
  save();
}

for (const link of document.querySelectorAll<HTMLAnchorElement>('[data-play]')) {
  // With a script, the link to the stream is a button.
  link.setAttribute('role', 'button');
  link.addEventListener('keydown', (e) => {
    if (e.key !== ' ') return;
    e.preventDefault();
    link.click();
  });
  link.addEventListener('click', (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    const { play: slug = '', name = '', cover = '', page = '' } = link.dataset;
    if (tuned?.slug === slug && isOn()) halt();
    else start({ slug, name, cover, page, url: link.href });
  });
}
button.addEventListener('click', () => (isOn() ? halt() : tuned && start(tuned)));
close.addEventListener('click', () => {
  stop();
  tuned = undefined;
  state = 'idle';
  render();
  save();
});

/** A page change stops the sound: go on where the previous page was. */
function resume(): void {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORE) ?? 'null') as (Tuned & { on: boolean }) | null;
    if (!saved) return;
    const { on, ...s } = saved;
    if (on) start(s);
    else tuned = s;
  } catch {
    // Nothing to resume.
  }
}
resume();
render();
addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  // Back from the browser's cache, with the player as it was then.
  state = 'idle';
  tuned = undefined;
  resume();
  render();
});
addEventListener('pagehide', () => {
  const last = tuned;
  tuned = undefined; // so that stopping here is not saved as a choice
  if (last) stop();
});
