// A template tag that escapes every value, unless it is itself a template.
export class Html {
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
}

type Value = Html | string | number | false | null | undefined | Value[];

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ENTITIES[c]!);

function render(v: Value): string {
  if (v instanceof Html) return v.text;
  if (Array.isArray(v)) return v.map(render).join('');
  return v === false || v === null || v === undefined ? '' : escape(String(v));
}

export const html = (parts: TemplateStringsArray, ...values: Value[]) =>
  new Html(parts.reduce((out, part, i) => out + render(values[i - 1]) + part));

/** "<" is escaped so that no value can close the script. */
const data = (attrs: string, value: unknown) => new Html(`<script ${attrs}>${JSON.stringify(value).replace(/</g, '\\u003c')}</script>`);

/** Data for search engines. */
export const jsonLd = (graph: object[]) => data('type="application/ld+json"', { '@context': 'https://schema.org', '@graph': graph });

/** Data for the scripts of the page. */
export const json = (id: string, value: object) => data(`type="application/json" id="${id}"`, value);
