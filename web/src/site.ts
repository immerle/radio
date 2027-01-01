// On every page: the theme, the search and the player. The pages work without it.
import './style.css';
import { $, fillTile, h, icon, lang, remembered, t } from './dom.ts';
import { play, stop, type PlayerState } from './player.ts';

// ---- theme ----

const theme = $<HTMLButtonElement>('#theme');
theme.hidden = false;
theme.addEventListener('click', () => {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
  remembered('theme', root.dataset.theme);
});

// ---- menus: links that work alone, and that close like any menu ----

for (const menu of document.querySelectorAll<HTMLDetailsElement>('.menu')) {
  addEventListener('click', (e) => {
    if (!menu.contains(e.target as Node)) menu.open = false;
  });
  menu.addEventListener('focusout', (e) => {
    if (e.relatedTarget && !menu.contains(e.relatedTarget as Node)) menu.open = false;
  });
  menu.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !menu.open) return;
    menu.open = false;
    menu.querySelector('summary')!.focus();
  });
}

// ---- language: same page, with the same search or station to edit ----

/** The language that someone picked, or NONE when they refused to change. */
const CHOICE = 'language';
const NONE = '-';
const languages = [...document.querySelectorAll<HTMLAnchorElement>('#language a')];
const go = (link: HTMLAnchorElement) => {
  remembered(CHOICE, link.lang);
  link.search = location.search;
};
for (const link of languages) link.addEventListener('click', () => go(link));

/** On the home page, offers the visitor's language, in that language. */
async function offerLanguage(): Promise<void> {
  const url = document.body.dataset.offers;
  const choice = remembered(CHOICE);
  if (!url || choice === NONE) return;
  const wanted = [choice, ...navigator.languages].map((l) => l?.split('-')[0]?.toLowerCase());
  const link = languages.find((a) => a.lang === wanted.find((l) => languages.some((x) => x.lang === l)));
  if (!link || link.lang === lang) return;
  const offers: Record<string, { text: string; yes: string; no: string }> = await (await fetch(url)).json();
  const offer = offers[link.lang]!;
  const yes = h('a', { class: 'button primary', href: link.href, hreflang: link.lang }, offer.yes);
  yes.addEventListener('click', () => {
    go(link);
    yes.search = location.search;
  });
  const no = h('button', { type: 'button', class: 'ghost', 'aria-label': offer.no, title: offer.no }, icon('close'));
  const box = h('aside', { class: 'offer', lang: link.lang, 'aria-label': link.textContent! }, link.querySelector('img')!.cloneNode(), h('p', {}, offer.text), yes, no);
  no.addEventListener('click', () => {
    remembered(CHOICE, NONE);
    box.remove();
  });
  document.body.append(box);
}
offerLanguage().catch(() => {}); // offline: the menu is still there

// ---- player: the deck of the home page and the bar at the bottom show the same station ----

interface Tuned {
  slug: string;
  name: string;
  cover: string;
  url: string;
  page: string;
  /** Place and genres. */
  sub: string;
  country: string;
  look: string;
}

const STORE = 'player';
const deck = document.querySelector<HTMLElement>('#deck');
const isForm = 'form' in document.body.dataset;
let stations: Tuned[] = [];
let tuned: Tuned | undefined;
let state: PlayerState = 'idle';
let resume = false;

const barDial = h('div', { class: 'dial' }, h('input', { type: 'range', min: '0', step: '1', 'aria-label': t('dial') }), h('div', { class: 'bands', 'aria-hidden': 'true' }));
const bar = h(
  'section',
  { class: 'tuner', 'aria-label': t('player') },
  h('button', { type: 'button', class: 'play' }, icon('play')),
  h('div', { class: 'now' }, h('span', { class: 'tile' }), h('p', {}, h('a', { 'data-name': '' }), h('span', { 'data-status': '', role: 'status' }))),
  barDial,
);
const views = deck ? [deck, bar] : [bar];
const dials = views.map((v) => v.querySelector<HTMLInputElement>('.dial input')!);

const isOn = () => state === 'loading' || state === 'live';

