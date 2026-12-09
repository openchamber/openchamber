import { HostRequestError, OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL, type HostKnowledgeMessage } from '@openchamber/sdk';

import { guestMay, NOT_GRANTED_MESSAGE } from './capabilities';
import type { createGuestFrameSubscriptions } from './frame-subscriptions';
import type { answerGuestMessage } from './host-bridge';
import { listGuestKnowledge, observeGuestKnowledge, openGuestKnowledgePlan, readGuestKnowledgePlan } from './knowledge';
import type { InstalledGuest } from './types';

type KnowledgeEffects = Pick<Parameters<typeof answerGuestMessage>[1],
  'knowledgeList' | 'knowledgeSubscribe' | 'knowledgeUnsubscribe' | 'knowledgeReadPlan' | 'knowledgeOpenPlan'>;

type KnowledgeFrame = Pick<ReturnType<typeof createGuestFrameSubscriptions>, 'subscribeTo' | 'unsubscribeFrom'> & {
  currentGuest: () => InstalledGuest | null;
  ownsFrame: () => boolean;
  isCurrentDocument: () => boolean;
  directoryRef: { readonly current: string | undefined };
  effectiveDirectoryRef: { readonly current: string | undefined };
  postToGuest: (message: HostKnowledgeMessage) => void;
};

export const guestKnowledgeEffects = (frame: KnowledgeFrame): KnowledgeEffects => {
  const requireKnowledge = () => {
    if (!guestMay(frame.currentGuest(), 'knowledge')) throw new HostRequestError('NOT_GRANTED', NOT_GRANTED_MESSAGE);
  };
  const authorize = () => {
    requireKnowledge();
    if (!frame.ownsFrame() || !frame.isCurrentDocument()) throw new HostRequestError('HOST_UNAVAILABLE', 'This extension frame changed.');
  };
  return {
    knowledgeList: async ({ projectId, ...options }) => {
      requireKnowledge();
      const snapshot = await listGuestKnowledge(projectId, options);
      authorize();
      return snapshot;
    },
    knowledgeSubscribe: ({ subscriptionId, projectId }) => {
      requireKnowledge();
      frame.subscribeTo(subscriptionId, () => observeGuestKnowledge(projectId, (snapshot) => {
        if (frame.ownsFrame() && guestMay(frame.currentGuest(), 'knowledge')) {
          frame.postToGuest({
            channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION,
            type: 'knowledge', payload: { subscriptionId, snapshot },
          });
        }
      }));
    },
    knowledgeUnsubscribe: frame.unsubscribeFrom,
    knowledgeReadPlan: async (request) => {
      requireKnowledge();
      const plan = await readGuestKnowledgePlan(request);
      authorize();
      return plan;
    },
    knowledgeOpenPlan: (request) => {
      requireKnowledge();
      return openGuestKnowledgePlan(request, () => {
        const directory = frame.directoryRef.current || frame.effectiveDirectoryRef.current || null;
        return { frame: directory, visible: frame.effectiveDirectoryRef.current || directory };
      }, authorize);
    },
  };
};
