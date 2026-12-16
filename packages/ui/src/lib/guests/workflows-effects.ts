import { HostRequestError, OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL, type GuestWorkflowRunsSnapshot, type HostMessage } from '@openchamber/sdk';

import { guestMay, NOT_GRANTED_MESSAGE } from './capabilities';
import type { answerGuestMessage } from './host-bridge';
import { guestKnowledgeEffects } from './knowledge-effects';
import { listGuestWorkflowRuns, observeGuestWorkflowRuns, openGuestWorkflowRun } from './workflows';
import { authorizeFrameWorkflowOpen, readFrameWorkflowRuns, type WorkflowFrameIdentity } from './workflow-read-api';

type ReadEffects = Pick<Parameters<typeof answerGuestMessage>[1],
  'workflowRunsList' | 'workflowRunsSubscribe' | 'workflowRunsUnsubscribe' | 'workflowRunOpen'>;
type ReadFrame = Omit<Parameters<typeof guestKnowledgeEffects>[0], 'postToGuest'> & {
  postToGuest: (message: HostMessage) => void;
  visibleDirectoryRef: { readonly current: string | undefined };
  workflowIdentity: WorkflowFrameIdentity | null;
};

export const guestReadEffects = (frame: ReadFrame): ReadEffects & ReturnType<typeof guestKnowledgeEffects> => {
  const authorize = () => {
    if (!guestMay(frame.currentGuest(), 'workflows')) throw new HostRequestError('NOT_GRANTED', NOT_GRANTED_MESSAGE);
    if (!frame.ownsFrame() || !frame.isCurrentDocument()) throw new HostRequestError('HOST_UNAVAILABLE', 'This extension frame changed.');
  };
  const identity = () => {
    authorize();
    if (!frame.workflowIdentity) throw new HostRequestError('HOST_UNAVAILABLE', 'This extension installation changed.');
    return frame.workflowIdentity;
  };
  const read = (sessionId: string, offset?: number) => readFrameWorkflowRuns(identity(), sessionId, offset);
  return {
    ...guestKnowledgeEffects(frame),
    workflowRunsList: async ({ sessionId, runsOffset }) => {
      authorize();
      const snapshot = await listGuestWorkflowRuns(sessionId, runsOffset, read);
      authorize();
      return snapshot;
    },
    workflowRunsSubscribe: ({ subscriptionId, sessionId }) => {
      identity();
      frame.subscribeTo(subscriptionId, () => {
        let stopped = false;
        let running = false;
        let dirty = false;
        let previous: GuestWorkflowRunsSnapshot = {
          kind: 'workflow-runs', sessionId, state: 'loading', runs: [], runsTotal: 0, complete: false,
        };
        const canPost = () => !stopped && frame.ownsFrame() && frame.isCurrentDocument() && guestMay(frame.currentGuest(), 'workflows');
        const post = (snapshot: GuestWorkflowRunsSnapshot, terminal?: true) => {
          if (!canPost()) return;
          frame.postToGuest({
            channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION,
            type: 'workflow-runs', payload: terminal ? { subscriptionId, snapshot, terminal } : { subscriptionId, snapshot },
          });
        };
        const end = () => {
          post({ ...previous, state: 'unavailable', runs: [], runsTotal: 0, complete: false }, true);
          frame.unsubscribeFrom(subscriptionId);
        };
        const refresh = async () => {
          if (running) return;
          running = true;
          try {
            while (dirty && canPost()) {
              dirty = false;
              let snapshot: GuestWorkflowRunsSnapshot;
              try {
                snapshot = await listGuestWorkflowRuns(sessionId, 0, read);
              } catch (error) {
                if (error instanceof HostRequestError && ['NOT_GRANTED', 'NOT_FOUND', 'UNSUPPORTED'].includes(error.code)) {
                  end();
                  return;
                }
                snapshot = { ...previous, state: 'error', complete: false };
              }
              if (JSON.stringify(previous) !== JSON.stringify(snapshot)) {
                previous = snapshot;
                post(snapshot);
              }
            }
          } finally {
            running = false;
          }
        };
        const stop = observeGuestWorkflowRuns(sessionId, (_signal, terminal) => {
          if (terminal) {
            end();
            return;
          }
          dirty = true;
          void refresh();
        }, false);
        post(previous);
        return () => { stopped = true; stop(); };
      });
    },
    workflowRunsUnsubscribe: frame.unsubscribeFrom,
    workflowRunOpen: (request) => {
      authorize();
      return openGuestWorkflowRun(request, () => {
        const directory = frame.directoryRef.current || frame.effectiveDirectoryRef.current || null;
        return { frame: directory, visible: frame.visibleDirectoryRef.current || null };
      }, authorize, ({ frame: frameDirectory, visible: visibleDirectory }) => authorizeFrameWorkflowOpen(identity(), {
        operation: 'open', ...request, frameDirectory, visibleDirectory,
      }));
    },
  };
};
