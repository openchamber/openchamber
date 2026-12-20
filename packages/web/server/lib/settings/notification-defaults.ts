import { isDeepStrictEqual } from 'node:util';
import { isBoolean, isRecord } from '../shared/object-guards.js';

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
