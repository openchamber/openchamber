import { messages, turns } from '../../notification-texts.js';
import { binding } from '../../native.js';
import type * as Locales from '../../../contracts/lib/notifications/template-locales.js';

type Locale = keyof typeof messages;
type Input = string | null | undefined;
const normalize = binding<(value: Input, table: typeof messages) => Locale>('account.locale');
const templates = binding<(texts: typeof messages.en, titles: typeof turns.en) =>
  ReturnType<typeof Locales.defaultNotificationTemplates>>('account.templates');
export const NOTIFICATION_TEXT_BY_LOCALE = messages;
export const normalizeNotificationLocale = (locale: Input) => normalize(locale, messages);
export const notificationTexts = (locale: Input) => messages[normalizeNotificationLocale(locale)];
export function defaultNotificationTemplates(locale: Input) {
  const tag = normalizeNotificationLocale(locale);
  return templates(messages[tag], turns[tag]);
}
export const withTemplateDefaults = binding<typeof Locales.withTemplateDefaults>('account.templateDefaults');
export const renderNotificationText: typeof Locales.renderNotificationText = (template, values) =>
  template.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ''));
