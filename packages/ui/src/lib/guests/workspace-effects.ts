import {
  OPENCHAMBER_SDK_API_VERSION,
  OPENCHAMBER_SDK_CHANNEL,
  type GuestProjectIcon,
  type GuestWorkspaceQuery,
  type GuestWorkspaceSubscription,
  type HostMessage,
} from '@openchamber/sdk';

import type { createGuestFrameSubscriptions } from '@/lib/guests/frame-subscriptions';
import { readGuestProjectIcon } from '@/lib/guests/project-icon';
import { observeGuestWorkspace, readGuestWorkspace } from '@/lib/guests/workspace';

type GuestWorkspaceEffectsContext = {
  requireSessions: () => void;
  guestId: () => string;
  subscriptions: ReturnType<typeof createGuestFrameSubscriptions>;
  ownsFrame: () => boolean;
  mayPostSessions: () => boolean;
  post: (message: HostMessage) => void;
  theme: () => { variant: 'light' | 'dark'; iconColor: string };
};

export const guestWorkspaceEffects = (context: GuestWorkspaceEffectsContext) => ({
  workspaceRead: (query: GuestWorkspaceQuery) => {
    context.requireSessions();
    return readGuestWorkspace(query, context.guestId());
  },
  getProjectIcon: (projectId: string): Promise<GuestProjectIcon> => {
    context.requireSessions();
    const theme = context.theme();
    return readGuestProjectIcon(projectId, { themeVariant: theme.variant, iconColor: theme.iconColor });
  },
  workspaceSubscribe: ({ subscriptionId, query }: GuestWorkspaceSubscription) => {
    context.requireSessions();
    context.subscriptions.subscribeTo(subscriptionId, () => observeGuestWorkspace(query, context.guestId(), (snapshot) => {
      if (context.ownsFrame() && context.mayPostSessions()) context.post({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: 'workspace', payload: { subscriptionId, snapshot } });
    }));
  },
  workspaceUnsubscribe: context.subscriptions.unsubscribeFrom,
});
