import { Html, html, json, jsonLd } from './html.ts';
import { LANGS, SITE_LANGS, type SiteLang } from './lang/index.ts';
import { pageText } from './texts.ts';

export const ORIGIN = 'https://radio.immerle.com';
export const REPO = 'https://github.com/immerle/radio';
export const SITE_NAME = 'Immerle Radio';

/** English is at the root, the other languages under their code. */
export const localPath = (lang: SiteLang, path: string) => (lang === 'en' ? path : `/${lang}${path}`);

export interface Assets {
  script: string;
  form: string;
  styles: string[];
  font: string;
  /** What the player can tune to, in each language. */
  stations: Record<SiteLang, string>;
  flags: Record<SiteLang, string>;
  /** What offers each language to those who read it. */
  offers: string;
}

export interface Page {
  /** Path of the English version. */
  path: string;
  title: string;
  description: string;
  main: Html;
  /** Full-width header, which then holds the breadcrumb. */
  head?: (crumbs: Html | undefined) => Html;
  /** Structured data that only this page has. */
  graph?: object[];
  /** From the page's parents to itself; none on the home page. */
  crumbs?: { name: string; path: string }[];
  /** Left out of search engines and of the sitemap. */
  noindex?: boolean;
  /** ISO date of the last change. */
  updated?: string;
  form?: boolean;
}

function breadcrumbs(lang: SiteLang, crumbs: NonNullable<Page['crumbs']>) {
  const t = pageText(lang);
  const all = [{ name: t('directory'), path: '/' }, ...crumbs];
  return {
    nav: html`<nav class="crumbs" aria-label="${t('breadcrumb')}"><ol>${all.map((c, i) =>
      i === all.length - 1 ? html`<li aria-current="page">${c.name}</li>` : html`<li><a href="${localPath(lang, c.path)}">${c.name}</a></li>`,
    )}</ol></nav>`,
    data: {
      '@type': 'BreadcrumbList',
      itemListElement: all.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: ORIGIN + localPath(lang, c.path) })),
    },
  };
}

/** A list of links under a button of the header, which opens without a script. */
const menu = (id: string, button: Html, items: Html[]) =>
  html`<details class="menu" id="${id}"><summary class="ghost">${button}</summary>
<ul>${items.map((item) => html`<li>${item}</li>`)}</ul></details>`;

/** The Immerle sites, in the same order on each of them. */
function sitesMenu(lang: SiteLang): Html {
  const { label, ...about } = LANGS[lang].sites;
  const sites = [['Immerle', 'https://immerle.com', about.immerle], ['Radio', localPath(lang, '/'), about.radio], ['Discover', 'https://discover.immerle.com', about.discover]] as const;
  return menu(
    'sites',
    html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h4v4H4zm6 0h4v4h-4zm6 0h4v4h-4zM4 10h4v4H4zm6 0h4v4h-4zm6 0h4v4h-4zM4 16h4v4H4zm6 0h4v4h-4zm6 0h4v4h-4z"/></svg><span class="menu-name">${label}</span>`,
    sites.map(([name, href, text]) => html`<a href="${href}"${name === 'Radio' && html` aria-current="true"`}><span><b>${name}</b> <small>${text}</small></span></a>`),
  );
}

/** The same page in each language. */
function languageMenu(lang: SiteLang, path: string, assets: Assets): Html {
  const flag = (l: SiteLang) => html`<img src="${assets.flags[l]}" alt="" width="20" height="15">`;
  return menu(
    'language',
    html`${flag(lang)}<span class="menu-name"><span class="sr">${pageText(lang)('language')}: </span>${LANGS[lang].name}</span><span class="menu-code" aria-hidden="true">${lang.toUpperCase()}</span>`,
    SITE_LANGS.map((l) => html`<a href="${localPath(l, path)}" hreflang="${l}" lang="${l}"${l === lang && html` aria-current="true"`}>${flag(l)}${LANGS[l].name}</a>`),
  );
}

export function layout(lang: SiteLang, page: Page, assets: Assets): string {
  const t = pageText(lang);
  const url = ORIGIN + localPath(lang, page.path);
  const title = `${page.title} | ${SITE_NAME}`;
  const crumbs = page.crumbs && breadcrumbs(lang, page.crumbs);
  const graph = [...(page.graph ?? []), ...(crumbs ? [crumbs.data] : [])];
  const isError = page.path === '/404';
  return html`<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title}</title>
<meta name="description" content="${page.description}">
${page.noindex && html`<meta name="robots" content="noindex, follow">
`}${!isError && html`<link rel="canonical" href="${url}">
${SITE_LANGS.map((l) => html`<link rel="alternate" hreflang="${l}" href="${ORIGIN + localPath(l, page.path)}">
`)}<link rel="alternate" hreflang="x-default" href="${ORIGIN + localPath('en', page.path)}">
<meta property="og:url" content="${url}">
`}<meta property="og:type" content="website">
<meta property="og:site_name" content="${SITE_NAME}">
<meta property="og:locale" content="${LANGS[lang].locale.replace('-', '_')}">
<meta property="og:title" content="${page.title}">
<meta property="og:description" content="${page.description}">
<meta property="og:image" content="${ORIGIN}/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${SITE_NAME}. ${t('tagline')}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0a0a0c" media="(prefers-color-scheme: dark)">
<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">
<link rel="icon" href="/favicon.png">
<link rel="preload" as="font" type="font/woff2" href="${assets.font}" crossorigin>
<script src="/theme.js"></script>
${assets.styles.map((href) => html`<link rel="stylesheet" href="${href}">
`)}<script type="module" src="${assets.script}"></script>
${page.form && html`<script type="module" src="${assets.form}"></script>
`}${graph.length > 0 && jsonLd(graph)}
</head>
<body data-stations="${assets.stations[lang]}"${page.path === '/' && html` data-offers="${assets.offers}"`}${page.form && ' data-form'}>
${json('strings', page.form ? { ...LANGS[lang].site, ...LANGS[lang].form } : LANGS[lang].site)}
<a class="skip" href="#main">${t('skip')}</a>
<header class="top wrap">
<a class="brand" href="${localPath(lang, '/')}"><img src="/logo.svg" alt="" width="34" height="28"><span>Immerle <b>radio</b></span></a>
<nav aria-label="${t('nav')}">
<a class="nav-home" href="${localPath(lang, '/')}"${page.path === '/' && html` aria-current="page"`}>${t('stations')}</a>
<a class="nav-add" href="${localPath(lang, '/contribute')}"${page.form && html` aria-current="page"`}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z"/></svg><span>${t('add')}</span></a>
</nav>
<form class="search" role="search" action="${localPath(lang, '/')}"><input type="search" name="q" id="q" autocomplete="off" placeholder="${t('search')}" aria-label="${t('search')}"></form>
<div class="tools">
${sitesMenu(lang)}
${languageMenu(lang, isError ? '/' : page.path, assets)}
<button type="button" class="ghost" id="theme" aria-label="${t('theme')}" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18V3Z" fill="currentColor"/><circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg></button>
</div>
</header>
<main id="main">
${page.head?.(crumbs?.nav)}
<div class="wrap page">
${!page.head && crumbs?.nav}
${page.main}
</div>
</main>
<footer class="foot wrap">
<p>${t('footWhat')}</p>
<ul>
<li><a href="https://immerle.com">immerle.com</a></li>
<li><a href="${REPO}">GitHub</a></li>
<li><a href="${REPO}#data">${t('footData')}</a></li>
</ul>
</footer>
</body>
</html>
`.text;
}
