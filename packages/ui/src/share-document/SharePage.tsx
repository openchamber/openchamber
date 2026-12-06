import React from 'react';
import { DirectionProvider } from '@base-ui/react/direction-provider';

import { UiBlock, type UiBlockHost } from '@/components/chat/uiBlocks/UiBlock';
import { pageAnswerSummary, uiBlockAnswerData, type UiBlockAnswer } from '@/components/chat/uiBlocks/answer';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ThemeSystemContext, type ThemeContextValue } from '@/contexts/theme-system-context';
import { formatTemplate } from '@/lib/i18n/format';
import { I18nContext, type I18nContextValue } from '@/lib/i18n/react-context';
import { getLocaleDirection, LOCALE_LABEL_KEYS, LOCALES, type Locale } from '@/lib/i18n/runtime';
import { DEFAULT_DARK_THEME_ID, DEFAULT_LIGHT_THEME_ID } from '@/lib/theme/themes';
import type { JsonValue } from '@/lib/opencode/model';
import type { Theme } from '@/types/theme';
import { MessageSharePage, PlanSharePage, type ShareSend } from './AuthoredSharePage';
import { SHARE_DOCUMENT_MESSAGES } from './messages.generated';
import type { SharePageData } from './page';
import { setShareIntlLocale } from './shims/i18n';
import { darkScheme, darkTheme, lightTheme } from './themes';


const intlTag = (locale: Locale): string => (locale === 'ar' ? 'ar-u-nu-latn' : locale);

const noop = () => undefined;
const noopAsync = async () => undefined;

function useSchemeTheme(): Theme {
  return React.useSyncExternalStore(
    (notify) => {
      darkScheme.addEventListener('change', notify);
      return () => darkScheme.removeEventListener('change', notify);
    },
    () => (darkScheme.matches ? darkTheme : lightTheme),
  );
}

export function SharePage({ page, initialLocale, subscribeLocale, subscribeAnswer, submit }: {
  page: SharePageData;
  initialLocale: Locale;
  subscribeLocale: (listener: (locale: Locale) => void) => void;
  subscribeAnswer: (listener: (answer: JsonValue) => void) => void;
  submit: (data: JsonValue, summary: string) => Promise<void>;
}) {
  const [locale, setLocale] = React.useState(initialLocale);
  React.useEffect(() => subscribeLocale(setLocale), [subscribeLocale]);
  const direction = getLocaleDirection(locale);
  React.useLayoutEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = direction;
    setShareIntlLocale(intlTag(locale));
  }, [direction, locale]);

  const i18n = React.useMemo<I18nContextValue>(() => {
    const dictionary = new Map(Object.entries(SHARE_DOCUMENT_MESSAGES[locale]));
    const english = new Map(Object.entries(SHARE_DOCUMENT_MESSAGES.en));
    const t: I18nContextValue['t'] = (key, params) => formatTemplate(dictionary.get(key) ?? english.get(key) ?? key, params);
    return { locale, direction, locales: LOCALES, setLocale: noop, label: (target) => t(LOCALE_LABEL_KEYS[target]), t };
  }, [direction, locale]);

  const currentTheme = useSchemeTheme();
  const theme = React.useMemo<ThemeContextValue>(() => ({
    currentTheme,
    availableThemes: [lightTheme, darkTheme],
    customThemeIds: [],
    setTheme: noop,
    customThemesLoading: false,
    reloadCustomThemes: noopAsync,
    importTheme: async () => currentTheme,
    deleteImportedTheme: noopAsync,
    isSystemPreference: true,
    setSystemPreference: noop,
    themeMode: 'system',
    setThemeMode: noop,
    lightThemeId: DEFAULT_LIGHT_THEME_ID,
    darkThemeId: DEFAULT_DARK_THEME_ID,
    setLightThemePreference: noop,
    setDarkThemePreference: noop,
  }), [currentTheme]);

  const [sent, setSent] = React.useState<JsonValue | null>(null);
  React.useEffect(() => subscribeAnswer(setSent), [subscribeAnswer]);
  const send = React.useCallback(async (data: JsonValue, summary: string) => {
    await submit(data, summary);
    setSent(data);
  }, [submit]);
  const pageSend: ShareSend = sent !== null || !page.expectAnswer ? null : send;

  return (
    <I18nContext.Provider value={i18n}>
      <DirectionProvider direction={direction}>
        <ThemeSystemContext.Provider value={theme}>
          <TooltipProvider>
            {'ui' in page ? <UiSharePage source={page.ui} sent={sent} send={pageSend} />
              : page.format === 'message' ? <MessageSharePage title={page.title} text={page.text} sent={sent} send={pageSend} />
                : <PlanSharePage title={page.title} steps={page.steps} sent={sent} send={pageSend} />}
          </TooltipProvider>
        </ThemeSystemContext.Provider>
      </DirectionProvider>
    </I18nContext.Provider>
  );
}

function UiSharePage({ source, sent, send }: { source: string; sent: JsonValue | null; send: ShareSend }) {
  const answered = React.useMemo(() => uiBlockAnswerData.safeParse(sent).data ?? null, [sent]);
  const host = React.useMemo<UiBlockHost>(() => ({
    kind: 'page',
    submit: send ? async (answer: UiBlockAnswer) => { await send(answer.data, pageAnswerSummary(answer.summary)); } : null,
    answered,
  }), [answered, send]);
  return <UiBlock source={source} complete host={host} />;
}
