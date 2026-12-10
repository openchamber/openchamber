import { computed, localeSettings, signal, Storage } from "nsh";
import { addTranslations, setLocale as setNshLocale, t as nshT, type TranslationKey } from "nsh/i18n";

import { CATALOG_URLS, type I18nParameters, type I18nValue } from "./catalog.generated";
import { applyPluralTemplate, formatTemplate, templateParts, type I18nParams } from "./format";
import { hasRightToLeftText, isolateInsertedText } from "@/lib/i18n/textDirection";
import { NumberFormat, PluralRules, setDefaultIntlTag } from "./intl";
import {
  DEFAULT_LOCALE,
  getIntlLocale,
  getLocaleDirection,
  LOCALE_LABEL_KEYS,
  LOCALE_STORAGE_KEY,
  LOCALES,
  normalizeLocale,
  supportedLocale,
  type LayoutDirection,
  type Locale,
} from "./runtime";

export type I18nKey = TranslationKey;

export type { I18nParams, I18nValue, LayoutDirection, Locale };

export { getInlineStartSide, getIntlLocale, getLocaleDirection, LOCALES, normalizeLocale } from "./runtime";

type ParamsOf<K> = K extends keyof I18nParameters ? I18nParameters[K] : never;

export type TranslateArgs<K extends I18nKey> = [ParamsOf<K>] extends [never] ? [] : [params: ParamsOf<K>];

const current = signal<Locale>(DEFAULT_LOCALE);

setNshLocale(DEFAULT_LOCALE);

export const locale = (): Locale => current();

export const direction = computed<LayoutDirection>(() => getLocaleDirection(current()));

export const currentIntlLocale = computed(() => getIntlLocale(current()));

const systemIntlLocale = () => getIntlLocale(normalizeLocale(localeSettings().languages[0]));

setDefaultIntlTag(systemIntlLocale);

export const loadingLocale = signal<Locale | null>(null);

const loaded = new Set<Locale>([DEFAULT_LOCALE]);
const loads = new Map<Locale, Promise<void>>();

export function loadLocale(target: Locale): Promise<void> {
  if (target === "en" || loaded.has(target)) return Promise.resolve();
  let pending = loads.get(target);
  if (!pending) {
    pending = (async () => {
      const response = await fetch(CATALOG_URLS[target]);
      if (!response.ok) throw new Error(`the ${target} catalog did not load (${response.status})`);
      // SAFETY: CATALOG_URLS name the catalogs tools/i18n/codegen.mjs writes, each a flat object of key to text.
      const dictionary = (await response.json()) as Record<string, string>;
      addTranslations({ [target]: dictionary });
      loaded.add(target);
    })().finally(() => loads.delete(target));
    loads.set(target, pending);
  }
  return pending;
}

export function applyLocale(next: Locale): void {
  if (!loaded.has(next)) throw new Error(`load ${next} with loadLocale before applying it`);
  setNshLocale(next);
  current.set(next);
}

let latestRequest = 0;

export async function showLocale(next: Locale): Promise<boolean> {
  const request = ++latestRequest;
  loadingLocale.set(next);
  try {
    await loadLocale(next);
  } catch {
    if (request === latestRequest) loadingLocale.set(null);
    return false;
  }
  if (request !== latestRequest) return false;
  applyLocale(next);
  loadingLocale.set(null);
  return true;
}

export async function setLocale(next: Locale): Promise<boolean> {
  if (!(await showLocale(next))) return false;
  await Storage.setItem(LOCALE_STORAGE_KEY, JSON.stringify({ locale: next }));
  return true;
}

async function storedLocale(): Promise<Locale | undefined> {
  try {
    const raw = await Storage.getItem(LOCALE_STORAGE_KEY);
    if (!raw) return undefined;
    // SAFETY: the stored value is read as unknown; only a string locale passes the check below.
    const stored = (JSON.parse(raw) as { locale?: unknown }).locale;
    return String(stored) === stored ? normalizeLocale(stored) : undefined;
  } catch {
    return undefined;
  }
}

export async function detectInitialLocale(hostLanguage?: string): Promise<Locale> {
  const stored = await storedLocale();
  if (stored) return stored;
  if (hostLanguage) return normalizeLocale(hostLanguage);
  for (const language of localeSettings().languages) {
    const supported = supportedLocale(language);
    if (supported) return supported;
  }
  return DEFAULT_LOCALE;
}

export async function initializeLocale(hostLanguage?: string): Promise<Locale> {
  const initial = await detectInitialLocale(hostLanguage);
  await showLocale(initial);
  return current();
}

// SAFETY: called without parameters, nsh's t returns the text with its %{name} placeholders as written, which formatTemplate fills.
const translateRaw = nshT as (key: I18nKey) => string;

export function template(key: I18nKey): string {
  return formatTemplate(translateRaw(key));
}

export function applyPlural(text: string, count: number, target: Locale = current()): string {
  const category = new PluralRules(target).select(count);
  const number = new NumberFormat(target).format(count);
  return applyPluralTemplate(text, count, category, number);
}

export function t<K extends I18nKey>(key: K, ...args: TranslateArgs<K>): string;
export function t(key: I18nKey, params?: I18nParams): string {
  return translate(key, params);
}

export function translate(key: I18nKey, params?: I18nParams): string {
  let text = translateRaw(key);
  const count = Number(params?.count);
  if (params && Object.is(count, params.count) && text.includes("{count, plural,")) {
    text = applyPlural(text, count);
  }
  return formatTemplate(text, params);
}

const isPrimitive = <N>(value: N | I18nValue): value is I18nValue => value === null || Object(value) !== value;

export function tRich<N>(key: I18nKey, values: Record<string, N | I18nValue>): Array<string | N> {
  const raw = translateRaw(key);
  const sentenceHasRightToLeft = hasRightToLeftText(raw);
  const parts: Array<string | N> = [];
  for (const part of templateParts(raw)) {
    if ("text" in part) {
      parts.push(part.text);
      continue;
    }
    const value = values[part.name];
    if (value === null || value === undefined) parts.push(`{${part.name}}`);
    else if (!isPrimitive(value)) parts.push(value);
    else {
      const text = String(value);
      parts.push(text === value ? isolateInsertedText(text, sentenceHasRightToLeft) : text);
    }
  }
  return parts;
}

export function label(target: Locale): string {
  return t(LOCALE_LABEL_KEYS[target]);
}
