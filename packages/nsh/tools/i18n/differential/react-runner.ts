import { useI18nStore, formatMessage } from '../../../../ui/src/lib/i18n/store';
import type { I18nKey } from '../../../../ui/src/lib/i18n';
import { getIntlLocale } from '../../../../ui/src/lib/i18n/intl';
import { formatCompactNumber } from '../../../../ui/src/lib/numberFormat';
import { formatMoney } from '../../../../ui/src/lib/money';
import { formatDateTimeForPreference, formatTimeForPreference } from '../../../../ui/src/lib/timeFormat';
import { formatRetryCountdown } from '../../../../ui/src/lib/retryCountdown';
import { applyPlural } from '../../../../ui/src/lib/agentStatus';
import { dict as en } from '../../../../ui/src/lib/i18n/messages/en';
import { dict as de } from '../../../../ui/src/lib/i18n/messages/de';
import { dict as fr } from '../../../../ui/src/lib/i18n/messages/fr';
import { dict as nl } from '../../../../ui/src/lib/i18n/messages/nl';
import { dict as zhCN } from '../../../../ui/src/lib/i18n/messages/zh-CN';
import { dict as zhTW } from '../../../../ui/src/lib/i18n/messages/zh-TW';
import { dict as uk } from '../../../../ui/src/lib/i18n/messages/uk';
import { dict as es } from '../../../../ui/src/lib/i18n/messages/es';
import { dict as ptBR } from '../../../../ui/src/lib/i18n/messages/pt-BR';
import { dict as ko } from '../../../../ui/src/lib/i18n/messages/ko';
import { dict as pl } from '../../../../ui/src/lib/i18n/messages/pl';
import { dict as ja } from '../../../../ui/src/lib/i18n/messages/ja';
import { dict as tr } from '../../../../ui/src/lib/i18n/messages/tr';
import { dict as ar } from '../../../../ui/src/lib/i18n/messages/ar';
import { dict as he } from '../../../../ui/src/lib/i18n/messages/he';
import { dict as it } from '../../../../ui/src/lib/i18n/messages/it';
import { dict as gl } from '../../../../ui/src/lib/i18n/messages/gl';
import { buildCases, type Case } from './cases';

const DICTIONARIES = { en, de, fr, nl, 'zh-CN': zhCN, 'zh-TW': zhTW, uk, es, 'pt-BR': ptBR, ko, pl, ja, tr, ar, he, it, gl } as const;

function run(entry: Case): string {
  const { locale } = entry;
  const dictionary = DICTIONARIES[locale];
  useI18nStore.setState({ locale, dictionary });
  const intl = getIntlLocale(locale);
  switch (entry.fn) {
    case 'number': {
      const [options, value] = entry.args;
      return options === null ? value.toLocaleString(intl) : new Intl.NumberFormat(intl, options).format(value);
    }
    case 'date': {
      const [options, call, time] = entry.args;
      const date = new Date(time);
      const dateOptions = options ?? undefined;
      if (call === 'format') return new Intl.DateTimeFormat(intl, dateOptions).format(date);
      if (call === 'date') return date.toLocaleDateString(intl, dateOptions);
      if (call === 'time') return date.toLocaleTimeString(intl, dateOptions);
      return date.toLocaleString(intl, dateOptions);
    }
    case 'formatMoney':
      return formatMoney(entry.args[0]);
    case 'formatCompactNumber':
      return formatCompactNumber(entry.args[0]);
    case 'formatRetryCountdown':
      return formatRetryCountdown(entry.args[0], locale);
    case 'formatTimeForPreference':
      return formatTimeForPreference(...entry.args);
    case 'formatDateTimeForPreference':
      return formatDateTimeForPreference(...entry.args);
    case 'relative':
      return new Intl.RelativeTimeFormat(intl, entry.args[0]).format(entry.args[1], entry.args[2]);
    case 'applyPlural':
      // SAFETY: cases.ts takes its plural keys from the React catalog.
      return applyPlural(dictionary[entry.args[0] as I18nKey], entry.args[1], locale);
    case 'plural':
      return new Intl.PluralRules(locale).select(entry.args[0]);
    case 'list':
      return new Intl.ListFormat(intl, entry.args[0]).format(entry.args[1]);
    case 't':
      // SAFETY: cases.ts takes its translation keys from the React catalog.
      return formatMessage(dictionary, entry.args[0] as I18nKey, entry.args[1] ?? undefined);
  }
}

const { headline, sweep } = buildCases();
const ZONED = new Set(['date', 'formatTimeForPreference', 'formatDateTimeForPreference']);
const expected = (list: Case[]) => list.map((entry) => ({ ...entry, expected: run(entry), zoned: ZONED.has(entry.fn) && !JSON.stringify(entry.args).includes('"timeZone"') }));
process.stdout.write(JSON.stringify({
  source: {
    electron: process.versions.electron,
    icu: process.versions.icu,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    offsets: [Date.UTC(2026, 0, 15), Date.UTC(2026, 6, 15)].map((time) => new Date(time).getTimezoneOffset()),
  },
  headline: expected(headline),
  sweep: expected(sweep),
}));
