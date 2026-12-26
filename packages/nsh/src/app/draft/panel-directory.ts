import type { NewSessionDraftState } from "@/sync/session-ui-store";

export const draftPanelDirectory = (
  draft: Pick<NewSessionDraftState, "directoryOverride" | "target">,
  chatFolder: string | null,
  projectFolder: string | null,
): string | null => draft.directoryOverride || (draft.target === "chat" ? chatFolder : projectFolder) || null;
