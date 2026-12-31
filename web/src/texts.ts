// The texts that a station has in each language: a tab per language, English
// first, and a button that adds any other.
import { LIMITS, type ByLang } from '../../shared/station.ts';
import { $, h, lang, t } from './dom.ts';

type Field = HTMLInputElement | HTMLTextAreaElement;
const FIELDS = ['description', 'wikipedia'] as const;

const tablist = $('#texts [role=tablist]');
const english = document.getElementById('panel.en')!;
const add = $<HTMLButtonElement>('#add-language');
const picker = $('#other-languages');
const search = picker.querySelector('input')!;
const list = picker.querySelector('ul')!;
/** By code, in the order of the tabs. */
const tabs = new Map([['en', document.getElementById('tab.en')!]]);
/** Those of the languages taken away stay here: adding one again brings its texts back. */
const panels = new Map([['en', english]]);

const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const nativeName = (code: string) => (Intl.DisplayNames.supportedLocalesOf(code).length ? new Intl.DisplayNames(code, { type: 'language' }).of(code)! : '');
/** All the languages, in alphabetical order, as the page names them for the languages on air. */
const languages = [...$<HTMLSelectElement>('#languages select').options].filter((o) => o.value).map((o) => {
  const native = nativeName(o.value);
  return { code: o.value, name: o.text, native: fold(native) === fold(o.text) || native === o.value ? '' : native };
});
/** Intl knows a few codes as others: twi is Akan. One of them is enough to choose from. */
const choices = languages.filter((l, i) => i === 0 || languages[i - 1]!.name !== l.name);
const nameOf = (code: string) => languages.find((l) => l.code === code)!.name;

const field = (name: string, code: string) => panels.get(code)!.querySelector<Field>(`[name="${name}.${code}"]`)!;
const valueOf = (name: string, code: string) => field(name, code).value.trim().normalize('NFC').replace(/\s+/g, ' ');

/** Shows on each tab whether its language has a text, or an error. */
export function markTabs(): void {
  for (const [code, tab] of tabs) {
    const wrong = !!panels.get(code)!.querySelector('[aria-invalid]');
    const filled = FIELDS.some((f) => valueOf(f, code));
    tab.classList.toggle('wrong', wrong);
    tab.classList.toggle('filled', filled);
    tab.replaceChildren(nameOf(code), ...(wrong || filled ? [h('span', { class: 'sr' }, `, ${t(wrong ? 'toFix' : 'filled')}`)] : []));
  }
}

function select(code: string): void {
  for (const [c, tab] of tabs) {
    tab.setAttribute('aria-selected', String(c === code));
    tab.tabIndex = c === code ? 0 : -1;
    panels.get(c)!.hidden = c !== code;
  }
}

/** Shows the language that this field is in, if it is one of these. */
export function showLanguage(el: HTMLElement): void {
  for (const code of tabs.keys()) if (panels.get(code)!.contains(el)) select(code);
}

function newPanel(code: string): HTMLElement {
  const panel = english.cloneNode(true) as HTMLElement;
  for (const el of [panel, ...panel.querySelectorAll<HTMLElement>('*')]) {
    for (const name of ['id', 'for', 'name', 'aria-describedby', 'aria-labelledby']) {
      const value = el.getAttribute(name);
      if (value) el.setAttribute(name, value.replace('.en', `.${code}`));
    }
    el.removeAttribute('aria-invalid');
    el.removeAttribute('aria-errormessage');
  }
  for (const error of panel.querySelectorAll('.error')) error.remove();
  for (const f of FIELDS) panel.querySelector<Field>(`[name="${f}.${code}"]`)!.value = '';
  panel.querySelector('textarea')!.lang = code;
  panel.querySelector('input')!.placeholder = `https://${code}.wikipedia.org/wiki/`;
  const remove = h('button', { type: 'button', class: 'link' }, t('removeLanguage', { name: nameOf(code) }));
  remove.addEventListener('click', () => {
    const codes = [...tabs.keys()];
    const next = codes[codes.indexOf(code) - 1]!;
    drop(code);
    select(next);
    tabs.get(next)!.focus();
    changed();
  });
  panel.append(h('p', {}, remove));
  return panel;
}

