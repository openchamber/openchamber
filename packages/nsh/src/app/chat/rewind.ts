import { createChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { fileTreeChanges } from "@/lib/fileTreeChanges";
import { opencodeClient } from "@/lib/opencode/client";
import { findMessagePageItem } from "@/lib/opencode/messagePaging";
import { readSubagentRun } from "@/lib/opencode/subagent-run";
import type { FilePart, Message, Part } from "@/lib/opencode/model";
import { sessionEvents } from "@/lib/sessionEvents";
import { useInputStore } from "@/sync/input-store";
import { revertLeftFilesUnchanged } from "@/sync/revert-outcome";
import { assertRevertRestoresSafe, clearDescendantReverts, clearWithoutFileRestore, descendantRevertCutoff, planRevertTree, readRevertMode, revertTurns, stageDescendantReverts, stageRevertRemovingFolders, type DescendantRevert } from "@/sync/revert-stage";
import type { DescendantSession } from "@/sync/session-descendants";
import { transcriptCutForMessage } from "@/sync/transcript-cut";

import { contextCarriersForMessage, restoreContextPartsToInput, runRevertOperation } from "../../state/native-session-actions";
import { readSessionDescendants } from "../../state/read-session-descendants";
import { captureRuntimeInstance, getRuntimeApiBaseUrl, getRuntimeKey } from "../../state/runtime-switch";
import { dataUrlOf } from "../../ui/composer/attachments";
import type { ChatData } from "./chat-data";

export function captureChatRuntime() {
  const base = getRuntimeApiBaseUrl();
  const isCurrent = captureRuntimeInstance();
  return () => isCurrent() && getRuntimeApiBaseUrl() === base;
}

export async function promptDraftFromParts(parts: Part[]) {
  return {
    text: parts.flatMap((part) => part.type === "text" ? [part.text] : []).join("\n").trim(),
    files: await Promise.all(parts.filter((part): part is FilePart => part.type === "file" && Boolean(part.url)).map(async (part) => ({
      url: part.inlineImage ? dataUrlOf(part.mime, new Uint8Array(await part.inlineImage.arrayBuffer())) : part.url,
      mimeType: part.mime,
      filename: part.filename ?? "attachment",
    }))),
  };
}

async function historySince(sessionId: string, directory: string, stop: (message: Message) => boolean, isCurrent: () => boolean) {
  const messages: Message[] = [];
  await findMessagePageItem(sessionId, ({ info }) => {
    if (stop(info)) return true;
    messages.push(info);
    return false;
  }, { order: "desc", requireComplete: true, isCurrent }, directory);
  return messages.reverse();
}

function refreshRevertedFiles(directory: string) {
  sessionEvents.requestGitRefresh({ directory });
  fileTreeChanges.unknownChange(directory);
}

const sessionDescendants = async (sessionId: string, directory: string, assertRuntime: () => void) =>
  (await readSessionDescendants(sessionId, directory, assertRuntime)).map((session) => ({ session, directory: session.directory || directory }));

async function planDescendantFileReverts(
  descendants: DescendantSession[], cutoff: number, assertRuntime: () => void, isBusy: (id: string) => boolean, isCurrent: () => boolean,
): Promise<DescendantRevert[]> {
  const plans: DescendantRevert[] = [];
  for (const { session, directory } of descendants) {
    try {
      assertRuntime();
      if (isBusy(session.id)) await opencodeClient.abortSession(session.id, directory).catch(() => undefined);
      const messages = await historySince(session.id, directory, () => false, isCurrent);
      const target = messages.find((message) => message.role === "user" && message.time.created >= cutoff);
      if (!target) continue;
      plans.push({ sessionId: session.id, directory, messageId: transcriptCutForMessage(messages, target.id), turns: revertTurns(messages, target.time.created) });
    } catch (error) {
      assertRuntime();
      console.warn("[revert] Could not plan the revert of a descendant session:", error);
    }
  }
  return plans;
}

export const revertToPrompt = (
  sessionId: string, messageId: string, directory: string, withFiles: boolean, working: boolean, isCurrent: () => boolean, redoFrom?: string,
): Promise<{ filesUnchanged: boolean; text: string }> => {
  const currentRuntime = captureChatRuntime();
  const runtimeKey = getRuntimeKey();
  const assertRuntime = () => {
    if (!currentRuntime()) throw new Error("Runtime changed while reverting");
  };
  return runRevertOperation(sessionId, async () => {
    if (!isCurrent()) throw new Error("Source session changed before reverting");
    const files = redoFrom === undefined ? withFiles : await readRevertMode(sessionId, directory, redoFrom);
    assertRuntime();
    const { info, parts } = await opencodeClient.getSessionMessage(sessionId, messageId, directory);
    if (info.role !== "user" && !readSubagentRun(info)) throw new Error("Revert target is not a prompt or a subagent run");
    const draft = info.role === "user" ? await promptDraftFromParts(parts) : null;
    const target = createChatDraftIdentity(runtimeKey, directory, sessionId);
    if (!target) throw new Error("Revert target has no composer directory");
    const descendants = await sessionDescendants(sessionId, directory, assertRuntime);
    const active = await opencodeClient.getActiveSessionStatuses(directory);
    assertRuntime();
    if (!isCurrent()) throw new Error("Source session changed before reverting");
    const isBusy = (id: string) => Boolean(active?.[id]) || (id === sessionId && working);
    if (files && isBusy(sessionId)) {
      await opencodeClient.abortSession(sessionId, directory).catch(() => undefined);
    }
    let found = false;
    const messages = await historySince(sessionId, directory, (message) => {
      if (found) return message.role !== "synthetic";
      found = message.id === messageId;
      return false;
    }, currentRuntime);
    if (!found) throw new Error("Revert target left the transcript");
    const boundary = transcriptCutForMessage(messages, messageId);
    const cutoff = descendantRevertCutoff({ session: descendants.map(({ session }) => session) }, info);
    const root = { sessionId, messageId: boundary, directory };
    if (!files) await planRevertTree(root, descendants, cutoff, assertRuntime, isBusy, false);
    else {
      const plans = await planDescendantFileReverts(descendants, cutoff, assertRuntime, isBusy, currentRuntime);
      await assertRevertRestoresSafe([root, ...plans], assertRuntime);
      await stageDescendantReverts(plans, assertRuntime, async (plan) => {
        await stageRevertRemovingFolders(plan.sessionId, plan.messageId, plan.turns, plan.directory, assertRuntime);
        return opencodeClient.getSession(plan.sessionId, plan.directory);
      }, (_session, childDirectory) => refreshRevertedFiles(childDirectory));
    }
    assertRuntime();
    const staged = await stageRevertRemovingFolders(sessionId, boundary, revertTurns(messages, info.time.created), directory, assertRuntime, files, redoFrom);
    if (draft) {
      useInputStore.setState({ pendingComposerRestore: { target, ...draft } });
      restoreContextPartsToInput(contextCarriersForMessage(messages, messageId), { directory, sessionKey: sessionId });
    }
    const text = draft?.text ?? "";
    if (!files) return { filesUnchanged: false, text };
    refreshRevertedFiles(directory);
    const filesUnchanged = await revertLeftFilesUnchanged(sessionId, staged, directory).catch(() => !staged.snapshot);
    return { filesUnchanged, text };
  });
};

export const restoreReverted: NonNullable<NonNullable<ChatData["messageActions"]>["restore"]> = (sessionId, directory, isCurrent) => {
  const currentRuntime = captureChatRuntime();
  const assertRuntime = () => {
    if (!currentRuntime()) throw new Error("Runtime changed while restoring");
  };
  return runRevertOperation(sessionId, async () => {
    if (!isCurrent()) throw new Error("Source session changed before restoring");
    if (await clearWithoutFileRestore(sessionId, directory, assertRuntime)) return;
    const descendants = (await sessionDescendants(sessionId, directory, assertRuntime)).filter(({ session }) => session.revert);
    await assertRevertRestoresSafe([
      { sessionId, messageId: null, directory },
      ...descendants.map((child) => ({ sessionId: child.session.id, messageId: null, directory: child.directory })),
    ], assertRuntime);
    await clearDescendantReverts(descendants, assertRuntime, (_session, childDirectory) => refreshRevertedFiles(childDirectory));
    assertRuntime();
    await opencodeClient.clearRevert(sessionId, directory);
    assertRuntime();
    refreshRevertedFiles(directory);
  });
};
