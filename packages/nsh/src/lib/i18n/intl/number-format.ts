import { digitsOf, isZero, magnitude, round, shift, toDecimal, type Decimal, type Rounded, type Rounding } from "./decimal";
import type { CompactEntry, Grouping, PluralPatterns, StylePatterns } from "./data";
import { localizeDigits, resolveLocale, type ResolvedLocale } from "./locale-data";
import { pluralCategory } from "./plural";

export type NumberFormatOptions = {
  style?: "decimal" | "percent" | "currency" | "unit";
  currency?: string;
  currencyDisplay?: "symbol";
  unit?: string;
  unitDisplay?: "short" | "narrow";
  notation?: "standard" | "compact";
  compactDisplay?: "short";
  minimumIntegerDigits?: number;
  minimumFractionDigits?: number;
  maximumFractionDigits?: number;
  minimumSignificantDigits?: number;
  maximumSignificantDigits?: number;
  useGrouping?: boolean;
};

export type ResolvedNumberFormatOptions = {
  locale: string;
  numberingSystem: string;
  style: string;
  notation: string;
  minimumIntegerDigits: number;
  minimumFractionDigits?: number;
  maximumFractionDigits?: number;
  minimumSignificantDigits?: number;
  maximumSignificantDigits?: number;
  useGrouping: boolean;
  currency?: string;
  unit?: string;
  unitDisplay?: string;
  compactDisplay?: string;
};

type CompactRounded = { rounded: Rounded; entry: CompactEntry | null };

function checkDigits(name: string, value: number | undefined, min: number, max: number): number | undefined {
  if (value === undefined) return undefined;
  const number = Math.floor(Number(value));
  if (!Number.isFinite(number) || number < min || number > max) throw new RangeError(`${name} value is out of range.`);
  return number;
}

function patternFor(patterns: PluralPatterns, negative: boolean, category: string, isOne: boolean): string {
  const sign = negative ? "-" : "";
  return (isOne ? patterns[`${sign}=1`] : undefined) ?? patterns[`${sign}${category}`] ?? patterns[`${sign}*`] ?? patterns[`${sign}other`] ?? "{n}";
}

export class NumberFormat {
  readonly #locale: ResolvedLocale;
  readonly #options: NumberFormatOptions;
  readonly #rounding: Rounding;
  readonly #style: StylePatterns;
  readonly #compact: CompactEntry[] | null;
  readonly #units: PluralPatterns | null;
  readonly #grouping: Grouping | null;
  readonly #minInteger: number;

  constructor(locales?: string | readonly string[], options: NumberFormatOptions = {}) {
    this.#locale = resolveLocale(locales);
    this.#options = { ...options };
    const table = this.#locale.table;
    const style = options.style ?? "decimal";
    const compact = options.notation === "compact";
    if (options.notation !== undefined && options.notation !== "standard" && !compact) throw new RangeError(`notation ${options.notation} has no table in the NSH app`);
    if (options.compactDisplay !== undefined && options.compactDisplay !== "short") throw new RangeError("only compactDisplay: short has a table in the NSH app");
    let defaultMin = 0;
    let defaultMax = 3;
    this.#units = null;
    this.#compact = compact ? table.compact : null;
    if (style === "decimal") {
      this.#style = table.decimal;
    } else if (style === "percent") {
      this.#style = table.percent;
      defaultMax = 0;
    } else if (style === "currency") {
      if (!options.currency) throw new TypeError("Currency code is required with currency style.");
      const display = options.currencyDisplay ?? "symbol";
      const currency = table.currencies[`${options.currency.toUpperCase()}:${display}`];
      if (!currency) throw new RangeError(`currency ${options.currency} (${display}) has no table in the NSH app: add it to CURRENCIES in tools/i18n/intl.mjs`);
      this.#style = currency;
      defaultMin = compact ? 0 : currency.fractionDigits;
      defaultMax = compact ? 0 : currency.fractionDigits;
      if (compact) this.#compact = currency.compact;
    } else if (style === "unit") {
      if (!options.unit) throw new TypeError("Unit is required with unit style.");
      const display = options.unitDisplay ?? "short";
      const units = table.units[`${options.unit}:${display}`];
      if (!units) throw new RangeError(`unit ${options.unit} (${display}) has no table in the NSH app: add it to UNITS in tools/i18n/intl.mjs`);
      this.#units = units;
      this.#style = table.decimal;
    } else {
      throw new RangeError(`style ${String(style)} has no table in the NSH app`);
    }
    this.#grouping = options.useGrouping === false ? null : this.#style.grouping;
    this.#minInteger = checkDigits("minimumIntegerDigits", options.minimumIntegerDigits, 1, 21) ?? 1;
    const minFraction = checkDigits("minimumFractionDigits", options.minimumFractionDigits, 0, 100);
    const maxFraction = checkDigits("maximumFractionDigits", options.maximumFractionDigits, 0, 100);
    const minSignificant = checkDigits("minimumSignificantDigits", options.minimumSignificantDigits, 1, 21);
    const maxSignificant = checkDigits("maximumSignificantDigits", options.maximumSignificantDigits, 1, 21);
    if (minSignificant !== undefined || maxSignificant !== undefined) {
      const min = minSignificant ?? 1;
      const max = maxSignificant ?? 21;
      if (min > max) throw new RangeError("maximumSignificantDigits value is out of range.");
      this.#rounding = { kind: "significant", minSignificant: min, maxSignificant: max };
    } else if (minFraction !== undefined || maxFraction !== undefined || !compact) {
      const min = minFraction ?? Math.min(defaultMin, maxFraction ?? defaultMin);
      const max = maxFraction ?? Math.max(defaultMax, min);
      if (min > max) throw new RangeError("maximumFractionDigits value is out of range.");
      this.#rounding = { kind: "fraction", minFraction: min, maxFraction: max };
    } else {
      this.#rounding = { kind: "morePrecision", minFraction: 0, maxFraction: 0, minSignificant: 1, maxSignificant: 2 };
    }
  }

