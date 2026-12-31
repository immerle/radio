// The languages of the site. To add one, write its file and list it here: its
// pages, its flag in the menu, hreflang and the sitemap follow.
import { de } from './de.ts';
import { en } from './en.ts';
import { es } from './es.ts';
import { fr } from './fr.ts';
import { it } from './it.ts';
import { pt } from './pt.ts';

type Same<T> = { [K in keyof T]: T[K] extends string ? string : Same<T[K]> };
/** Every language says all that English says. */
export type Language = Same<typeof en>;

export const LANGS = { en, fr, es, de, it, pt } satisfies Record<string, Language>;
export type SiteLang = keyof typeof LANGS;
export const SITE_LANGS = Object.keys(LANGS) as SiteLang[];
