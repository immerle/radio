import { COUNTRIES, GENRES, LANGUAGES, LIMITS, SOCIAL, TYPES } from '../shared/station.ts';
import { countryName, languageName } from './directory.ts';
import { html, type Html } from './html.ts';
import type { SiteLang } from './lang/index.ts';
import type { Page } from './layout.ts';
import { formText, genreText, localeOf, typeText } from './texts.ts';

export function contributePage(lang: SiteLang): Page {
  const t = formText(lang);
  const sorted = (codes: string[], name: (c: string) => string) => codes.map((c): [string, string] => [c, name(c)]).sort((a, b) => a[1].localeCompare(b[1], localeOf(lang)));
  const options = (list: [string, string][]) => list.map(([value, name]) => html`<option value="${value}">${name}</option>`);
  const languages = options(sorted(LANGUAGES, (c) => languageName(lang, c)));

  const field = (name: string, label: string, control: Html, help?: string) =>
    html`<div class="field"><label for="${name}">${label}</label>${control}${help && html`<p class="help" id="${name}-help">${help}</p>`}</div>
`;
  const input = (name: string, attrs: Html) => html`<input id="${name}" name="${name}" autocomplete="off" ${attrs}>`;
  const urlAttrs = html`type="url" inputmode="url" maxlength="${LIMITS.url}" spellcheck="false" placeholder="https://"`;
  const lines = (name: string, placeholder: string) =>
    html`<textarea id="${name}" name="${name}" rows="3" spellcheck="false" aria-describedby="${name}-help" placeholder="${placeholder}"></textarea>`;
  const group = (title: string, content: Html) => html`<details class="card"><summary><h2>${title}</h2> <span>${t('optional')}</span></summary><div class="fields">
${content}</div></details>
`;

  // One panel per language. The script copies the English one for the others.
  const texts = html`<div class="field" id="texts" role="group" aria-labelledby="texts-label"><p class="label" id="texts-label">${t('texts')}</p>
<div class="langs"><div class="chips" role="tablist" aria-labelledby="texts-label"><button type="button" role="tab" id="tab.en" aria-controls="panel.en" aria-selected="true">${languageName(lang, 'en')}</button></div>
<button type="button" class="ghost" id="add-language" aria-expanded="false" aria-controls="other-languages" aria-label="${t('addLanguage')}" title="${t('addLanguage')}">+</button>
<div id="other-languages" class="picker" hidden><input type="search" autocomplete="off" aria-label="${t('findLanguage')}" placeholder="${t('findLanguage')}"><ul></ul><p class="help" role="status"></p></div></div>
<div class="panel fields" role="tabpanel" id="panel.en" aria-labelledby="tab.en">
${field('description.en', t('description'), html`<textarea id="description.en" name="description.en" rows="4" lang="en" dir="auto" maxlength="${LIMITS.description}" aria-describedby="description.en-help"></textarea>`, t('descriptionHelp'))}
${field('wikipedia.en', t('wikipedia'), html`<input id="wikipedia.en" name="wikipedia.en" autocomplete="off" type="url" inputmode="url" maxlength="${LIMITS.url}" spellcheck="false" placeholder="https://en.wikipedia.org/wiki/">`)}
</div></div>`;

  return {
    path: '/contribute',
    title: t('addTitle'),
    description: t('addDescription'),
    crumbs: [{ name: t('addTitle'), path: '/contribute' }],
    form: true,
    main: html`<div class="narrow"><header class="intro"><h1 id="title">${t('addTitle')}</h1>
<p id="intro" class="lede">${t('addLede')}</p></header>
<noscript><p class="notice">${t('noscript')}</p></noscript>
<div id="notice" role="alert"></div>
<section class="card" id="account" hidden></section>
<section id="mine" class="card" hidden><h2>${t('mine')}</h2><ul class="pulls"></ul><details hidden><summary>${t('mineDone')}</summary><ul class="pulls"></ul></details></section>
<section id="done" class="card" tabindex="-1" hidden></section>
<form id="form" novalidate hidden>
<section class="card"><h2>${t('essentials')}</h2><div class="fields">
${field('name', t('name'), input('name', html`required maxlength="${LIMITS.name}"`))}
<div class="field"><label for="streamUrl">${t('streamUrl')}</label>
<div class="with-button">${input('streamUrl', html`${urlAttrs} required aria-describedby="streamUrl-help"`)}<button type="button" class="button" id="test">${t('test')}</button></div>
<p class="help" id="streamUrl-help">${t('streamHelp')}</p><p class="help" id="test-result" role="status"></p></div>
${field('homepageUrl', t('homepageUrl'), input('homepageUrl', urlAttrs))}
${field('country', t('country'), html`<select id="country" name="country" required><option value="">${t('pickCountry')}</option>${options([['int', countryName(lang, 'int')], ...sorted(COUNTRIES.filter((c) => c !== 'int'), (c) => countryName(lang, c))])}</select>`)}
${field('type', t('type'), html`<select id="type" name="type" aria-describedby="type-help"><option value="">${t('unknownType')}</option>${options(TYPES.map((x) => [x, typeText(lang, x)]))}</select>`, t('typeHelp'))}
<fieldset class="field" id="genres" tabindex="-1"><legend>${t('genres')}</legend><div class="chips">${sorted(GENRES, (g) => genreText(lang, g)).map(([value, name]) => html`<label><input type="checkbox" value="${value}"><span>${name}</span></label>`)}</div></fieldset>
<div class="field"><label for="cover">${t('cover')}</label>
<div class="with-cover"><span class="cover" id="preview"></span><input id="cover" name="cover" type="file" accept="image/png,image/jpeg,image/webp" aria-describedby="cover-help"></div>
<p class="help" id="cover-help">${t('coverHelp')}</p></div>
</div></section>
${group(t('about'), html`${texts}
<div class="pair">${field('city', t('city'), input('city', html`maxlength="${LIMITS.city}"`))}${field('founded', t('founded'), input('founded', html`inputmode="numeric" maxlength="4"`))}</div>
${field('owner', t('owner'), input('owner', html`maxlength="${LIMITS.owner}"`))}
<fieldset class="field" id="languages" tabindex="-1"><legend>${t('languages')}</legend><div class="trio">${Array.from({ length: LIMITS.languages }, (_, i) => html`<select aria-label="${t('languageN', { n: i + 1 })}"><option value="">${t('none')}</option>${languages}</select>`)}</div></fieldset>`)}
${group(t('links'), html`${field('frequencies', t('frequencies'), lines('frequencies', '100.3 FM Paris'), t('frequenciesHelp'))}
${field('wikidata', t('wikidata'), input('wikidata', html`maxlength="13" spellcheck="false" placeholder="Q" aria-describedby="wikidata-help"`), t('wikidataHelp'))}
${field('social', t('social'), lines('social', 'https://'), t('socialHelp', { names: Object.values(SOCIAL).join(', ') }))}
${field('sources', t('sources'), lines('sources', 'https://'), t('sourcesHelp'))}`)}
<div class="submit"><button type="submit" class="button primary" id="send">${t('send')}</button><p class="help">${t('public')}</p></div>
</form>
</div>`,
  };
}

