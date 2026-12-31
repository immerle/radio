import type { PublishedStation } from '../../shared/station.ts';
import { lang, translatePage } from './i18n.ts';

export const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

type Child = Node | string;

/** Builds an element. Strings only ever become text or attributes, never HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...children);
  return el;
}

const ICONS = {
  play: 'M7 4.5v15l12.5-7.5z',
  pause: 'M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z',
  edit: 'M4 16.7V20h3.3L17.7 9.6l-3.3-3.3L4 16.7ZM20.3 7a1 1 0 0 0 0-1.3l-2-2a1 1 0 0 0-1.3 0l-1.5 1.5 3.3 3.3L20.3 7Z',
  link: 'M14 4h6v6h-2V7.4l-8.3 8.3-1.4-1.4L16.6 6H14V4ZM5 6h5v2H6v10h10v-4h2v6H4V6h1Z',
};

export function icon(name: keyof typeof ICONS): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICONS[name]);
  path.setAttribute('fill', 'currentColor');
  svg.append(path);
  return svg;
}

export async function loadStations(): Promise<PublishedStation[]> {
  const res = await fetch('/v1/stations.json');
  if (!res.ok) throw new Error(`stations.json: ${res.status}`);
  return ((await res.json()) as { stations: PublishedStation[] }).stations;
}

/** The station's logo, or its first letter when it has none. */
export function fillCover(el: Element, s: { name: string; cover: string }): void {
  el.replaceChildren(s.cover ? h('img', { src: `/v1/${s.cover}`, alt: '', loading: 'lazy' }) : [...s.name.toUpperCase()][0]!);
}

function remember(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage may be blocked: the choice then lasts as long as the page.
  }
}

translatePage();

const langButton = $<HTMLButtonElement>('#lang');
if (lang === 'fr') {
  langButton.textContent = 'EN';
  langButton.lang = 'en';
  langButton.setAttribute('aria-label', 'Switch to English');
}
langButton.addEventListener('click', () => {
  remember('lang', lang === 'fr' ? 'en' : 'fr');
  location.reload();
});

$('#theme').addEventListener('click', () => {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
  remember('theme', root.dataset.theme);
});