  #body(rounded: Rounded, compact: boolean): string {
    const { decimal, group } = this.#locale.table.symbols;
    let integer = rounded.integer;
    const grouping = this.#grouping;
    if (grouping && grouping.primary > 0) {
      const minGrouping = compact ? Math.max(grouping.minGrouping, 2) : grouping.minGrouping;
      if (integer.length >= grouping.primary + minGrouping) {
        const groups = [integer.slice(-grouping.primary)];
        let rest = integer.slice(0, -grouping.primary);
        const size = grouping.secondary || grouping.primary;
        while (rest.length > size) {
          groups.unshift(rest.slice(-size));
          rest = rest.slice(0, -size);
        }
        if (rest) groups.unshift(rest);
        integer = groups.join(group);
      }
    }
    const text = rounded.fraction ? `${integer}${decimal}${rounded.fraction}` : integer;
    return localizeDigits(text, this.#locale.table.digits);
  }

  #rounded(value: Decimal): Rounded {
    const { value: result, minFraction, minSignificant } = round(value, this.#rounding);
    return digitsOf(result, minFraction, minSignificant, this.#minInteger);
  }

  #compactRounded(value: Decimal, table: CompactEntry[]): CompactRounded {
    if (isZero(value)) return { rounded: this.#rounded(value), entry: table[0] ?? null };
    const entryAt = (power: number) => table[Math.min(Math.max(power, 0), table.length - 1)];
    const multiplierAt = (power: number) => (power < 0 ? 0 : -(Math.min(power, table.length - 1) - entryAt(power).digits + 1));
    const power = magnitude(value);
    let multiplier = multiplierAt(power);
    let result = round(shift(value, multiplier), this.#rounding);
    if (!isZero(result.value) && magnitude(result.value) !== power + multiplier) {
      const next = multiplierAt(power + 1);
      if (next !== multiplier) {
        multiplier = next;
        result = round(shift(value, multiplier), this.#rounding);
      }
    }
    const shownPower = isZero(result.value) ? 0 : magnitude(result.value) - multiplier;
    const rounded = digitsOf(result.value, result.minFraction, result.minSignificant, this.#minInteger);
    return { rounded, entry: shownPower < 0 ? null : entryAt(shownPower) };
  }

  format(input: number | bigint | string): string {
    const value = Number(input);
    const { symbols } = this.#locale.table;
    if (Number.isNaN(value)) return this.#style.positive.replace("{n}", symbols.nan);
    if (!Number.isFinite(value)) return (value < 0 ? this.#style.negative : this.#style.positive).replace("{n}", symbols.infinity);
    let decimal = toDecimal(value);
    if (this.#options.style === "percent") decimal = shift(decimal, 2);
    if (this.#compact) {
      const { rounded, entry } = this.#compactRounded(decimal, this.#compact);
      const body = this.#body(rounded, true);
      if (!entry) return (rounded.negative ? this.#style.negative : this.#style.positive).replace("{n}", body);
      const isOne = rounded.integer === "1" && rounded.fraction === "";
      const category = pluralCategory(this.#locale.language, rounded);
      return patternFor(entry.patterns, rounded.negative, category, isOne).replace("{n}", body);
    }
    const rounded = this.#rounded(decimal);
    const body = this.#body(rounded, false);
    if (this.#units) {
      const category = pluralCategory(this.#locale.language, rounded);
      return patternFor(this.#units, rounded.negative, category, false).replace("{n}", body);
    }
    return (rounded.negative ? this.#style.negative : this.#style.positive).replace("{n}", body);
  }

  resolvedOptions(): ResolvedNumberFormatOptions {
    const rounding = this.#rounding;
    const options: ResolvedNumberFormatOptions = {
      locale: this.#locale.entry.resolved,
      numberingSystem: this.#locale.table.digits ? "arab" : "latn",
      style: this.#options.style ?? "decimal",
      notation: this.#options.notation ?? "standard",
      minimumIntegerDigits: this.#minInteger,
      useGrouping: this.#grouping !== null,
    };
    if (rounding.kind !== "significant") {
      options.minimumFractionDigits = rounding.minFraction;
      options.maximumFractionDigits = rounding.maxFraction;
    }
    if (rounding.kind !== "fraction") {
      options.minimumSignificantDigits = rounding.minSignificant;
      options.maximumSignificantDigits = rounding.maxSignificant;
    }
    if (this.#options.currency) options.currency = this.#options.currency.toUpperCase();
    if (this.#options.unit) {
      options.unit = this.#options.unit;
      options.unitDisplay = this.#options.unitDisplay ?? "short";
    }
    if (this.#compact) options.compactDisplay = "short";
    return options;
  }
}

export function formatNumberToLocaleString(value: number, locales?: string | readonly string[], options?: NumberFormatOptions): string {
  return new NumberFormat(locales, options).format(value);
}
