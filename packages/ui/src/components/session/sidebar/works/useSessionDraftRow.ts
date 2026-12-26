import React from 'react';
import { toast } from '@/components/ui';
import { clearChatDraft, createChatDraftIdentity, workDraftComposerKey } from '@/lib/chatDraftPersistence';
import { useI18n } from '@/lib/i18n';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useSessionDraftsStore, type SessionDraft } from '@/stores/useSessionDraftsStore';
import { isChatCoveredByPage, useUIStore } from '@/stores/useUIStore';
import { guardGuestPageLeave } from '@/lib/guests/page-dirty';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { openSessionDraft } from './openSessionDraft';

export function useSessionDraftRow(listed: SessionDraft, onNavigate: () => void) {
  const { t } = useI18n();
  const draft = useSessionDraftsStore((state) => state.drafts.find((entry) => entry.id === listed.id)) ?? listed;
  const isOpen = useSessionUIStore((state) => (
    !state.currentSessionId && state.newSessionDraft.open && state.newSessionDraft.workDraftId === draft.id
  ));
  const selected = useUIStore((state) => isOpen && !isChatCoveredByPage(state));
  const firstLine = React.useMemo(() => draft.text.split(/\r?\n/).find((line) => line.trim())?.trim() ?? '', [draft.text]);
  const attachmentCount = draft.attachments.length;
  const label = firstLine || (attachmentCount === 1
    ? t('sessions.sidebar.draft.attachmentsSingle', { count: attachmentCount })
    : t('sessions.sidebar.draft.attachmentsPlural', { count: attachmentCount }));
  const open = (): void => {
    guardGuestPageLeave(() => {
      useUIStore.getState().closeMainSurfaces();
      onNavigate();
      if (isOpen) return;
      void openSessionDraft(draft).then((complete) => {
        if (!complete) toast.error(t('sessions.sidebar.draft.attachmentsMissing'));
      });
    });
  };
  const discard = (): void => {
    void useSessionDraftsStore.getState().discard(draft.id, { final: true }).catch(() => toast.error(t('sessions.sidebar.draft.discardFailed')));
    if (!isOpen) return;
    const identity = createChatDraftIdentity(getRuntimeKey(), draft.directory, workDraftComposerKey(draft.id));
    if (identity) clearChatDraft(identity, true);
    useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: draft.projectId ?? undefined, directoryOverride: draft.directory, targetFolderId: draft.targetFolderId });
  };
  return { selected, firstLine, attachmentCount, label, open, discard };
}
