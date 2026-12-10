import { digitsOf, round, toDecimal } from "./decimal";
import { resolveLocale, type ResolvedLocale } from "./locale-data";
import { PLURAL_CATEGORIES, pluralCategory, type PluralCategory } from "./plural";

export type ResolvedPluralRulesOptions = { locale: string; type: "cardinal"; pluralCategories: PluralCategory[] };

export class PluralRules {
  readonly #locale: ResolvedLocale;

  constructor(locales?: string | readonly string[], options: { type?: "cardinal" } = {}) {
    if (options.type !== undefined && options.type !== "cardinal") throw new RangeError(`plural type ${options.type} has no rules in the NSH app`);
    this.#locale = resolveLocale(locales);
  }

  select(value: number): PluralCategory {
    const number = Number(value);
    if (!Number.isFinite(number)) return "other";
    const { value: rounded, minFraction } = round(toDecimal(Math.abs(number)), { kind: "fraction", minFraction: 0, maxFraction: 3 });
    return pluralCategory(this.#locale.language, digitsOf(rounded, minFraction, 0));
  }

  resolvedOptions(): ResolvedPluralRulesOptions {
    return { locale: this.#locale.entry.plural, type: "cardinal", pluralCategories: PLURAL_CATEGORIES.get(this.#locale.language) ?? ["one", "other"] };
  }
}
