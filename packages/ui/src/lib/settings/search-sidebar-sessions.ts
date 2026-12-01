import type { SettingsSearchItem } from './search';
import { useUIStore } from '@/stores/useUIStore';

export const SIDEBAR_SESSION_SEARCH_ITEMS: readonly SettingsSearchItem[] = [
  {
    id: 'sessions.show-chats',
    page: 'sessions',
    titleKey: 'settings.openchamber.defaults.field.showChats',
    keywords: ['chats', 'sidebar', 'hide', 'show', 'section'],
    isAvailable: (ctx) => !ctx.isVSCode,
  },
  {
    id: 'sessions.show-subagents',
    page: 'sessions',
    titleKey: 'settings.openchamber.defaults.field.showSubagents',
    descriptionKey: 'settings.openchamber.defaults.field.showSubagentsInfo',
    keywords: ['subagent', 'sub-agent', 'sidebar', 'hide', 'show', 'children', 'tree'],
  },
  {
    id: 'sessions.work-auto-done',
    page: 'sessions',
    titleKey: 'settings.openchamber.sessionWork.field.autoDone',
    descriptionKey: 'settings.openchamber.sessionWork.field.autoDoneInfo',
    keywords: ['in work', 'auto', 'done', 'settle', 'inactive', 'days', 'clear'],
  },
  {
    id: 'sessions.work-done-hint',
    page: 'sessions',
    titleKey: 'settings.openchamber.sessionWork.field.doneHint',
    descriptionKey: 'settings.openchamber.sessionWork.field.doneHintInfo',
    keywords: ['in work', 'done', 'looks done', 'hint', 'grey', 'check', 'small model', 'jev'],
    isAvailable: () => useUIStore.getState().sessionWorkEnabled,
  },
];
