import type { SettingsSearchItem } from './search';

export const GENERAL_ENVIRONMENT_SEARCH_ITEMS: readonly SettingsSearchItem[] = [
  {
    id: 'general.outbound-proxy',
    page: 'general',
    titleKey: 'settings.outboundProxy.title',
    descriptionKey: 'settings.outboundProxy.help',
    keywords: ['proxy', 'http', 'https', 'network'],
    isAvailable: (ctx) => !ctx.isVSCode && !ctx.enterpriseMode && ctx.outboundProxySupported === true,
  },
  {
    id: 'general.environment-variables',
    page: 'general',
    titleKey: 'settings.environment.user.title',
    descriptionKey: 'settings.environment.user.info',
    keywords: ['environment', 'env', 'variables', 'api key', 'token', 'secret', 'saved secrets', 'opencode', 'terminal', 'git'],
    isAvailable: (ctx) => !ctx.isVSCode,
  },
];
