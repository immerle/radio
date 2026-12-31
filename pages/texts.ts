import { fillIn } from './fill-in.ts';
import { LANGS, type SiteLang } from './lang/index.ts';
import type { en } from './lang/en.ts';

type Vars = Record<string, string | number>;

export const localeOf = (lang: SiteLang) => LANGS[lang].locale;

export const pageText = (lang: SiteLang) => {
  const all = { ...LANGS[lang].page, ...LANGS[lang].site };
  return (key: keyof typeof en.page | keyof typeof en.site, vars: Vars = {}) => fillIn(all[key], vars, localeOf(lang));
};
export const formText = (lang: SiteLang) => (key: keyof typeof en.form, vars: Vars = {}) => fillIn(LANGS[lang].form[key], vars, localeOf(lang));
export const typeText = (lang: SiteLang, type: string) => LANGS[lang].types[type as keyof typeof en.types];
export const genreText = (lang: SiteLang, genre: string) => LANGS[lang].genres[genre as keyof typeof en.genres];
