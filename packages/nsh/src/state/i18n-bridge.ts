import { computed, effect, untracked } from "nsh";

import { I18nContext, type I18nContextValue } from "@/lib/i18n/react-context";
import { dict as englishDictionary } from "@/lib/i18n/messages/en";
import { getLocaleDirection, LOCALES } from "@/lib/i18n/runtime";
import { formatMessage, useI18nStore, type I18nDictionary, type I18nKey } from "@/lib/i18n/store";
import { label, locale, setLocale, template } from "../lib/i18n";
import { provide, provideToEveryHook } from "./hooks/use-hook";

// SAFETY: the keys of the English dictionary are the I18nKey union, which is derived from that dictionary.
const KEYS = Object.keys(englishDictionary) as I18nKey[];

const dictionaries = new Map<string, I18nDictionary>();

function dictionaryOf(target: string): I18nDictionary {
  let dictionary = dictionaries.get(target);
  if (!dictionary) {
    dictionary = { ...englishDictionary };
    for (const key of KEYS) dictionary[key] = template(key);
    dictionaries.set(target, dictionary);
  }
  return dictionary;
}

const chooseLocale = (next: I18nContextValue["locale"]) => setLocale(next);

export const i18nContextValue = computed<I18nContextValue>(() => {
  const current = locale();
  const dictionary = dictionaryOf(current);
  return {
    locale: current,
    direction: getLocaleDirection(current),
    locales: LOCALES,
    setLocale: (next) => void chooseLocale(next),
    label: (target) => label(target),
    t: (key, params) => formatMessage(dictionary, key, params),
  };
});

export function bridgeI18n(): void {
  provideToEveryHook(provide(I18nContext, i18nContextValue));
  effect(() => {
    const current = locale();
    const dictionary = dictionaryOf(current);
    untracked(() => useI18nStore.setState({ locale: current, dictionary, loadingLocale: null, setLocale: chooseLocale, applyProfileLocale: chooseLocale }));
  });
}
