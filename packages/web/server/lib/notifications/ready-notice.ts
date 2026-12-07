import { isString } from './inputs.js';
import { OPEN_PUSH_TAGS_LIMIT } from './push-tags.js';
import { defaultNotificationTemplates, renderNotificationText } from './template-locales.js';
import type { NotificationTemplateInfo } from './template-runtime.js';

type ReadyEvent = 'completion' | 'workDone' | 'waitingOnYou';

const formatMode = (raw: NotificationTemplateInfo['mode']) => {
  const value = isString(raw) ? raw.trim() : '';
  const normalized = value.length > 0 ? value : 'agent';
  return normalized
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((token) => token.charAt(0).toUpperCase() + token.slice(1))
    .join(' ');
};

const formatModelId = (raw: NotificationTemplateInfo['modelID']) => {
  const value = isString(raw) ? raw.trim() : '';
  if (!value) return 'Assistant';
  const tokens = value.split(/[-_]+/).filter(Boolean);
  const result = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const current = tokens[i] ?? '';
    const next = tokens[i + 1];
    if (/^\d+$/.test(current) && next && /^\d+$/.test(next)) {
      result.push(`${current}.${next}`);
      i += 1;
      continue;
    }
    result.push(current);
  }
  return result.map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
};

export const readyNoticeDefaults = (locale: string | undefined, event: ReadyEvent, info: NotificationTemplateInfo) => {
  const defaults = defaultNotificationTemplates(locale);
  const scenarioTitle = event === 'completion' ? undefined : defaults[event].title;
  return {
    defaults,
    scenarioTitle,
    title: scenarioTitle ?? renderNotificationText(defaults.completion.title, { agent_name: formatMode(info.mode) }),
    body: event === 'completion'
      ? renderNotificationText(defaults.completion.message, { model_name: formatModelId(info.modelID) })
      : '',
  };
};

const WORK_DONE_DELAY_MS = 10 * 60_000;

export const createWorkDoneQueue = () => {
  const pending = new Map<string, ReturnType<typeof setTimeout>>();
  const cancel = (sessionId: string) => {
    clearTimeout(pending.get(sessionId));
    pending.delete(sessionId);
  };
  return {
    cancel,
    clear() {
      for (const sessionId of pending.keys()) cancel(sessionId);
    },
    schedule(sessionId: string, turnEndedAt: number, send: () => void) {
      cancel(sessionId);
      const timer = setTimeout(() => {
        pending.delete(sessionId);
        send();
      }, Math.max(0, turnEndedAt + WORK_DONE_DELAY_MS - Date.now()));
      timer.unref?.();
      pending.set(sessionId, timer);
      if (pending.size > OPEN_PUSH_TAGS_LIMIT) {
        const oldest = pending.keys().next();
        if (!oldest.done) cancel(oldest.value);
      }
    },
  };
};
