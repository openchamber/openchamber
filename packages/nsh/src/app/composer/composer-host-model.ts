import { createComposerSubmitErrorMessage } from "@/components/chat/composer/input/createComposerSubmitErrorMessage";

import { createLiveDrafts } from "../../chat/live-drafts";
import { t } from "../../lib/i18n";
import { translateUi } from "../../lib/i18n/ui-translate";
import { getRuntimeKey } from "../../state/runtime-switch";
import type { ComposerMessage } from "../../ui/composer/Composer";

export const noop = () => undefined;

/** The server's reason, as React's composer shows it, or React's own fallback. */
export const failure = (error: unknown): string => {
  const text = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return text || t("chat.chatInput.toast.messageSendFailed");
};
/**
 * The chat column's composer on live data, drawn by the ported composer form
 * (`renderComposerForm`, React's `renderComposerForm`): on the desktop new-session draft React's
 * draft presentation (the heading with its project picker, the project / branch / Session-Lead
 * targets on the composer's edges, the starter chips under it), then the composer surface with the
 * live editor (`Composer` in its bare mode: text, attachments, drops, pastes, completions) and
 * React's footer (attachments menu, permission and goal buttons, model picker list, effort and
 * agent, Send). The permission control is React's (`permission-control.ts`): it cycles the draft's
 * mode and shows an open session's mode without changing it. Sends with React's own send (`prompt-send.ts`), with the
 * agent, model and effort picked in the footer, creating a session for a new draft. Keeps each
 * session's unsent draft and restores it, as React does, when the server refuses a message.
 *
 * While a turn runs, Send queues the message or steers the turn, as the follow-up setting says
 * (`message-queue.ts`). Not drawn from data yet (React's empty or disabled state instead): cycling
 * an open session's permission mode, dictation, repository and tracker references, file / command /
 * skill completions, the session's current model and effort, custom and project starter chips,
 * machine and space targets, and the phone's collapsed pill (the phone keeps the editor open).
 */
export const drafts = createLiveDrafts();
export const sessionKey = (id: string, runtimeKey = getRuntimeKey()) => JSON.stringify([runtimeKey, id]);
export const folderDraftKey = (directory: string, workId?: string | null) => JSON.stringify([getRuntimeKey(), "draft", directory, workId ?? null]);
export const draftSendKey = (draftId: number) => JSON.stringify([getRuntimeKey(), draftId]);

export const NO_OPTIONS: readonly never[] = [];
/** React's getSubmitErrorMessage for a /btw question that could not start its fork. */
export const btwFailure = (error: unknown): string => createComposerSubmitErrorMessage(translateUi)(error, t("chat.btw.toast.createFailed"));

export type RootBranch = { path: string; branch: string } | null;
export type DraftPicker = "machine" | "project" | "branch";
export const hasMessage = (message: ComposerMessage) => Boolean(message.text.trim()) || message.attachments.length > 0;
