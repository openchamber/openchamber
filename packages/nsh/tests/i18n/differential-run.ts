import { applyLocale, applyPlural, t, template, type I18nKey, type Locale } from "../../src/lib/i18n";
import { getIntlLocale } from "../../src/lib/i18n/runtime";
import {
  DateTimeFormat,
  dateToLocaleDateString,
  dateToLocaleString,
  dateToLocaleTimeString,
  formatNumberToLocaleString,
  ListFormat,
  NumberFormat,
  PluralRules,
  RelativeTimeFormat,
  type DateTimeFormatOptions,
  type ListFormatOptions,
  type NumberFormatOptions,
  type RelativeTimeFormatOptions,
  type RelativeTimeUnit,
} from "../../src/lib/i18n/intl";
import { formatMoney } from "../../src/lib/money";
import { formatCompactNumber } from "../../src/lib/numberFormat";
import { formatRetryCountdown } from "../../src/lib/retryCountdown";
import { formatDateTimeForPreference, formatTimeForPreference, type TimeFormatPreference } from "../../src/lib/timeFormat";

export type DifferentialCase = { id: string; group: string; locale: string; fn: string; args: unknown[]; expected: string; zoned?: boolean };

export type Fixture = {
  source: { electron: string; icu: string; timeZone: string; offsets: number[] };
  headline: DifferentialCase[];
  sweep?: DifferentialCase[];
};

type Kind = "format" | "date" | "time" | "all";

export function runCase(entry: DifferentialCase): string {
  const locale = entry.locale as Locale;
  applyLocale(locale);
  const intl = getIntlLocale(locale);
  const args = entry.args.map((value) => (value === null ? undefined : value));
  switch (entry.fn) {
    case "number": {
      const [options, value] = args as [NumberFormatOptions | undefined, number];
      return options === undefined ? formatNumberToLocaleString(value, intl) : new NumberFormat(intl, options).format(value);
    }
    case "date": {
      const [options, kind, time] = args as [DateTimeFormatOptions | undefined, Kind, number];
      if (kind === "format") return new DateTimeFormat(intl, options).format(time);
      if (kind === "date") return dateToLocaleDateString(time, intl, options);
      if (kind === "time") return dateToLocaleTimeString(time, intl, options);
      return dateToLocaleString(time, intl, options);
    }
    case "formatMoney":
      return formatMoney(args[0] as number);
    case "formatCompactNumber":
      return formatCompactNumber(args[0] as number);
    case "formatRetryCountdown":
      return formatRetryCountdown(args[0] as number, locale);
    case "formatTimeForPreference":
      return formatTimeForPreference(args[0] as number, args[1] as TimeFormatPreference, args[2] as { precision?: "minute" | "second"; hour?: "numeric" | "2-digit" });
    case "formatDateTimeForPreference":
      return formatDateTimeForPreference(args[0] as number, args[1] as TimeFormatPreference, args[2] as DateTimeFormatOptions);
    case "relative": {
      const [options, value, unit] = args as [RelativeTimeFormatOptions, number, RelativeTimeUnit];
      return new RelativeTimeFormat(intl, options).format(value, unit);
    }
    case "applyPlural":
      return applyPlural(template(args[0] as I18nKey), args[1] as number, locale);
    case "plural":
      return new PluralRules(locale).select(args[0] as number);
    case "list": {
      const [options, items] = args as [ListFormatOptions, string[]];
      return new ListFormat(intl, options).format(items);
    }
    case "t": {
      const translate = t as unknown as (key: string, params?: Record<string, unknown>) => string;
      return translate(args[0] as string, args[1] as Record<string, unknown> | undefined);
    }
    default:
      throw new Error(`unknown case ${entry.fn}`);
  }
}

export function differences(cases: DifferentialCase[]): Array<{ entry: DifferentialCase; actual: string }> {
  const out: Array<{ entry: DifferentialCase; actual: string }> = [];
  for (const entry of cases) {
    let actual: string;
    try {
      actual = runCase(entry);
    } catch (error) {
      actual = `threw ${String(error)}`;
    }
    if (actual !== entry.expected) out.push({ entry, actual });
  }
  return out;
}

const OFFSET_PROBES = [Date.UTC(2026, 0, 15), Date.UTC(2026, 6, 15)];

export function sameZone(data: Fixture): boolean {
  return OFFSET_PROBES.every((time, index) => new Date(time).getTimezoneOffset() === data.source.offsets[index]);
}

export function report(name: string, cases: DifferentialCase[], data: Fixture): number {
  const found = differences(cases);
  for (const { entry, actual } of found.slice(0, 40)) {
    console.log(`${entry.locale} ${entry.group} ${JSON.stringify(entry.args)}: NSH ${JSON.stringify(actual)}, React ${JSON.stringify(entry.expected)}`);
  }
  console.log(`${name}: ${cases.length - found.length}/${cases.length} equal (React on Electron ${data.source.electron}, ICU ${data.source.icu}, ${data.source.timeZone})`);
  return found.length;
}
