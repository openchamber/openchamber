import { resolveLocale, type ResolvedLocale } from "./locale-data";
import type { ListPatterns } from "./data";

export type ListFormatOptions = { type?: "conjunction" | "disjunction" | "unit"; style?: "long" | "short" | "narrow" };

const SPANISH_E = /^(i|hi(?![aeiou]))/i;
const SPANISH_U = /^((o|ho|8)|11(?!\d))/i;
const HEBREW = /^\p{Script=Hebrew}/u;

export type ResolvedListFormatOptions = { locale: string; type: string; style: string };

export class ListFormat {
  readonly #locale: ResolvedLocale;
  readonly #patterns: ListPatterns;
  readonly #type: string;
  readonly #style: string;

  constructor(locales?: string | readonly string[], options: ListFormatOptions = {}) {
    this.#locale = resolveLocale(locales);
    this.#type = options.type ?? "conjunction";
    this.#style = options.style ?? "long";
    const patterns = this.#locale.table.list[this.#type]?.[this.#style];
    if (!patterns) throw new RangeError(`list ${this.#type} ${this.#style} has no table in the NSH app`);
    this.#patterns = patterns;
  }

  #join(separator: string, next: string): string {
    if (this.#locale.language === "es") {
      if (separator === " y " && SPANISH_E.test(next)) return " e ";
      if (separator === " o " && SPANISH_U.test(next)) return " u ";
    }
    if (this.#locale.language === "he" && separator.endsWith("ו-") && HEBREW.test(next)) return separator.slice(0, -1);
    return separator;
  }

  format(list: Iterable<string>): string {
    const items = Array.from(list, String);
    if (items.length === 0) return "";
    if (items.length === 1) return items[0];
    if (items.length === 2) return items[0] + this.#join(this.#patterns.pair, items[1]) + items[1];
    let out = items[0] + this.#join(this.#patterns.start, items[1]) + items[1];
    for (let index = 2; index < items.length - 1; index += 1) out += this.#join(this.#patterns.middle, items[index]) + items[index];
    const last = items[items.length - 1];
    return out + this.#join(this.#patterns.end, last) + last;
  }

  resolvedOptions(): ResolvedListFormatOptions {
    return { locale: this.#locale.entry.resolved, type: this.#type, style: this.#style };
  }
}
