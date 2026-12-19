import type { GuestActionItem } from '@openchamber/sdk';

import { useChatSessionSelection } from '@/components/chat/chatColumnSession';

export const usePluginPaneActionBinding = (
  actionItem: GuestActionItem | undefined,
  pinnedDirectory: string | undefined,
  pinnedSessionId: string | undefined,
) => {
  const { sessionId: selectedSessionId } = useChatSessionSelection();
  const currentSessionId = actionItem && 'sessionId' in actionItem
    ? actionItem.sessionId
    : pinnedSessionId !== undefined ? pinnedSessionId : selectedSessionId;
  const bindingKey = pinnedDirectory !== undefined || pinnedSessionId !== undefined
    ? JSON.stringify([pinnedDirectory ?? null, pinnedSessionId ?? null])
    : null;
  return { currentSessionId, bindingKey };
};
