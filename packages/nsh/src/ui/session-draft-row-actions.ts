import { openSessionDraft } from "@/components/session/sidebar/works/openSessionDraft";
import { clearChatDraft, createChatDraftIdentity, workDraftComposerKey } from "@/lib/chatDraftPersistence";
import { guardGuestPageLeave } from "@/lib/guests/page-dirty";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useSessionDraftsStore, type SessionDraft } from "@/stores/useSessionDraftsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { toast } from "./toast";

export type SessionDraftRowDeps = {
  isOpen: (draftId: string) => boolean;
  closeMainSurfaces: () => void;
  openDraft: (draft: SessionDraft) => Promise<boolean>;
  discardDraft: (draftId: string) => Promise<void>;
  clearComposer: (draft: SessionDraft) => void;
  openNewSessionDraft: (options: { selectedProjectId?: string; directoryOverride: string; targetFolderId?: string }) => void;
  error: (message: string) => void;
};

const draftOpen = (draftId: string): boolean => {
  const state = useSessionUIStore.getState();
  return !state.currentSessionId && state.newSessionDraft.open && state.newSessionDraft.workDraftId === draftId;
};

export const SESSION_DRAFT_ROW_DEPS: SessionDraftRowDeps = {
  isOpen: draftOpen,
  closeMainSurfaces: () => useUIStore.getState().closeMainSurfaces(),
  openDraft: openSessionDraft,
  discardDraft: (draftId) => useSessionDraftsStore.getState().discard(draftId, { final: true }),
  clearComposer: (draft) => {
    const identity = createChatDraftIdentity(getRuntimeKey(), draft.directory, workDraftComposerKey(draft.id));
    if (identity) clearChatDraft(identity, true);
  },
  openNewSessionDraft: (options) => useSessionUIStore.getState().openNewSessionDraft(options),
  error: (message) => toast.error(message),
};

export function sessionDraftRowActions(draft: SessionDraft, onNavigate: () => void, deps: SessionDraftRowDeps = SESSION_DRAFT_ROW_DEPS) {
  const open = (): void => {
    guardGuestPageLeave(() => {
      deps.closeMainSurfaces();
      onNavigate();
      if (deps.isOpen(draft.id)) return;
      void deps.openDraft(draft).then((complete) => {
        if (!complete) deps.error(t("sessions.sidebar.draft.attachmentsMissing"));
      });
    });
  };
  const discard = (): void => {
    const wasOpen = deps.isOpen(draft.id);
    void deps.discardDraft(draft.id).catch(() => deps.error(t("sessions.sidebar.draft.discardFailed")));
    if (!wasOpen) return;
    deps.clearComposer(draft);
    deps.openNewSessionDraft({ selectedProjectId: draft.projectId ?? undefined, directoryOverride: draft.directory, targetFolderId: draft.targetFolderId });
  };
  return { open, discard };
}
