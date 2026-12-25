import { computed, effect, untracked } from "nsh";

import { I18nContext, type I18nContextValue } from "@/lib/i18n/react-context";
import { dict as englishDictionary } from "@/lib/i18n/messages/en";
import { getLocaleDirection, LOCALES, type Locale } from "@/lib/i18n/runtime";
import { formatMessage, useI18nStore, type I18nDictionary } from "@/lib/i18n/store";
import { label, locale, setLocale, templateIn } from "../lib/i18n";
import { dictionaryOnUse } from "../lib/i18n/dictionary";
import { provide, provideToEveryHook } from "./hooks/use-hook";

const dictionaries = new Map<Locale, I18nDictionary>();

function dictionaryOf(target: Locale): I18nDictionary {
  let dictionary = dictionaries.get(target);
  if (!dictionary) {
    dictionary = dictionaryOnUse(() => Object.keys(englishDictionary), (key) => key in englishDictionary ? untracked(() => templateIn(target, key)) : null);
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
