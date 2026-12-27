import { untracked } from "nsh";

import { useI18nStore } from "@/lib/i18n/store";

import { loadingLocale, locale, setLocale } from "../lib/i18n";

export function followProfileLocale(): () => void {
  return useI18nStore.subscribe((state, previous) => {
    if (state.locale !== previous.locale && state.locale !== untracked(() => loadingLocale() ?? locale())) void setLocale(state.locale);
  });
}
