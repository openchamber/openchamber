import type { SettingsSearchItem } from './search';

export const SNIPPETS_SEARCH_ITEMS: readonly SettingsSearchItem[] = [
  {
    id: 'snippets.create',
    page: 'snippets',
    titleKey: 'settings.snippets.sidebar.actions.create',
    keywords: ['add', 'new snippet'],
  },
  {
    id: 'snippets.content',
    page: 'snippets',
    titleKey: 'settings.snippets.page.field.content',
    keywords: ['markdown', 'prompt', 'template'],
  },
];

export const QUICK_MESSAGES_SEARCH_ITEMS: readonly SettingsSearchItem[] = [
  {
    id: 'quick-messages.list',
    page: 'quick-messages',
    titleKey: 'settings.page.quickMessages.title',
    descriptionKey: 'settings.quickMessages.description',
    keywords: ['quick message', 'template', 'templates', 'one click', 'send', 'saved message', 'composer'],
  },
];
