import { binding } from '../../native.js';
import { keepNewest } from './push-tags.js';
import { createTurnReplies } from './session-target.js';
import type { createAssistantReplies as Factory } from '../../../contracts/lib/notifications/assistant-replies.js';
import type { TriggerInfo } from '../../../contracts/lib/notifications/runtime.js';

type Steps = Map<string, { agent: string; modelID: string }>;
const save = binding<(info: TriggerInfo | undefined, replies: ReturnType<typeof createTurnReplies>, steps: Steps) => void>('account.rememberStep');
const merge = binding<(info: TriggerInfo | undefined, steps: Steps, copy: (info: TriggerInfo) => TriggerInfo) =>
  TriggerInfo | undefined>('account.mergeStep');
export const createAssistantReplies: typeof Factory = send => {
  const steps: Steps = new Map();
  const replies = createTurnReplies(500);
  const published = new Map<string, { id: string; text: string }>();
  const peek = (session: string) => published.get(session)?.id ?? replies.peek(session);
  return {
    rememberAssistantStep(info) { save(info, replies, steps); keepNewest(steps, 500); },
    withRememberedStep: info => merge(info, steps, value => ({ ...value })),
    peek,
    recoveredPublication(sessionID, directory, assist, idle) {
      const id = peek(sessionID);
      if (!id && !idle) return;
      const verdict = assist({ type: 'session.status', properties: { sessionID, status: { type: 'idle' } } }, directory, id);
      return send(idle ?? { type: 'session.idle', properties: { sessionID, directory } }, { verdict });
    },
    rememberPublication(session, id, text) { published.set(session, { id, text }); keepNewest(published, 500); },
    forgetPublication(session) { published.delete(session); },
    take(session) {
      const id = replies.take(session);
      const value = published.get(session);
      published.delete(session);
      return { id: value?.id ?? id, text: value?.text };
    },
    forget(session) { replies.forget(session); published.delete(session); },
    forgetAll() { replies.forgetAll(); published.clear(); },
  };
};
