import { isAndroidApp } from '@/lib/platform';
import type { SettingsSearchItem } from './search';

export const NOTIFICATION_SEARCH_ITEMS: readonly SettingsSearchItem[] = [
  {
    id: 'notifications.delivery',
    page: 'notifications',
    titleKey: 'settings.notifications.page.delivery.title',
    descriptionKey: 'settings.notifications.page.delivery.info',
    keywords: ['desktop notifications', 'system notifications'],
  },
  {
    id: 'notifications.inbox',
    page: 'notifications',
    titleKey: 'settings.notifications.page.inbox.title',
    descriptionKey: 'settings.notifications.page.inbox.info',
    keywords: ['history', 'inbox', 'toast', 'badge', 'unread', 'subtask'],
  },
  {
    id: 'notifications.inbox.enable',
    page: 'notifications',
    titleKey: 'settings.notifications.page.inbox.enableLabel',
    keywords: ['inbox', 'history', 'enable', 'disable', 'off'],
  },
  {
    id: 'notifications.sound',
    page: 'notifications',
    titleKey: 'settings.notifications.page.inbox.soundLabel',
    descriptionKey: 'settings.notifications.page.inbox.soundInfo',
    keywords: ['sound', 'chime', 'audio', 'beep', 'tone', 'bell', 'center', 'background'],
  },
  {
    id: 'notifications.desktop-active',
    page: 'notifications',
    titleKey: 'settings.notifications.desktopActive.label',
    descriptionKey: 'settings.notifications.desktopActive.info',
    keywords: ['mobile push', 'phone', 'desktop idle'],
    isAvailable: (ctx) => !ctx.isVSCode,
  },
  {
    id: 'notifications.androidSettings',
    page: 'notifications',
    titleKey: 'settings.notifications.androidSettings.label',
    keywords: ['vibrate', 'vibration', 'sound', 'phone', 'push'],
    isAvailable: () => isAndroidApp(),
  },
  {
    id: 'notifications.events',
    page: 'notifications',
    titleKey: 'settings.notifications.page.events.title',
    keywords: ['completion', 'subtasks', 'errors', 'questions'],
  },
  {
    id: 'notifications.subagentErrors',
    page: 'notifications',
    titleKey: 'settings.notifications.page.events.subagentErrorsLabel',
    keywords: ['subagent', 'subagents', 'error', 'errors'],
  },
  {
    id: 'notifications.pullRequests',
    page: 'notifications',
    titleKey: 'settings.notifications.pullRequests.label',
    descriptionKey: 'settings.notifications.pullRequests.info',
    keywords: ['pull requests', 'merge queue', 'auto-merge', 'checks', 'github'],
    isAvailable: (ctx) => !ctx.isVSCode,
  },
  {
    id: 'notifications.workDone',
    page: 'notifications',
    titleKey: 'settings.notifications.workDone.label',
    descriptionKey: 'settings.notifications.workDone.info',
    keywords: ['completion', 'finished'],
    isAvailable: (ctx) => !ctx.isVSCode,
  },
  {
    id: 'notifications.waitingOnYou',
    page: 'notifications',
    titleKey: 'settings.notifications.waitingOnYou.label',
    keywords: ['question', 'input', 'decision'],
    isAvailable: (ctx) => !ctx.isVSCode,
  },
  {
    id: 'notifications.extensions',
    page: 'notifications',
    titleKey: 'settings.notifications.extensions.title',
    descriptionKey: 'settings.notifications.extensions.info',
    keywords: ['extensions', 'plugins', 'alerts', 'muted'],
    isAvailable: (ctx) => !ctx.isVSCode,
  },
  {
    id: 'notifications.push',
    page: 'notifications',
    titleKey: 'settings.notifications.page.push.title',
    keywords: ['background', 'push'],
    isAvailable: (ctx) => ctx.isWeb && !ctx.isDesktop && !ctx.isVSCode,
  },
];

export const findSettingsSearchAnchor = (container: HTMLElement | null, id: string) => {
  if (!container) return null;
  const escapedId = globalThis.CSS?.escape ? globalThis.CSS.escape(id) : id.replace(/[^a-zA-Z0-9_-]/g, '\\$&');
  const anchor = container.querySelector<HTMLElement>(`[data-settings-item="${escapedId}"]`);
  if (anchor || (id !== 'notifications.workDone' && id !== 'notifications.waitingOnYou' && id !== 'notifications.extensions' && id !== 'notifications.subagentErrors')) return anchor;
  return container.querySelector<HTMLElement>('[data-settings-item="notifications.delivery"]');
};
