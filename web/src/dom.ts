import type { SiteLang } from '../../shared/station.ts';

export const lang = document.documentElement.lang as SiteLang;

export const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

/** Builds an element. Strings only ever become text or attributes, never HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...children);
  return el;
}

const ICONS = { play: 'M8 5v14l11-7z', stop: 'M7 7h10v10H7z', close: 'm6 7.4 1.4-1.4 4.6 4.6L16.6 6 18 7.4 13.4 12l4.6 4.6-1.4 1.4-4.6-4.6L7.4 18 6 16.6l4.6-4.6z' };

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

/** The station's logo, or its first letter when it has none. */
export function fillCover(el: Element, s: { name: string; cover: string }): void {
  el.replaceChildren(s.cover ? h('img', { src: `/v1/${s.cover}`, alt: '' }) : [...s.name.toUpperCase()][0]!);
}
