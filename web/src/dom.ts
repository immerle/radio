import type { en } from '../../pages/lang/en.ts';
import { fillIn } from '../../pages/fill-in.ts';

export const lang = document.documentElement.lang;

export const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

const strings: Record<string, string> = JSON.parse($('#strings').textContent!);
export const hasText = (key: string) => Object.hasOwn(strings, key);
/** What the page has in its language: only its own is sent. The form has more to say. */
export const t = (key: keyof typeof en.site | keyof typeof en.form, vars: Record<string, string | number> = {}) => fillIn(strings[key]!, vars, lang);

/** Reads or keeps a choice. Storage may be blocked: the choice then lasts as long as the page. */
export function remembered(key: string, value?: string): string | null {
  try {
    if (value !== undefined) localStorage.setItem(key, value);
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Builds an element. Strings only ever become text or attributes, never HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...children);
  return el;
}

const ICONS = { play: 'M8 5v14l11-7z', stop: 'M7 7h10v10H7z', close: 'm6.4 5 5.6 5.6L17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4z' };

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

/** The same tile as in pages/directory.ts. */
export function fillTile(el: Element, s: { name: string; cover: string; look: string }): void {
  el.className = `tile ${s.look}`;
  el.replaceChildren(s.cover ? h('img', { src: `/v1/${s.cover}`, alt: '', width: '64', height: '64' }) : h('b', { 'aria-hidden': 'true' }, [...s.name.toUpperCase()][0]!));
  if (s.look.includes('tiny')) el.append(h('b', { 'aria-hidden': 'true' }, s.name));
}

/** The station's logo, or its first letter when it has none. */
export function fillCover(el: Element, s: { name: string; cover: string }): void {
  el.replaceChildren(s.cover ? h('img', { src: `/v1/${s.cover}`, alt: '' }) : [...s.name.toUpperCase()][0]!);
}