/** Tells the form, so that it keeps the draft. */
const changed = () => tablist.dispatchEvent(new Event('input', { bubbles: true }));

function open(code: string): void {
  if (tabs.has(code)) return;
  if (!panels.has(code)) panels.set(code, newPanel(code));
  const tab = h('button', { type: 'button', role: 'tab', id: `tab.${code}`, 'aria-controls': `panel.${code}` });
  tabs.set(code, tab);
  tablist.append(tab);
  $('#texts').append(panels.get(code)!);
  add.disabled = tabs.size >= LIMITS.texts;
}

function drop(code: string): void {
  tabs.get(code)!.remove();
  tabs.delete(code);
  panels.get(code)!.remove();
  add.disabled = false;
}

export function readTexts(name: (typeof FIELDS)[number]): ByLang | undefined {
  const entries = [...tabs.keys()].map((code) => [code, valueOf(name, code)]).filter(([, v]) => v);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

export function fillTexts(texts: Partial<Record<(typeof FIELDS)[number], ByLang>>): void {
  for (const code of [...tabs.keys()]) if (code !== 'en') drop(code);
  for (const code of FIELDS.flatMap((f) => Object.keys(texts[f] ?? {}))) if (languages.some((l) => l.code === code)) open(code);
  for (const code of tabs.keys()) for (const f of FIELDS) field(f, code).value = texts[f]?.[code] ?? '';
  // What the reader of this page would change first.
  select(tabs.has(lang) ? lang : 'en');
  markTabs();
}

// ---- the tabs ----

tablist.addEventListener('click', (e) => {
  const tab = (e.target as Element).closest('[role=tab]');
  for (const [code, el] of tabs) if (el === tab) select(code);
});
tablist.addEventListener('keydown', (e) => {
  const codes = [...tabs.keys()];
  const at = codes.findIndex((c) => tabs.get(c) === e.target);
  const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: codes.length - 1 }[e.key];
  if (at < 0 || to === undefined) return;
  e.preventDefault();
  const code = codes.at(to % codes.length)!;
  select(code);
  tabs.get(code)!.focus();
});
$('#texts').addEventListener('input', markTabs);

// ---- the languages to add ----

function toggle(isOpen: boolean): void {
  picker.hidden = !isOpen;
  add.setAttribute('aria-expanded', String(isOpen));
  if (!isOpen) return;
  search.value = '';
  render();
  search.focus();
}

function render(): void {
  const wanted = fold(search.value.trim());
  const found = choices.filter((l) => !tabs.has(l.code) && (l.code === wanted || fold(`${l.name} ${l.native}`).includes(wanted)));
  // Names that start with what was typed come first.
  found.sort((a, b) => Number(fold(b.name).startsWith(wanted)) - Number(fold(a.name).startsWith(wanted)));
  list.replaceChildren(
    ...found.map(({ code, name, native }) => {
      const button = h('button', { type: 'button' }, name, ...(native ? [' ', h('small', { lang: code }, native)] : []));
      button.addEventListener('click', () => pick(code));
      return h('li', {}, button);
    }),
  );
  picker.querySelector('[role=status]')!.textContent = found.length ? '' : t('noLanguage');
}

function pick(code: string): void {
  toggle(false);
  open(code);
  select(code);
  markTabs();
  field('description', code).focus();
  changed();
}

add.addEventListener('click', () => toggle(picker.hidden === true));
search.addEventListener('input', (e) => {
  e.stopPropagation(); // it is not a field of the station
  render();
});
picker.addEventListener('keydown', (e) => {
  const buttons = [...list.querySelectorAll('button')];
  const at = buttons.indexOf(e.target as HTMLButtonElement);
  if (e.key === 'Escape') {
    toggle(false);
    add.focus();
  } else if (e.key === 'Enter' && e.target === search) {
    buttons[0]?.click();
  } else if (e.key === 'ArrowDown') {
    buttons[Math.min(at + 1, buttons.length - 1)]?.focus();
  } else if (e.key === 'ArrowUp') {
    (buttons[at - 1] ?? search).focus();
  } else return;
  e.preventDefault(); // Enter would send the form
});
addEventListener('click', (e) => {
  const path = e.composedPath();
  if (!picker.hidden && !path.includes(picker) && !path.includes(add)) toggle(false);
});
