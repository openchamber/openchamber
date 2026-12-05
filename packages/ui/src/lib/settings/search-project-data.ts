import type { SettingsSearchItem } from './search';

export const PROJECT_DATA_SEARCH_ITEMS: readonly SettingsSearchItem[] = [
  {
    id: 'projects.repository',
    page: 'projects',
    titleKey: 'settings.projects.repository.title',
    descriptionKey: 'settings.projects.repository.info',
    keywords: ['repository', 'remote', 'origin', 'upstream', 'fork', 'git', 'checkout', 'clone', 'memory', 'notes', 'plans'],
    isAvailable: (ctx) => !ctx.isVSCode,
  },
  {
    id: 'projects.notes-todos.repository',
    page: 'projects',
    titleKey: 'settings.projects.notesTodos.inRepository',
    descriptionKey: 'settings.projects.notesTodos.inRepositoryDescription',
    keywords: ['notes', 'todos', 'repository', 'git', 'sync', '.openchamber', 'notes-todos.json'],
    isAvailable: (ctx) => !ctx.isVSCode,
  },
];
