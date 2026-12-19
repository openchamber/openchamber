import type { SettingsSearchItem } from './search';

export const CLASSIFICATION_SEARCH_ITEMS: readonly SettingsSearchItem[] = [
  {
    id: 'providers.classification',
    page: 'providers',
    titleKey: 'settings.classification.page.title',
    descriptionKey: 'settings.classification.page.description',
    keywords: ['jev', 'typesafe', 'zen', 'api key', 'token', 'safety net', 'auto', 'routing', 'classification', 'promotion', 'off', 'disable', 'privacy', 'custom endpoint', 'base url', 'openai-compatible', 'system one', 'self-hosted', 'proxy', 'gemini', 'google', 'decisions', 'copilot', 'github'],
    isAvailable: (ctx) => !ctx.isVSCode && ctx.routingAvailable,
  },
  {
    id: 'providers.classification.format',
    page: 'providers',
    titleKey: 'settings.classification.custom.format.label',
    keywords: ['api format', 'decisions', 'system one', 'openai', 'vercel', 'custom endpoint', 'jev', 'classification'],
    isAvailable: (ctx) => !ctx.isVSCode && ctx.routingAvailable && !ctx.enterpriseMode,
  },
];
