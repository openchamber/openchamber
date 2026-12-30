import { isRecord } from '@/lib/utils';

const NOTIFICATION_INBOX_KIND_KEYS = [
  'sessionFinished',
  'sessionError',
  'sessionSubtask',
  'permissionQuestion',
  'appErrorWarning',
  'info',
  'success',
] as const;

export type NotificationInboxKind = (typeof NOTIFICATION_INBOX_KIND_KEYS)[number];

export type NotificationInboxFilter = {
  sessionFinished: boolean;
  sessionError: boolean;
  sessionSubtask: boolean;
  permissionQuestion: boolean;
  appErrorWarning: boolean;
  info: boolean;
  success: boolean;
};

export const DEFAULT_NOTIFICATION_INBOX_FILTER = {
  sessionFinished: true,
  sessionError: true,
  sessionSubtask: false,
  permissionQuestion: true,
  appErrorWarning: true,
  info: false,
  success: false,
} satisfies NotificationInboxFilter;

export const parseNotificationInboxFilter = (value: unknown): NotificationInboxFilter | null => {
  if (!isRecord(value) || Array.isArray(value)) return null;
  let found = false;
  const next: NotificationInboxFilter = { ...DEFAULT_NOTIFICATION_INBOX_FILTER };
  for (const key of NOTIFICATION_INBOX_KIND_KEYS) {
    const parsed = value[key];
    if (parsed !== true && parsed !== false) continue;
    next[key] = parsed;
    found = true;
  }
  return found ? next : null;
};

export const isInboxKindEnabled = (
  filter: NotificationInboxFilter,
  kind: NotificationInboxKind,
  inboxEnabled = true,
): boolean => inboxEnabled && filter[kind] === true;
