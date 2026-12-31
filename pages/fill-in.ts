/** Puts the values in "{name}". A count, {n}, is written as the language does. */
export const fillIn = (text: string, vars: Record<string, string | number>, locale: string): string =>
  text.replace(/\{(\w+)\}/g, (_, k: string) => (k === 'n' ? vars[k]!.toLocaleString(locale) : String(vars[k] ?? '')));
