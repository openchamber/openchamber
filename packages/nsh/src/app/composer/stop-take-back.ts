import { signal, untracked } from "nsh";

import { createChatDraftIdentity, type ChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { opencodeClient } from "@/lib/opencode/client";
import { historyFilesForDraft } from "@/lib/opencode/history-image";
import type { FilePart } from "@/lib/opencode/model";
import { afterDelay } from "@/lib/timing/afterDelay";
import { transcriptCutForMessage } from "@/sync/transcript-cut";
import { selectUnansweredPrompt } from "@/sync/unanswered-prompt";

import { sendingSessions } from "../../chat/pending-prompts";
import { contextCarriersForMessage, restoreContextPartsToInput, runRevertOperation } from "../../state/native-session-actions";
import { captureRuntimeInstance, getRuntimeKey } from "../../state/runtime-switch";

const SETTLE_POLL_MS = 100;
const SETTLE_TIMEOUT_MS = 5_000;
const TAIL = 50;

const takingBack = signal<ReadonlySet<string>>(new Set());
export const isPromptMoving = (sessionId: string): boolean => sendingSessions().has(sessionId) || takingBack().has(sessionId);

const mark = (sessionId: string, on: boolean) => {
  const next = new Set(untracked(takingBack));
  if (on) next.add(sessionId);
  else next.delete(sessionId);
  takingBack.set(next);
};

const settles = (isIdle: () => boolean) => new Promise<boolean>((resolve) => {
  const until = Date.now() + SETTLE_TIMEOUT_MS;
  const check = () => {
    if (untracked(isIdle)) resolve(true);
    else if (Date.now() >= until) resolve(false);
    else afterDelay(SETTLE_POLL_MS, check);
  };
  check();
});

export type RestoredFile = Awaited<ReturnType<typeof historyFilesForDraft>>[number];

type StopTarget = {
  sessionId: string;
  directory: string;
  canTakeBack: () => boolean;
  isIdle: () => boolean;
  restore: (identity: ChatDraftIdentity, text: string, files: RestoredFile[]) => void;
};

async function readUnanswered(sessionId: string, directory: string) {
  const { items } = await opencodeClient.getSessionMessages(sessionId, { limit: TAIL, order: "desc" }, directory);
  const records = items.filter(({ info }) => Boolean(info?.id)).sort((left, right) => (left.info.id < right.info.id ? -1 : left.info.id > right.info.id ? 1 : 0));
  const parts = new Map(records.map(({ info, parts: own }) => [info.id, own]));
  const messages = records.map(({ info }) => info);
  const prompt = selectUnansweredPrompt(messages, (id) => parts.get(id) ?? []);
  return prompt ? { id: prompt.id, messages, parts: parts.get(prompt.id) ?? [] } : null;
}

async function takeBack(target: StopTarget, promptId: string, isCurrent: () => boolean): Promise<void> {
  const { sessionId, directory, canTakeBack, isIdle } = target;
  if (!await settles(isIdle)) return;
  const prompt = await readUnanswered(sessionId, directory);
  const stillWanted = () => isCurrent() && untracked(canTakeBack);
  if (prompt?.id !== promptId || !stillWanted()) return;
  const text = prompt.parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n").trim();
  const files = await historyFilesForDraft(prompt.parts.filter((part): part is FilePart => part.type === "file"));
  const identity = createChatDraftIdentity(getRuntimeKey(), directory, sessionId);
  if (!identity || !stillWanted()) return;
  const carriers = contextCarriersForMessage(prompt.messages, prompt.id);
  mark(sessionId, true);
  let staged = false;
  try {
    await runRevertOperation(sessionId, async () => {
      await opencodeClient.stageRevert(sessionId, transcriptCutForMessage(prompt.messages, prompt.id), { files: false, directory });
      staged = true;
      await opencodeClient.commitRevert(sessionId, directory);
    }, false);
  } catch (error) {
    if (staged) await opencodeClient.clearRevert(sessionId, directory).catch(() => undefined);
    throw error;
  } finally {
    mark(sessionId, false);
  }
  if (!isCurrent()) return;
  target.restore(identity, text, files);
  if (carriers.length > 0) restoreContextPartsToInput(carriers, { directory, sessionKey: sessionId });
}

export async function stopSession(target: StopTarget): Promise<void> {
  const { sessionId, directory, canTakeBack } = target;
  const isCurrent = captureRuntimeInstance();
  const unanswered = untracked(canTakeBack)
    ? readUnanswered(sessionId, directory).catch(() => null)
    : Promise.resolve(null);
  if (!await opencodeClient.abortSession(sessionId, directory, { resume: true })) return;
  const prompt = await unanswered;
  if (!prompt) return;
  await takeBack(target, prompt.id, isCurrent).catch((error: Error) => console.warn("[composer] the stopped prompt was not taken back", error));
}
