import { describe, expect, test } from "nsh/test";

import { DateTimeFormat, dateToLocaleString, DisplayNames, NumberFormat, RelativeTimeFormat } from "../../src/lib/i18n/intl";

const number = (locale: string, value: number, options?: ConstructorParameters<typeof NumberFormat>[1]) => new NumberFormat(locale, options).format(value);

describe("intl edge cases, as Electron's ICU writes them", () => {
  test("a bare or script tag finds its region's table", () => {
    expect(number("pt", 1234.5)).toBe("1.234,5");
    expect(number("zh", 1234.5)).toBe("1,234.5");
    expect(new DateTimeFormat("zh-Hant", { timeStyle: "short" }).format(new Date(2026, 0, 5, 15, 4))).toBe("下午3:04");
  });

  test("special values", () => {
    expect(number("de-DE", Number.NaN)).toBe("NaN");
    expect(number("de-DE", Number.NEGATIVE_INFINITY)).toBe("-∞");
    expect(number("en-US", -0)).toBe("-0");
    expect(number("en-US", -0.001, { maximumFractionDigits: 2 })).toBe("-0");
    expect(number("en-US", 1e21)).toBe("1,000,000,000,000,000,000,000");
    expect(number("en-US", 1e-7)).toBe("0");
    expect(number("en-US", Number.NaN, { style: "currency", currency: "USD" })).toBe("$NaN");
    expect(number("ar-u-nu-latn", -5, { style: "currency", currency: "USD" })).toBe("‏‎-5.00 US$");
    expect(dateToLocaleString(new Date(Number.NaN), "en-US")).toBe("Invalid Date");
  });

  test("rounding and digit options", () => {
    expect(number("en-US", 0.0105, { style: "percent" })).toBe("1%");
    expect(number("en-US", 1.5e18, { notation: "compact" })).toBe("1,500,000T");
    expect(number("en-US", 999950, { notation: "compact" })).toBe("1M");
    expect(number("en-US", 12.5, { style: "currency", currency: "USD", maximumFractionDigits: 0 })).toBe("$13");
    expect(number("en-US", 1.5, { minimumFractionDigits: 5 })).toBe("1.50000");
    expect(() => number("en-US", 1, { minimumFractionDigits: 3, maximumFractionDigits: 1 })).toThrow();
  });

  test("relative times", () => {
    expect(new RelativeTimeFormat("en-US", { numeric: "always" }).format(-0, "day")).toBe("0 days ago");
    expect(new RelativeTimeFormat("uk-UA").format(1.5, "hour")).toBe("через 1,5 години");
  });

  test("languages are named in the reader's language, and an unknown code stays as written", () => {
    const name = (locale: string, code: string) => new DisplayNames([locale], { type: "language" }).of(code);
    expect(name("en-US", "pt-BR")).toBe("Brazilian Portuguese");
    expect(name("uk", "fr")).toBe("французька");
    expect(name("ja", "uk")).toBe("ウクライナ語");
    expect(name("en-US", "xx")).toBe("xx");
  });

  test("a range of days names what both ends share once", () => {
    const range = (locale: string, start: [number, number, number], end: [number, number, number]) =>
      new DateTimeFormat(locale, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).formatRange(new Date(Date.UTC(...start)), new Date(Date.UTC(...end)));
    expect(range("en-US", [2026, 10, 1], [2026, 10, 14])).toBe("Nov 1 – 14, 2026");
    expect(range("en-US", [2026, 9, 30], [2026, 10, 14])).toBe("Oct 30 – Nov 14, 2026");
    expect(range("en-US", [2025, 11, 30], [2026, 0, 4])).toBe("Dec 30, 2025 – Jan 4, 2026");
    expect(range("en-US", [2026, 10, 1], [2026, 10, 1])).toBe("Nov 1, 2026");
    expect(range("uk-UA", [2026, 10, 1], [2026, 10, 14])).toBe("1–14 лист. 2026 р.");
    expect(range("ja-JP", [2026, 10, 1], [2026, 10, 14])).toBe("2026/11/01～2026/11/14");
  });

  test("a date skeleton without a table names the list to extend", () => {
    expect(() => new DateTimeFormat("en-US", { year: "numeric", second: "2-digit" })).toThrow();
  });
});
