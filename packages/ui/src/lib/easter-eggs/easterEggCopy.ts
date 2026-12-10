import { create } from 'zustand';

import { useI18nStore, type Locale } from '@/lib/i18n/store';
import { useI18n } from '@/lib/i18n/useI18n';

import { copy as enCopy } from './copy/en';
import type { EasterEggCopy } from './copy/types';

const LOADERS = {
  de: () => import('./copy/de'),
  fr: () => import('./copy/fr'),
  nl: () => import('./copy/nl'),
  'zh-CN': () => import('./copy/zh-CN'),
  'zh-TW': () => import('./copy/zh-TW'),
  uk: () => import('./copy/uk'),
  es: () => import('./copy/es'),
  'pt-BR': () => import('./copy/pt-BR'),
  ko: () => import('./copy/ko'),
  pl: () => import('./copy/pl'),
  ja: () => import('./copy/ja'),
  tr: () => import('./copy/tr'),
  ar: () => import('./copy/ar'),
  he: () => import('./copy/he'),
  it: () => import('./copy/it'),
  gl: () => import('./copy/gl'),
} satisfies Record<Exclude<Locale, 'en'>, () => Promise<{ copy: EasterEggCopy }>>;

const useCopyStore = create<{ byLocale: Partial<Record<Locale, EasterEggCopy>> }>(() => ({ byLocale: { en: enCopy } }));

const requested = new Set<Locale>(['en']);

const request = (locale: Locale) => {
  if (locale === 'en' || requested.has(locale)) return;
  requested.add(locale);
  LOADERS[locale]()
    .then(({ copy }) => useCopyStore.setState((state) => ({ byLocale: { ...state.byLocale, [locale]: copy } })))
    .catch(() => requested.delete(locale));
};

request(useI18nStore.getState().locale);
useI18nStore.subscribe((state) => request(state.locale));

export function useEasterEggCopy(): EasterEggCopy | null {
  const { locale } = useI18n();
  return useCopyStore((state) => state.byLocale[locale] ?? null);
}
