import { COUNTRIES, GENRES, LANGUAGES, LIMITS, SOCIAL, type SiteLang } from '../shared/station.ts';
import { countryName, languageName } from './directory.ts';
import { html, type Html } from './html.ts';
import type { Page } from './layout.ts';
import { formText } from './text-form.ts';
import { genreText } from './text.ts';

export function contributePage(lang: SiteLang): Page {
  const t = formText(lang);
  const sorted = (codes: string[], name: (c: string) => string) => codes.map((c): [string, string] => [c, name(c)]).sort((a, b) => a[1].localeCompare(b[1], lang));
  const options = (list: [string, string][]) => list.map(([value, name]) => html`<option value="${value}">${name}</option>`);
  const languages = options(sorted(LANGUAGES, (c) => languageName(lang, c)));

  const field = (name: string, label: string, control: Html, help?: string) =>
    html`<div class="field"><label for="${name}">${label}</label>${control}${help && html`<p class="help" id="${name}-help">${help}</p>`}</div>
`;
  const input = (name: string, attrs: Html) => html`<input id="${name}" name="${name}" autocomplete="off" ${attrs}>`;
  const urlAttrs = html`type="url" inputmode="url" maxlength="${LIMITS.url}" spellcheck="false" placeholder="https://"`;
  const lines = (name: string, placeholder: string) =>
    html`<textarea id="${name}" name="${name}" rows="3" spellcheck="false" aria-describedby="${name}-help" placeholder="${placeholder}"></textarea>`;
  const prose = (name: string, l: SiteLang) => html`<textarea id="${name}" name="${name}" rows="4" lang="${l}" maxlength="${LIMITS.description}" aria-describedby="descriptionEn-help"></textarea>`;
  const group = (title: string, content: Html) => html`<details class="card"><summary><h2>${title}</h2> <span>${t('optional')}</span></summary><div class="fields">
${content}</div></details>
`;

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
<section id="done" class="card" tabindex="-1" hidden></section>
<form id="form" novalidate hidden>
<section class="card"><h2>${t('essentials')}</h2><div class="fields">
${field('name', t('name'), input('name', html`required maxlength="${LIMITS.name}"`))}
<div class="field"><label for="streamUrl">${t('streamUrl')}</label>
<div class="with-button">${input('streamUrl', html`${urlAttrs} required aria-describedby="streamUrl-help"`)}<button type="button" class="button" id="test">${t('test')}</button></div>
<p class="help" id="streamUrl-help">${t('streamHelp')}</p><p class="help" id="test-result" role="status"></p></div>
${field('homepageUrl', t('homepageUrl'), input('homepageUrl', urlAttrs))}
${field('country', t('country'), html`<select id="country" name="country" required><option value="">${t('pickCountry')}</option>${options([['int', countryName(lang, 'int')], ...sorted(COUNTRIES.filter((c) => c !== 'int'), (c) => countryName(lang, c))])}</select>`)}
<fieldset class="field" id="genres" tabindex="-1"><legend>${t('genres')}</legend><div class="chips">${sorted(GENRES, (g) => genreText(lang, g)).map(([value, name]) => html`<label><input type="checkbox" value="${value}"><span>${name}</span></label>`)}</div></fieldset>
<div class="field"><label for="cover">${t('cover')}</label>
<div class="with-cover"><span class="cover" id="preview"></span><input id="cover" name="cover" type="file" accept="image/png,image/jpeg,image/webp" aria-describedby="cover-help"></div>
<p class="help" id="cover-help">${t('coverHelp')}</p></div>
</div></section>
${group(t('about'), html`${field('descriptionEn', t('descriptionEn'), prose('descriptionEn', 'en'), t('descriptionHelp'))}
${field('descriptionFr', t('descriptionFr'), prose('descriptionFr', 'fr'))}
<div class="pair">${field('city', t('city'), input('city', html`maxlength="${LIMITS.city}"`))}${field('founded', t('founded'), input('founded', html`inputmode="numeric" maxlength="4"`))}</div>
${field('owner', t('owner'), input('owner', html`maxlength="${LIMITS.owner}"`))}
<fieldset class="field" id="languages" tabindex="-1"><legend>${t('languages')}</legend><div class="trio">${Array.from({ length: LIMITS.languages }, (_, i) => html`<select aria-label="${t('languageN', { n: i + 1 })}"><option value="">${t('none')}</option>${languages}</select>`)}</div></fieldset>`)}
${group(t('links'), html`${field('frequencies', t('frequencies'), lines('frequencies', '100.3 FM Paris'), t('frequenciesHelp'))}
${field('wikidata', t('wikidata'), input('wikidata', html`maxlength="13" spellcheck="false" placeholder="Q" aria-describedby="wikidata-help"`), t('wikidataHelp'))}
${field('wikipediaEn', t('wikipediaEn'), input('wikipediaEn', urlAttrs))}
${field('wikipediaFr', t('wikipediaFr'), input('wikipediaFr', urlAttrs))}
${field('social', t('social'), lines('social', 'https://'), t('socialHelp', { names: Object.values(SOCIAL).join(', ') }))}
${field('sources', t('sources'), lines('sources', 'https://'), t('sourcesHelp'))}`)}
<div class="submit"><button type="submit" class="button primary" id="send">${t('send')}</button><p class="help">${t('public')}</p></div>
</form>
<section id="mine" hidden><h2>${t('mine')}</h2><ul class="pulls"></ul></section>
</div>`,
  };
}

