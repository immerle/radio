import type { PublishedStation } from '../../shared/station.ts';
import { $, fillCover, h, icon, loadStations } from './common.ts';
import { countryName, hasKey, t } from './i18n.ts';
import { play, stop, type PlayerState } from './player.ts';

const q = $<HTMLInputElement>('#q');
const country = $<HTMLSelectElement>('#country');
const genre = $<HTMLSelectElement>('#genre');
const dial = $<HTMLInputElement>('#dial');
const playButton = $<HTMLButtonElement>('#play');

let all: PublishedStation[] = [];
let shown: PublishedStation[] = [];
let tuned: PublishedStation | undefined;
let state: PlayerState = 'idle';
let resume = false;

const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const genreName = (g: string) => (hasKey(`genre.${g}`) ? t(`genre.${g}` as Parameters<typeof t>[0]) : g);
const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, '');

function options(select: HTMLSelectElement, label: string, entries: [string, string][]): void {
  select.replaceChildren(h('option', { value: '' }, label), ...entries.map(([value, text]) => h('option', { value }, text)));
}

function card(s: PublishedStation): HTMLElement {
  const cover = h('span', { class: 'cover' });
  fillCover(cover, s);
  const button = h('button', { type: 'button', class: 'station', 'data-id': s.id }, cover, h('span', { class: 'mark' }));
  button.append(h('span', { class: 'text' }, h('strong', {}, s.name), h('small', {}, s.genres.map(genreName).join(', ') || (s.homepageUrl && hostOf(s.homepageUrl)) || '\u00a0')));
  button.addEventListener('click', () => {
    tune(s);
    toggle();
  });
  const li = h('li', {}, button);
  if (s.homepageUrl) {
    li.append(h('a', { class: 'ghost', href: s.homepageUrl, target: '_blank', rel: 'noopener noreferrer', 'aria-label': t('list.site', { name: s.name }) }, icon('link')));
  }
  li.append(h('a', { class: 'ghost', href: `/contribute?id=${encodeURIComponent(s.id)}`, 'aria-label': t('list.edit', { name: s.name }) }, icon('edit')));
  return li;
}

function render(): void {
  const words = fold(q.value).split(/\s+/).filter(Boolean);
  shown = all.filter((s) => {
    if (country.value && s.country !== country.value) return false;
    if (genre.value && !s.genres.includes(genre.value)) return false;
    const text = fold([s.name, countryName(s.country), ...s.genres.map(genreName)].join(' '));
    return words.every((w) => text.includes(w));
  });
  $('#result').textContent = shown.length === 1 ? t('list.found1') : t('list.found', { n: shown.length });

  const groups = Map.groupBy(shown, (s) => s.country);
  $('#list').replaceChildren(
    ...[...groups].map(([code, stations]) =>
      h('section', { 'aria-labelledby': `c-${code}` }, h('h2', { id: `c-${code}` }, countryName(code), ' ', h('small', {}, String(stations.length))), h('ul', { class: 'grid' }, ...stations.map(card))),
    ),
  );
  if (!shown.length) $('#list').append(h('p', { class: 'empty' }, t('list.none'), ' ', h('a', { href: '/contribute' }, t('list.addIt'))));
  renderDial();
  renderPlayer();
}

function renderDial(): void {
  dial.max = String(Math.max(shown.length - 1, 0));
  dial.disabled = shown.length < 2;
  const at = tuned ? shown.indexOf(tuned) : -1;
  dial.value = String(Math.max(at, 0));

  // Like the bands of a real dial: where each country starts.
  const bands = $('#bands');
  const width = bands.clientWidth;
  let last = -Infinity;
  bands.replaceChildren();
  shown.forEach((s, i) => {
    if (i && shown[i - 1]!.country === s.country) return;
    const x = shown.length > 1 ? (i / (shown.length - 1)) * width : 0;
    if (x - last < 34) return;
    last = x;
    const label = h('span', {}, s.country.toUpperCase());
    label.style.left = `${x}px`;
    bands.append(label);
  });
}

