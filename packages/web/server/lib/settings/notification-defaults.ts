import { isDeepStrictEqual } from 'node:util';
import { isRecord } from '../shared/object-guards.js';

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
