import type { SettingsSearchItem } from './search';

export const HOOKS_SEARCH_ITEMS: readonly SettingsSearchItem[] = [
  {
    id: 'hooks.scope',
    page: 'hooks',
    titleKey: 'settings.hooks.scope.title',
    descriptionKey: 'settings.hooks.page.description',
    keywords: ['hooks', 'scope', 'user', 'project', 'where'],
  },
  {
    id: 'hooks.create',
    page: 'hooks',
    titleKey: 'settings.hooks.actions.add',
    keywords: ['hook', 'add', 'command', 'script', 'automation', 'event'],
  },
  {
    id: 'hooks.list',
    page: 'hooks',
    titleKey: 'settings.hooks.list.title',
    descriptionKey: 'settings.hooks.notice.experimental',
    keywords: ['hooks', 'approve', 'enabled', 'disabled', 'experimental', 'matcher'],
  },
];