function render(): void {
  const on = isOn();
  if (tuned) {
    const s = tuned;
    const status = state === 'failed' && s.url.startsWith('http:') ? t('http') : t(state);
    for (const view of views) {
      view.dataset.state = state;
      const tile = view.querySelector('.tile')!;
      if (tile.className !== `tile ${s.look}` || view === bar) fillTile(tile, s);
      const name = view.querySelector<HTMLAnchorElement>('[data-name]')!;
      name.textContent = s.name;
      name.href = s.page;
      view.querySelector('[data-status]')!.textContent = view === bar && state === 'idle' ? s.sub : status;
      const button = view.querySelector<HTMLElement>('.play')!;
      button.replaceChildren(icon(on ? 'stop' : 'play'));
      button.setAttribute('aria-label', t(on ? 'stop' : 'play', { name: s.name }));
    }
    if (deck) {
      deck.querySelector('[data-sub]')!.textContent = s.sub;
      const button = deck.querySelector<HTMLAnchorElement>('.play')!;
      button.href = s.url;
      button.dataset.play = s.slug;
      const art = deck.querySelector('.art')!;
      if (art.className !== `art ${s.look}`) {
        art.className = `art ${s.look}`;
        art.replaceChildren(...(s.cover ? [h('img', { src: `/v1/${s.cover}`, alt: '' })] : []));
      }
    }
    for (const dial of dials) {
      dial.value = String(stations.indexOf(s));
      dial.setAttribute('aria-valuetext', `${s.name}, ${s.sub}`);
    }
  }
  for (const link of document.querySelectorAll<HTMLElement>('[data-play]')) {
    const isTuned = link.dataset.play === tuned?.slug;
    link.setAttribute('aria-pressed', String(isTuned && on));
    link.querySelector('svg')!.replaceWith(icon(isTuned && on ? 'stop' : 'play'));
    link.closest('li')?.classList.toggle('tuned', isTuned && on);
  }
}

/** Where each country starts, like the bands of a real dial. */
function renderBands(): void {
  for (const view of views) {
    const bands = view.querySelector<HTMLElement>('.bands')!;
    const width = bands.clientWidth;
    let last = -Infinity;
    bands.replaceChildren();
    stations.forEach((s, i) => {
      if (i && stations[i - 1]!.country === s.country) return;
      const x = (i / Math.max(stations.length - 1, 1)) * width;
      if (x - last < 34 || x > width - 20) return;
      last = x;
      const label = h('span', {}, s.country.toUpperCase());
      label.style.left = `${x}px`;
      bands.append(label);
    });
  }
}

/** The next page picks the station up from here. */
function save(): void {
  try {
    if (tuned) sessionStorage.setItem(STORE, JSON.stringify({ slug: tuned.slug, on: isOn() }));
  } catch {
    // Storage may be blocked: playback then stops with the page.
  }
}