function renderPlayer(): void {
  const on = state === 'loading' || state === 'live';
  playButton.disabled = !tuned;
  playButton.replaceChildren(icon(on ? 'pause' : 'play'));
  playButton.setAttribute('aria-label', t(on ? 'pause' : 'play', { name: tuned?.name ?? '' }));
  $('#tuner').dataset.state = state;
  if (tuned) {
    fillCover($('#now-cover'), tuned);
    $('#now-name').textContent = tuned.name;
    dial.setAttribute('aria-valuetext', `${tuned.name}, ${countryName(tuned.country)}`);
  }
  const blocked = state === 'failed' && tuned?.streamUrl.startsWith('http:');
  $('#now-sub').textContent = {
    idle: tuned ? countryName(tuned.country) : t('play.idle'),
    loading: t('play.loading'),
    live: t('play.live'),
    failed: blocked ? t('play.http') : t('play.failed'),
  }[state];
  for (const b of document.querySelectorAll<HTMLElement>('.station')) {
    const isTuned = b.dataset.id === tuned?.id;
    b.dataset.state = isTuned ? state : '';
    b.classList.toggle('tuned', isTuned);
    b.setAttribute('aria-pressed', String(isTuned && on));
    b.querySelector('.mark')!.replaceChildren(icon(isTuned && on ? 'pause' : 'play'));
  }
}

function tune(s: PublishedStation): void {
  if (s === tuned) return;
  if (state === 'loading' || state === 'live') resume = true;
  if (state !== 'idle') stop();
  state = 'idle';
  tuned = s;
  const at = shown.indexOf(s);
  if (at >= 0) dial.value = String(at);
  renderPlayer();
}

function toggle(): void {
  if (!tuned) return;
  resume = false;
  if (state === 'loading' || state === 'live') {
    stop();
    state = 'idle';
    renderPlayer();
    return;
  }
  const s = tuned;
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: s.name, artwork: s.cover ? [{ src: `/v1/${s.cover}` }] : [] });
  }
  void play(s.streamUrl, (next) => {
    if (tuned !== s) return;
    state = next;
    renderPlayer();
  });
}

function filterOptions(): void {
  const counts = Map.groupBy(all, (s) => s.country);
  options(country, t('filter.countries'), [...counts].map(([c, list]): [string, string] => [c, `${countryName(c)} (${list.length})`]).sort((a, b) => a[1].localeCompare(b[1])));
  const genres = [...new Set(all.flatMap((s) => s.genres))];
  options(genre, t('filter.genres'), genres.map((g): [string, string] => [g, genreName(g)]).sort((a, b) => a[1].localeCompare(b[1])));
  genre.hidden = !genres.length;
  $('#count').textContent = t('hero.count', { stations: all.length, countries: [...counts.keys()].filter((c) => c !== 'int').length });
}

/** Keeps the filters in the address, so that a view can be shared. */
function saveFilters(): void {
  const params = new URLSearchParams();
  for (const field of [q, country, genre]) if (field.value) params.set(field.id, field.value);
  history.replaceState(null, '', params.size ? `?${params}` : location.pathname);
}

try {
  all = await loadStations();
  filterOptions();
  const params = new URLSearchParams(location.search);
  for (const field of [q, country, genre]) field.value = params.get(field.id) ?? '';
  $('#tuner').hidden = false;
  render();
} catch {
  $('#list').replaceChildren(h('p', { class: 'empty' }, t('list.error')));
}

for (const field of [q, country, genre]) {
  field.addEventListener('input', () => {
    saveFilters();
    render();
  });
}
$('#filters').addEventListener('submit', (e) => e.preventDefault());
playButton.addEventListener('click', toggle);
dial.addEventListener('input', () => {
  const s = shown[Number(dial.value)];
  if (s) tune(s);
});
// Resting on a station while the radio is on plays it, as a real dial does.
dial.addEventListener('change', () => {
  if (resume) toggle();
});
addEventListener('resize', renderDial);
