// Runs the differential cases through the React app's own code, under
// Electron's Node (ELECTRON_RUN_AS_NODE), whose ICU is the renderer's, and
// prints the fixture the NSH test compares against. differential.mjs
// bundles it with Bun and starts it.
import { useI18nStore, formatMessage } from '../../../../ui/src/lib/i18n/store';
import type { I18nKey, Locale } from '../../../../ui/src/lib/i18n';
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

type Kind = 'format' | 'date' | 'time' | 'all';

function run(entry: Case): string {
  const locale = entry.locale as Locale;
  const dictionary = DICTIONARIES[locale];
  useI18nStore.setState({ locale, dictionary });
  const intl = getIntlLocale(locale);
  const args = entry.args as never[];
  switch (entry.fn) {
    case 'number': {
      const [options, value] = args as [Intl.NumberFormatOptions | undefined, number];
      return options === undefined ? value.toLocaleString(intl) : new Intl.NumberFormat(intl, options).format(value);
    }
    case 'date': {
      const [options, kind, time] = args as [Intl.DateTimeFormatOptions | undefined, Kind, number];
      const date = new Date(time);
      if (kind === 'format') return new Intl.DateTimeFormat(intl, options).format(date);
      if (kind === 'date') return date.toLocaleDateString(intl, options);
      if (kind === 'time') return date.toLocaleTimeString(intl, options);
      return date.toLocaleString(intl, options);
    }
    case 'formatMoney':
      return formatMoney(args[0]);
    case 'formatCompactNumber':
      return formatCompactNumber(args[0]);
    case 'formatRetryCountdown':
      return formatRetryCountdown(args[0], locale);
    case 'formatTimeForPreference':
      return formatTimeForPreference(args[0], args[1], args[2]);
    case 'formatDateTimeForPreference':
      return formatDateTimeForPreference(args[0], args[1], args[2]);
    case 'relative': {
      const [options, value, unit] = args as [Intl.RelativeTimeFormatOptions, number, Intl.RelativeTimeFormatUnit];
      return new Intl.RelativeTimeFormat(intl, options).format(value, unit);
    }
    case 'applyPlural':
      return applyPlural(dictionary[args[0] as I18nKey], args[1], locale);
    case 'plural':
      return new Intl.PluralRules(locale).select(args[0]);
    case 'list': {
      const [options, items] = args as [Intl.ListFormatOptions, string[]];
      return new Intl.ListFormat(intl, options).format(items);
    }
    case 't':
      return formatMessage(dictionary, args[0] as I18nKey, args[1]);
    default:
      throw new Error(`unknown case ${entry.fn}`);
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