function start(s: Tuned): void {
  tuned = s;
  resume = false;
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

/** Shows a station. The sound follows once the dial rests, if the radio was on. */
function tune(s: Tuned): void {
  if (s === tuned) return;
  if (isOn()) resume = true;
  tuned = undefined; // so that stopping is not saved as a choice
  if (state !== 'idle') stop();
  state = 'idle';
  tuned = s;
  render();
}

function settle(): void {
  if (resume) start(tuned!);
  else save();
}

const toggle = () => (isOn() ? halt() : tuned && start(tuned));

function listen(): void {
  document.addEventListener('click', (e) => {
    const link = (e.target as Element).closest<HTMLAnchorElement>('[data-play]');
    if (!link || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const s = stations.find((x) => x.slug === link.dataset.play);
    if (!s) return;
    e.preventDefault();
    if (s === tuned) toggle();
    else start(s);
  });
  for (const link of document.querySelectorAll('[data-play]')) {
    // With a script, the link to the stream is a button.
    link.setAttribute('role', 'button');
  }
  document.addEventListener('keydown', (e) => {
    const link = (e.target as Element).closest<HTMLElement>('[data-play]');
    if (e.key !== ' ' || !link) return;
    e.preventDefault();
    link.click();
  });
  bar.querySelector('.play')!.addEventListener('click', toggle);
  for (const dial of dials) {
    dial.max = String(stations.length - 1);
    dial.addEventListener('input', () => tune(stations[Number(dial.value)]!));
    dial.addEventListener('change', settle);
  }
  for (const button of document.querySelectorAll<HTMLElement>('[data-step]')) {
    button.addEventListener('click', () => {
      const at = stations.indexOf(tuned!) + Number(button.dataset.step);
      tune(stations[(at + stations.length) % stations.length]!);
      settle();
    });
  }
  addEventListener('resize', renderBands);
}

/** What the previous page was playing, or else the station of this page. */
function restore(): void {
  let saved: { slug: string; on: boolean } | undefined;
  try {
    saved = JSON.parse(sessionStorage.getItem(STORE) ?? 'null') ?? undefined;
  } catch {
    // Nothing to pick up.
  }
  const find = (slug?: string) => stations.find((s) => s.slug === slug);
  const heard = find(saved?.slug);
  const here = find(document.querySelector<HTMLElement>('main [data-play]')?.dataset.play);
  tuned = saved?.on ? heard : deck ? (heard ?? here) : (here ?? heard ?? stations[0]);
  if (saved?.on && heard) start(heard);
  // On the form, the bar would only be in the way of someone who listens to nothing.
  if (isForm && !saved?.on) return;
  if (!deck) document.body.append(bar);
}

// ---- search: shows the matches on the home page as one types, leads to it elsewhere ----

/** More thumbnails than this help nobody: the count tells to type more. */
const MAX_RESULTS = 96;

function search(found: HTMLElement): void {
  const q = $<HTMLInputElement>('#q');
  const results = $('#results');
  const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  const texts = stations.map((s) => fold(`${s.name} ${s.sub}`));
  const thumb = (s: Tuned) => {
    const tile = h('span', { class: 'tile' });
    fillTile(tile, s);
    return h('li', { class: 'thumb' }, tile, h('a', { class: 'name', href: s.page }, s.name), h('small', {}, s.sub),
      h('a', { class: 'play', href: s.url, rel: 'nofollow noopener', role: 'button', 'data-play': s.slug, 'aria-label': t('play', { name: s.name }) }, icon('play')));
  };
  const filter = () => {
    const words = fold(q.value).split(/\s+/).filter(Boolean);
    const matches = words.length ? stations.filter((_, i) => words.every((w) => texts[i]!.includes(w))) : [];
    // A name that starts with what was typed comes first.
    const starts = (s: Tuned) => Number(fold(s.name).startsWith(words.join(' ')));
    results.replaceChildren(...matches.sort((a, b) => starts(b) - starts(a)).slice(0, MAX_RESULTS).map(thumb));
    // Results take the place of everything else.
    $('main').classList.toggle('searching', !!words.length);
    results.hidden = found.hidden = !words.length;
    found.textContent = matches.length === 1 ? t('station1') : t('stationN', { n: matches.length });
    $('#none').hidden = !words.length || matches.length > 0;
    render();
  };
  q.value ||= new URLSearchParams(location.search).get('q') ?? '';
  if (q.value) filter();
  q.addEventListener('input', () => {
    history.replaceState(null, '', q.value ? `?q=${encodeURIComponent(q.value)}` : location.pathname);
    filter();
  });
  $('.search').addEventListener('submit', (e) => e.preventDefault());
}

try {
  const res = await fetch(document.body.dataset.stations!);
  if (res.ok) stations = await res.json();
} catch {
  // Offline: the links to the streams stay links.
}
if (stations.length) {
  listen();
  restore();
  render();
  renderBands();
  const found = document.querySelector<HTMLElement>('#found');
  if (found) search(found);
  if (deck) {
    // Two players at once would be one too many: the bar is there when the deck is not.
    new IntersectionObserver(([entry]) => {
      if (entry!.isIntersecting) bar.remove();
      else {
        document.body.append(bar);
        renderBands();
      }
    }).observe(deck);
  }
}
addEventListener('pageshow', (e) => {
  if (!e.persisted || !stations.length) return;
  // Back from the browser's cache, with the player as it was then.
  state = 'idle';
  restore();
  render();
});
addEventListener('pagehide', () => {
  const last = tuned;
  tuned = undefined; // so that stopping here is not saved as a choice
  if (last) stop();
});
