import { Data } from "openchamber-native";

import { createComposerSubmitErrorMessage } from "@/components/chat/composer/input/createComposerSubmitErrorMessage";
import { runForkCommand, type ForkSendSelection } from "@/components/chat/composer/submit/forkCommand";
import { planLocalSlashCommand, type ParsedSlashCommand } from "@/components/chat/composer/submit/slashCommands";
import { createChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { opencodeClient } from "@/lib/opencode/client";
import { findMessagePageItem } from "@/lib/opencode/messagePaging";
import type { Message } from "@/lib/opencode/model";
import { useInputStore } from "@/sync/input-store";
import { compactSession, forkFromLastCompletedTurn, NothingToForkError, waitForConnectionOrThrow } from "@/sync/session-actions";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../../lib/i18n";
import { translateUi } from "../../lib/i18n/ui-translate";
import { captureRuntimeInstance, getRuntimeKey } from "../../state/runtime-switch";
import { plainToast, toast } from "../../ui/toast";
import { splitModel } from "../btw/btw-actions";
import type { ComposerPicks } from "./composer-choices";

const submitFailure = createComposerSubmitErrorMessage(translateUi);

export type SessionCommandOptions = {
  sessionId: string;
  directory: string;
  picks: ComposerPicks;
  working: boolean;
  isCurrent: () => boolean;
  openReview: () => void;
};

export function sessionCommandOf(text: string, mode: "normal" | "shell", phone: boolean): ParsedSlashCommand | null {
  const plan = planLocalSlashCommand(text, mode, false, true);
  if (plan?.kind !== "action" || (plan.command.name === "handoff-review" && phone)) return null;
  return plan.command;
}

async function promptsFrom(sessionId: string, directory: string, stop: (message: Message) => boolean): Promise<Message[]> {
  const prompts: Message[] = [];
  await findMessagePageItem(sessionId, ({ info }) => {
    if (info.role === "user") prompts.push(info);
    return stop(info);
  }, { order: "desc", isCurrent: captureRuntimeInstance() }, directory);
  return prompts.reverse();
}

const revertToPrompt = async (...target: Parameters<typeof import("../chat/rewind").revertToPrompt>) =>
  (await import("../chat/rewind")).revertToPrompt(...target);

async function undo(options: SessionCommandOptions) {
  const { sessionId, directory } = options;
  const boundary = (await opencodeClient.getSession(sessionId, directory)).revert?.messageID;
  let passed = boundary === undefined;
  let target: Message | undefined;
  await findMessagePageItem(sessionId, ({ info }) => {
    if (passed && info.role === "user") {
      target = info;
      return true;
    }
    if (info.id === boundary) passed = true;
    return false;
  }, { order: "desc", isCurrent: captureRuntimeInstance() }, directory);
  if (!target || !options.isCurrent()) return;
  const { filesUnchanged, text } = await revertToPrompt(sessionId, target.id, directory, true, options.working, options.isCurrent);
  if (filesUnchanged) plainToast.warning(t("chat.revert.toast.filesUnchanged"));
  else plainToast.success(t("chat.revert.toast.undo", { preview: text ? text.slice(0, 50) + (text.length > 50 ? "..." : "") : "[No text]" }));
}

async function redo(options: SessionCommandOptions) {
  const { sessionId, directory } = options;
  const boundary = (await opencodeClient.getSession(sessionId, directory)).revert?.messageID;
  if (!boundary) return;
  const prompts = await promptsFrom(sessionId, directory, (message) => message.id === boundary);
  const next = prompts[1];
  if (!next || !options.isCurrent()) return;
  await revertToPrompt(sessionId, next.id, directory, true, options.working, options.isCurrent, boundary);
  plainToast.success(t("chat.revert.toast.redo"));
}

async function fork(argument: string, options: SessionCommandOptions) {
  const model = splitModel(options.picks.model);
  const selection: ForkSendSelection = {
    providerID: model?.providerId ?? "",
    modelID: model?.modelId ?? "",
    agent: options.picks.agent ?? undefined,
    variant: options.picks.variant ?? undefined,
  };
  const outcome = await runForkCommand(options.sessionId, argument, selection, {
    fork: forkFromLastCompletedTurn,
    directoryFor: (session) => session.directory || options.directory,
    send: (text, _selection, target) => Data.prompt(target.sessionId, text, [], options.picks.agent, options.picks.model, options.picks.variant, null),
    draftIdentity: (directory, sessionId) => createChatDraftIdentity(getRuntimeKey(), directory, sessionId),
    restoreText: (target, text) => useInputStore.setState({ pendingComposerRestore: { target, text, files: [] } }),
  });
  if (outcome === "send-failed") toast.error(t("chat.chatInput.toast.forkSendFailed"));
}

async function compact(options: SessionCommandOptions) {
  await waitForConnectionOrThrow();
  const model = splitModel(options.picks.model);
  await compactSession(options.sessionId, model ? { providerID: model.providerId, modelID: model.modelId, variant: options.picks.variant ?? undefined } : null, options.directory);
}

export async function runSessionCommand(command: ParsedSlashCommand, options: SessionCommandOptions): Promise<boolean> {
  try {
    if (command.name === "timeline") useUIStore.getState().setTimelineDialogOpen(true);
    else if (command.name === "handoff-review") options.openReview();
    else if (command.name === "undo") await undo(options);
    else if (command.name === "redo") await redo(options);
    else if (command.name === "fork") await fork(command.argument, options);
    else if (command.name === "compact") await compact(options);
    return true;
  } catch (error) {
    if (!options.isCurrent()) return false;
    if (command.name === "fork") {
      toast.error(error instanceof NothingToForkError
        ? t("chat.chatInput.toast.forkNothingToFork")
        : submitFailure(error, t("chat.chatInput.toast.forkFailed")));
    } else if (command.name === "compact") {
      toast.error(submitFailure(error, t("chat.chatInput.toast.compactFailed")));
    } else {
      plainToast.error(t("chat.revert.toast.failed"));
    }
    return false;
  }
}
