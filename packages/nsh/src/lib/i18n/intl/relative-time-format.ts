import { digitsOf, round, toDecimal } from "./decimal";
import { resolveLocale, type ResolvedLocale } from "./locale-data";
import { NumberFormat } from "./number-format";
import { pluralCategory } from "./plural";

export type RelativeTimeUnit = "second" | "minute" | "hour" | "day" | "week" | "month" | "quarter" | "year";

export type RelativeTimeFormatOptions = { numeric?: "always" | "auto"; style?: "long" };

const UNITS = new Set<string>(["second", "minute", "hour", "day", "week", "month", "quarter", "year"]);

export type ResolvedRelativeTimeFormatOptions = { locale: string; style: "long"; numeric: "always" | "auto"; numberingSystem: string };

export class RelativeTimeFormat {
  readonly #locale: ResolvedLocale;
  readonly #numeric: "always" | "auto";
  readonly #number: NumberFormat;

  constructor(locales?: string | readonly string[], options: RelativeTimeFormatOptions = {}) {
    this.#locale = resolveLocale(locales);
    if (options.style !== undefined && options.style !== "long") throw new RangeError(`style ${options.style} has no table in the NSH app`);
    const numeric = options.numeric ?? "always";
    if (numeric !== "always" && numeric !== "auto") throw new RangeError(`Value ${String(numeric)} out of range for numeric`);
    this.#numeric = numeric;
    this.#number = new NumberFormat(this.#locale.tag);
  }

  format(value: number, unit: RelativeTimeUnit | `${RelativeTimeUnit}s`): string {
    const name = unit.endsWith("s") ? unit.slice(0, -1) : unit;
    if (!UNITS.has(name)) throw new RangeError(`Invalid unit argument for format() '${unit}'`);
    const number = Number(value);
    if (!Number.isFinite(number)) throw new RangeError("Invalid value");
    const table = this.#locale.table.relative[name];
    const negative = number < 0 || Object.is(number, -0);
    if (this.#numeric === "auto") {
      const word = table.words[Object.is(number, -0) ? "-0" : String(number)];
      if (word !== undefined) return word;
    }
    const { value: rounded, minFraction } = round(toDecimal(Math.abs(number)), { kind: "fraction", minFraction: 0, maxFraction: 3 });
    const digits = digitsOf(rounded, minFraction, 0);
    const body = this.#number.format(Math.abs(number));
    const patterns = negative ? table.past : table.future;
    const category = pluralCategory(this.#locale.language, digits);
    return (patterns[category] ?? patterns["*"] ?? patterns.other).replace("{n}", body);
  }

  resolvedOptions(): ResolvedRelativeTimeFormatOptions {
    return { locale: this.#locale.entry.resolved, style: "long", numeric: this.#numeric, numberingSystem: this.#locale.table.digits ? "arab" : "latn" };
  }
}
