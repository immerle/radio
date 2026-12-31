import type { SiteLang } from '../shared/station.ts';

export type Dict = Record<string, Record<SiteLang, string>>;
type Vars = Record<string, string | number>;

export const texts =
  <T extends Dict>(dict: T) =>
  (lang: SiteLang) =>
  (key: keyof T, vars: Vars = {}): string =>
    dict[key]![lang].replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? ''));
