import { binding } from '../../native.js';
import { defaultNotificationTemplates, renderNotificationText } from './template-locales.js';
import type * as Ready from '../../../contracts/lib/notifications/ready-notice.js';

const format = binding<(value: unknown, model: boolean, split: RegExp) => string>('account.readyName');
export const readyNoticeDefaults: typeof Ready.readyNoticeDefaults = (locale, event, info) => {
  const defaults = defaultNotificationTemplates(locale);
  const scenarioTitle = event === 'completion' ? undefined : defaults[event].title;
  return {
    defaults, scenarioTitle,
    title: scenarioTitle ?? renderNotificationText(defaults.completion.title, { agent_name: format(info.mode, false, /[-_\s]+/) }),
    body: event === 'completion' ? renderNotificationText(defaults.completion.message, { model_name: format(info.modelID, true, /[-_]+/) }) : '',
  };
};
export const createWorkDoneQueue: typeof Ready.createWorkDoneQueue = () => {
  const timers = new Map<string, NodeJS.Timeout>();
  const cancel = (session: string) => {
    clearTimeout(timers.get(session));
    timers.delete(session);
  };
  return {
    cancel,
    clear() { for (const id of timers.keys()) cancel(id); },
    schedule(session, end, send) {
      cancel(session);
      const handle = setTimeout(() => {
        timers.delete(session);
        send();
      }, Math.max(0, end + 600000 - Date.now()));
      handle.unref?.();
      timers.set(session, handle);
      if (timers.size > 500) {
        const oldest = timers.keys().next();
        if (!oldest.done) cancel(oldest.value);
      }
    },
  };
};
