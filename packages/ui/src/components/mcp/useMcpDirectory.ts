import React from 'react';
import { toast } from 'sonner';
import type { ChatColumnSession } from '@/components/chat/chatColumnSession';
import { useI18n } from '@/lib/i18n';
import { useSessionUIStore } from '@/sync/session-ui-store';

/** MCP connections belong to the directory that will run the first turn. */
export const useMcpDirectory = ({ sessionId, directory }: ChatColumnSession): string | null => {
  const { t } = useI18n();
  const draftId = useSessionUIStore((state) => (
    !sessionId && state.newSessionDraft.open && state.newSessionDraft.target === 'chat'
      ? state.newSessionDraft.draftId
      : null
  ));
  const preparedDirectory = useSessionUIStore((state) => state.newSessionDraft.preparedChatDirectory);
  const prepareDirectory = useSessionUIStore((state) => state.prepareChatDraftDirectory);

  // First send clears preparedChatDirectory as it adopts the folder. Prepare
  // on mount or a new draft, so that handoff cannot create another one.
  React.useEffect(() => {
    if (draftId === null) return;
    let cancelled = false;
    void prepareDirectory().catch((error) => {
      // One id keeps repeated failures to one toast.
      if (!cancelled) toast.error(error instanceof Error ? error.message : t('errorBoundary.state.unknownError'), { id: 'mcp-draft-directory' });
    });
    return () => { cancelled = true; };
  }, [draftId, prepareDirectory, t]);

  // Until preparation completes, no status read or mutation may fall back to
  // the previous chat or the shared Chats root. Sending reuses this directory.
  if (draftId !== null) return preparedDirectory ?? null;
  return directory;
};
