import { isDeepStrictEqual } from 'node:util';
import { isBoolean, isRecord } from '../shared/object-guards.js';
import type { SettingsDocument } from './settings-helpers.js';

export const DEFAULT_NOTIFICATION_SWITCHES = {
  notifyOnSubtasks: true,
  notifyOnCompletion: true,
  notifyOnPullRequests: true,
  notifyOnError: true,
  notifyOnSubagentErrors: false,
  notifyOnQuestion: true,
  notifyOnWorkDone: false,
  notifyOnWaitingOnYou: false,
};

export const NOTIFICATION_INBOX_FILTER_KEYS = [
  'sessionFinished',
  'sessionError',
  'sessionSubtask',
  'permissionQuestion',
  'appErrorWarning',
  'info',
  'success',
] as const;

export type NotificationInboxFilter = {
  sessionFinished: boolean;
  sessionError: boolean;
  sessionSubtask: boolean;
  permissionQuestion: boolean;
  appErrorWarning: boolean;
  info: boolean;
  success: boolean;
};

export const DEFAULT_NOTIFICATION_INBOX_FILTER: NotificationInboxFilter = {
  sessionFinished: true,
  sessionError: true,
  sessionSubtask: false,
  permissionQuestion: true,
  appErrorWarning: true,
  info: false,
  success: false,
};

export const isNotificationInboxFilterRecord = (value: unknown): value is Partial<NotificationInboxFilter> => (
  isRecord(value)
  && NOTIFICATION_INBOX_FILTER_KEYS.every((key) => value[key] === undefined || isBoolean(value[key]))
);

export const normalizeNotificationInboxFilter = (
  value: Partial<NotificationInboxFilter> | null | undefined,
): NotificationInboxFilter | null => {
  if (!value) return null;
  let found = false;
  const next: NotificationInboxFilter = { ...DEFAULT_NOTIFICATION_INBOX_FILTER };
  for (const key of NOTIFICATION_INBOX_FILTER_KEYS) {
    const parsed = value[key];
    if (!isBoolean(parsed)) continue;
    next[key] = parsed;
    found = true;
  }
  return found ? next : null;
};

export type NotificationInboxSanitizedSettings = {
  nativeNotificationsEnabled?: boolean;
  notificationSoundEnabled?: boolean;
  notificationInboxEnabled?: boolean;
  notificationInboxFilter?: NotificationInboxFilter;
};

export const sanitizeNotificationInboxSettings = (candidate: SettingsDocument): NotificationInboxSanitizedSettings => {
  const result: NotificationInboxSanitizedSettings = {};
  if (isBoolean(candidate.nativeNotificationsEnabled)) result.nativeNotificationsEnabled = candidate.nativeNotificationsEnabled;
  if (isBoolean(candidate.notificationSoundEnabled)) result.notificationSoundEnabled = candidate.notificationSoundEnabled;
  if (isBoolean(candidate.notificationInboxEnabled)) result.notificationInboxEnabled = candidate.notificationInboxEnabled;
  const inboxFilter = isNotificationInboxFilterRecord(candidate.notificationInboxFilter)
    ? normalizeNotificationInboxFilter(candidate.notificationInboxFilter)
    : null;
  if (inboxFilter) result.notificationInboxFilter = inboxFilter;
  return result;
};

export const migrateNotificationInboxDefaults = (settings: SettingsDocument, next: SettingsDocument): boolean => {
  let changed = false;
  for (const [key, enabled] of Object.entries(DEFAULT_NOTIFICATION_SWITCHES)) {
    if (isBoolean(settings[key])) continue;
    next[key] = enabled;
    changed = true;
  }
  for (const key of ['notificationSoundEnabled', 'notificationInboxEnabled'] as const) {
    if (isBoolean(settings[key])) continue;
    next[key] = true;
    changed = true;
  }
  const inboxFilter = (isNotificationInboxFilterRecord(settings.notificationInboxFilter)
    ? normalizeNotificationInboxFilter(settings.notificationInboxFilter)
    : null) ?? { ...DEFAULT_NOTIFICATION_INBOX_FILTER };
  if (!isDeepStrictEqual(inboxFilter, settings.notificationInboxFilter)) {
    next.notificationInboxFilter = inboxFilter;
    changed = true;
  }
  return changed;
};

export const EMPTY_NOTIFICATION_TEMPLATES = {
  completion: { title: '', message: '' },
  error: { title: '', message: '' },
  question: { title: '', message: '' },
  subtask: { title: '', message: '' },
  workDone: { title: '', message: '' },
  waitingOnYou: { title: '', message: '' },
} as const;

const isNotificationEvent = (event: string): event is keyof typeof EMPTY_NOTIFICATION_TEMPLATES =>
  Object.hasOwn(EMPTY_NOTIFICATION_TEMPLATES, event);

export const hasOnlyDefaultNotificationTemplates = <Value>(value: Value): boolean =>
  isRecord(value) && Object.entries(value).every(([event, template]) =>
    isNotificationEvent(event) && isDeepStrictEqual(template, EMPTY_NOTIFICATION_TEMPLATES[event]),
  );
