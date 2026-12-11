import { HostRequestError, OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL, type HostMessage } from '@openchamber/sdk';

import { guestMay, NOT_GRANTED_MESSAGE } from './capabilities';
import type { answerGuestMessage } from './host-bridge';
import { guestKnowledgeEffects } from './knowledge-effects';
import { listGuestWorkflowRuns, observeGuestWorkflowRuns, openGuestWorkflowRun } from './workflows';

type ReadEffects = Pick<Parameters<typeof answerGuestMessage>[1],
  'workflowRunsList' | 'workflowRunsSubscribe' | 'workflowRunsUnsubscribe' | 'workflowRunOpen'>;
type ReadFrame = Omit<Parameters<typeof guestKnowledgeEffects>[0], 'postToGuest'> & { postToGuest: (message: HostMessage) => void };

export const guestReadEffects = (frame: ReadFrame): ReadEffects & ReturnType<typeof guestKnowledgeEffects> => {
  const authorize = () => {
    if (!guestMay(frame.currentGuest(), 'workflows')) throw new HostRequestError('NOT_GRANTED', NOT_GRANTED_MESSAGE);
    if (!frame.ownsFrame() || !frame.isCurrentDocument()) throw new HostRequestError('HOST_UNAVAILABLE', 'This extension frame changed.');
  };
  return {
    ...guestKnowledgeEffects(frame),
    workflowRunsList: async ({ sessionId, runsOffset }) => {
      authorize();
      const snapshot = await listGuestWorkflowRuns(sessionId, runsOffset);
      authorize();
      return snapshot;
    },
    workflowRunsSubscribe: ({ subscriptionId, sessionId }) => {
      authorize();
      frame.subscribeTo(subscriptionId, () => observeGuestWorkflowRuns(sessionId, (snapshot, terminal) => {
        if (frame.ownsFrame() && frame.isCurrentDocument() && guestMay(frame.currentGuest(), 'workflows')) {
          frame.postToGuest({
            channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION,
            type: 'workflow-runs', payload: terminal ? { subscriptionId, snapshot, terminal } : { subscriptionId, snapshot },
          });
        }
        if (terminal) frame.unsubscribeFrom(subscriptionId);
      }));
    },
    workflowRunsUnsubscribe: frame.unsubscribeFrom,
    workflowRunOpen: (request) => {
      authorize();
      return openGuestWorkflowRun(request, () => {
        const directory = frame.directoryRef.current || frame.effectiveDirectoryRef.current || null;
        return { frame: directory, visible: frame.effectiveDirectoryRef.current || directory };
      }, authorize);
    },
  };
};
