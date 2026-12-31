import type { SiteLang } from '../shared/station.ts';
import { Html, html, jsonLd } from './html.ts';
import { pageText } from './text.ts';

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

export function layout(lang: SiteLang, page: Page, assets: Assets): string {
  const t = pageText(lang);
  const url = ORIGIN + localPath(lang, page.path);
  const title = `${page.title} | ${SITE_NAME}`;
  const other = lang === 'en' ? 'fr' : 'en';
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
<link rel="alternate" hreflang="en" href="${ORIGIN + localPath('en', page.path)}">
<link rel="alternate" hreflang="fr" href="${ORIGIN + localPath('fr', page.path)}">
<link rel="alternate" hreflang="x-default" href="${ORIGIN + localPath('en', page.path)}">
<meta property="og:url" content="${url}">
`}<meta property="og:type" content="website">
<meta property="og:site_name" content="${SITE_NAME}">
<meta property="og:locale" content="${lang === 'en' ? 'en_US' : 'fr_FR'}">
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
<body data-stations="${assets.stations[lang]}"${page.form && ' data-form'}>
<a class="skip" href="#main">${t('skip')}</a>
<header class="top wrap">
<a class="brand" href="${localPath(lang, '/')}"><img src="/logo.svg" alt="" width="34" height="28"><span>Immerle <b>radio</b></span></a>
<nav aria-label="${t('nav')}">
<a href="${localPath(lang, '/')}"${page.path === '/' && html` aria-current="page"`}>${t('stations')}</a>
<a href="${localPath(lang, '/contribute')}"${page.form && html` aria-current="page"`}>${t('add')}</a>
</nav>
<form class="search" role="search" action="${localPath(lang, '/')}"><input type="search" name="q" id="q" autocomplete="off" placeholder="${t('search')}" aria-label="${t('search')}"></form>
<div class="tools">
<a class="ghost" href="${localPath(other, isError ? '/' : page.path)}" hreflang="${other}" lang="${other}" aria-label="${other === 'fr' ? 'FR, en français' : 'EN, in English'}" data-lang-link>${other.toUpperCase()}</a>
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
