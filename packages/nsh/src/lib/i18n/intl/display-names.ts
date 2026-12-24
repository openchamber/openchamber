import { resolveLocale, type ResolvedLocale } from "./locale-data";

export type DisplayNamesOptions = { type: string };

export class DisplayNames {
  readonly #locale: ResolvedLocale;

  constructor(locales: string | readonly string[] | undefined, options: DisplayNamesOptions) {
    if (options.type !== "language") throw new RangeError(`display names of ${options.type} have no table in the NSH app`);
    this.#locale = resolveLocale(locales);
  }

  of(code: string): string {
    return this.#locale.table.languages[code] ?? code;
  }
}
