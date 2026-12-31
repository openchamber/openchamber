import { binding } from './native.js';
import { createSessionAssistRuntime, sessionAssistPatch } from './lib/session-assist/runtime.js';
import type { createSessionTurns as Create } from '../contracts/session-turns.js';
import type { TranslatedEvent } from '../contracts/lib/event-stream/translate-v2.js';

type Options = Parameters<typeof Create>[0];
type Runtime = ReturnType<typeof createSessionAssistRuntime>;
type Publication = {
  idle?: Extract<TranslatedEvent, { type: 'session.idle' }>;
  deferred?: boolean;
  verdict?: ReturnType<Runtime['processPayload']>;
};
const open = binding<(events: readonly TranslatedEvent[], defer: (owner: string, idle: NonNullable<Publication['idle']>) => boolean,
  notifications: Options['notifications']) => Publication>('core.publication');
const processEvent = binding<(state: Publication, payload: TranslatedEvent, directory: string, runtime: Runtime) => void>('core.publicationEvent');
type Change = Parameters<NonNullable<Parameters<typeof createSessionAssistRuntime>[0]['onPendingChange']>>[0];
const pending = binding<(change: Change) => Parameters<Options['broadcast']>[0]>('core.pendingChange');

export const createSessionTurns: typeof Create = ({
  isLead, evaluateTurn, updateSessionMetadataWith, broadcast, notifications, queue, ...options
}) => {
  const sessionAssistRuntime = createSessionAssistRuntime({
    ...options, isLead,
    getSmallModelService: () => import('./lib/small-model/index.js'),
    persistSessionAssist: (id, directory, value, reason) =>
      updateSessionMetadataWith(id, sessionAssistPatch(value, reason), { directory }),
    async evaluateTurn(input) {
      if (input.assist.recap && await isLead(input.sessionId)) input.assist.recap = false;
      return evaluateTurn(input);
    },
    onPendingChange: change => broadcast(pending(change)),
  });
  return {
    sessionAssistRuntime,
    lead: {
      notifyReply: notifications.rememberPublication,
      recoveredReply(owner, directory) {
        void notifications.recoveredPublication(owner, directory, sessionAssistRuntime.processPayload);
      },
      async queuedMessages(owner) {
        const messages = queue();
        await messages.load();
        return messages.sessionSnapshot(owner).items;
      },
    },
    begin(events, directory, replies) {
      const state = open(events, (owner, idle) => replies.deferIdle(owner, () => {
        void notifications.recoveredPublication(owner, directory, sessionAssistRuntime.processPayload, idle);
      }), notifications);
      return {
        process: payload => processEvent(state, payload, directory, sessionAssistRuntime),
        finish() {
          if (state.idle && !state.deferred) void notifications.maybeSendPushForTrigger(state.idle, { verdict: state.verdict });
        },
      };
    },
  };
};
