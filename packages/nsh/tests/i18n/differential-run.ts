import { applyLocale, applyPlural, t, template, type I18nKey, type I18nParams } from "../../src/lib/i18n";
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
} from "../../src/lib/i18n/intl";
import { formatMoney } from "../../src/lib/money";
import { formatCompactNumber } from "../../src/lib/numberFormat";
import { formatRetryCountdown } from "../../src/lib/retryCountdown";
import { formatDateTimeForPreference, formatTimeForPreference } from "../../src/lib/timeFormat";
import type { Case } from "../../tools/i18n/differential/cases";

export type DifferentialCase = Case<I18nKey> & { expected: string; zoned?: boolean };

export type Fixture = {
  source: { electron: string; icu: string; timeZone: string; offsets: number[] };
  headline: DifferentialCase[];
  sweep?: DifferentialCase[];
};

// SAFETY: a case pairs each key with the parameters cases.ts gives it, which t's per-key parameter types cannot follow through the fixture.
const translate = t as (key: I18nKey, params?: I18nParams) => string;

export function runCase(entry: DifferentialCase): string {
  const { locale } = entry;
  applyLocale(locale);
  const intl = getIntlLocale(locale);
  switch (entry.fn) {
    case "number": {
      const [options, value] = entry.args;
      return options === null ? formatNumberToLocaleString(value, intl) : new NumberFormat(intl, options).format(value);
    }
    case "date": {
      const [options, call, time] = entry.args;
      const dateOptions = options ?? undefined;
      if (call === "format") return new DateTimeFormat(intl, dateOptions).format(time);
      if (call === "date") return dateToLocaleDateString(time, intl, dateOptions);
      if (call === "time") return dateToLocaleTimeString(time, intl, dateOptions);
      return dateToLocaleString(time, intl, dateOptions);
    }
    case "formatMoney":
      return formatMoney(entry.args[0]);
    case "formatCompactNumber":
      return formatCompactNumber(entry.args[0]);
    case "formatRetryCountdown":
      return formatRetryCountdown(entry.args[0], locale);
    case "formatTimeForPreference":
      return formatTimeForPreference(...entry.args);
    case "formatDateTimeForPreference":
      return formatDateTimeForPreference(...entry.args);
    case "relative":
      return new RelativeTimeFormat(intl, entry.args[0]).format(entry.args[1], entry.args[2]);
    case "applyPlural":
      return applyPlural(template(entry.args[0]), entry.args[1], locale);
    case "plural":
      return new PluralRules(locale).select(entry.args[0]);
    case "list":
      return new ListFormat(intl, entry.args[0]).format(entry.args[1]);
    case "t":
      return translate(entry.args[0], entry.args[1] ?? undefined);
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
