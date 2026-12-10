import { LOCALES, type Locale } from "./catalog.generated";

export { LOCALES, type Locale };

export const DEFAULT_LOCALE: Locale = "en";

export type LayoutDirection = "ltr" | "rtl";

const RTL_LOCALES: ReadonlySet<Locale> = new Set<Locale>(["ar", "he"]);

export function getLocaleDirection(locale: Locale): LayoutDirection {
  return RTL_LOCALES.has(locale) ? "rtl" : "ltr";
}

export function getInlineStartSide(direction: LayoutDirection): "left" | "right" {
  return direction === "rtl" ? "right" : "left";
}

export const LOCALE_LABEL_KEYS = {
  en: "common.language.english",
  fr: "common.language.french",
  nl: "common.language.dutch",
  "zh-CN": "common.language.simplifiedChinese",
  "zh-TW": "common.language.traditionalChinese",
  uk: "common.language.ukrainian",
  es: "common.language.spanish",
  "pt-BR": "common.language.brazilianPortuguese",
  ko: "common.language.korean",
  pl: "common.language.polish",
  de: "common.language.german",
  ja: "common.language.japanese",
  tr: "common.language.turkish",
  ar: "common.language.arabic",
  he: "common.language.hebrew",
  it: "common.language.italian",
  gl: "common.language.galician",
} as const satisfies Record<Locale, string>;

export const LOCALE_STORAGE_KEY = "openchamber.i18n.v1";

const INTL_LOCALE_BY_LOCALE = {
  en: "en-US",
  de: "de-DE",
  fr: "fr-FR",
  nl: "nl-NL",
  "zh-CN": "zh-CN",
  "zh-TW": "zh-TW",
  uk: "uk-UA",
  es: "es-ES",
  "pt-BR": "pt-BR",
  ko: "ko-KR",
  pl: "pl-PL",
  ja: "ja-JP",
  tr: "tr-TR",
  ar: "ar-u-nu-latn",
  he: "he-IL",
  it: "it-IT",
  gl: "gl-ES",
} as const satisfies Record<Locale, string>;

export const getIntlLocale = (locale: Locale): string => INTL_LOCALE_BY_LOCALE[locale] ?? "en-US";

const PREFIXED: ReadonlyArray<readonly [Locale, readonly string[]]> = [
  ["en", ["en"]],
  ["fr", ["fr"]],
  ["nl", ["nl"]],
  ["uk", ["uk", "ua"]],
  ["es", ["es"]],
  ["ko", ["ko"]],
  ["ja", ["ja"]],
  ["de", ["de"]],
  ["pl", ["pl"]],
  ["tr", ["tr"]],
  ["ar", ["ar"]],
  ["he", ["he", "iw"]],
  ["it", ["it"]],
  ["gl", ["gl"]],
];

export function supportedLocale(value: string | undefined | null): Locale | undefined {
  if (!value) return undefined;
  const normalized = value.toLowerCase().replace(/_/g, "-");
  if (normalized === "zh-cn" || normalized === "zh-hans" || normalized.startsWith("zh-hans-")) return "zh-CN";
  if (normalized === "zh-tw" || normalized === "zh-hk" || normalized === "zh-mo" || normalized === "zh-hant" || normalized.startsWith("zh-hant-")) return "zh-TW";
  if (normalized.startsWith("zh")) return "zh-CN";
  if (normalized.startsWith("en")) return "en";
  if (normalized === "pt" || normalized === "pt-br" || normalized.startsWith("pt-br-")) return "pt-BR";
  for (const [locale, prefixes] of PREFIXED) {
    if (prefixes.some((prefix) => normalized === prefix || normalized.startsWith(`${prefix}-`))) return locale;
  }
  return undefined;
}

export function normalizeLocale(value: string | undefined | null): Locale {
  return supportedLocale(value) ?? DEFAULT_LOCALE;
}
