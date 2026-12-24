import { signal, untracked } from "nsh";

import { createChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { opencodeClient, type PendingInboxMessage } from "@/lib/opencode/client";
import { historyFilesForDraft } from "@/lib/opencode/history-image";
import type { FilePart } from "@/lib/opencode/model";
import { createMessageQueueTarget, useMessageQueueStore, type QueuedMessageSendConfig } from "@/stores/messageQueueStore";
import { restoredAttachedFile } from "@/sync/input-store";
import type { PendingSteerAction, SteerWithdrawal } from "@/sync/pending-steer-actions";

import { dropPendingContexts } from "../../chat/pending-prompts";
import { t } from "../../lib/i18n";
import { captureRuntimeInstance, getRuntimeKey } from "../../state/runtime-switch";
import { toast } from "../../ui/toast";
import { holdPendingParts } from "../composer/held-parts";
import { returnPrompt } from "../composer/returned-prompts";
import { opencodeInbox, withdrawFromInbox } from "./inbox-withdrawal";

type SteerTarget = { sessionId: string; messageId: string; directory: string };
type Steer = { text: string; files: Awaited<ReturnType<typeof historyFilesForDraft>>; context: Array<{ id: string; text: string }> };

const MODEL_TAIL = 50;
const withdrawing = signal<ReadonlySet<string>>(new Set());

const contextBefore = (items: readonly PendingInboxMessage[], at: number): Steer["context"] => {
  const context: Steer["context"] = [];
  for (const { info } of items.slice(0, at).reverse()) {
    if (info.role !== "synthetic") break;
    context.unshift({ id: info.id, text: info.text });
  }
  return context;
};

async function readSteer({ sessionId, messageId, directory }: SteerTarget): Promise<Steer | null> {
  const items = await opencodeClient.getSessionInbox(sessionId, directory);
  const at = items.findIndex(({ info }) => info.id === messageId);
  if (at < 0) return null;
  const parts = items[at].parts ?? [];
  return {
    text: parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n").trim(),
    files: await historyFilesForDraft(parts.filter((part): part is FilePart => part.type === "file")),
    context: contextBefore(items, at),
  };
}

async function sessionSendConfig({ sessionId, directory }: SteerTarget): Promise<QueuedMessageSendConfig | null> {
  const { model, agent } = await opencodeClient.getSession(sessionId, directory);
  const kept = { agent, keepSessionModel: true as const, keepSessionAgent: true as const };
  if (model) return { providerID: model.providerID, modelID: model.id, variant: model.variant, ...kept };
  const { items } = await opencodeClient.getSessionMessages(sessionId, { limit: MODEL_TAIL, order: "desc" }, directory);
  for (const { info } of items) {
    if (info.role === "assistant" && info.providerID && info.modelID) return { providerID: info.providerID, modelID: info.modelID, ...kept };
  }
  return null;
}

function restoreToComposer({ sessionId, directory }: SteerTarget, runtimeKey: string, steer: Steer): void {
  const identity = createChatDraftIdentity(runtimeKey, directory, sessionId);
  if (!identity) return;
  holdPendingParts(identity, steer.context.map(({ text }) => ({ text, synthetic: true })));
  if (steer.text || steer.files.length > 0) returnPrompt(identity, steer.text, steer.files);
}

async function run(action: PendingSteerAction, target: SteerTarget): Promise<SteerWithdrawal["outcome"]> {
  const { sessionId, messageId, directory } = target;
  const isCurrent = captureRuntimeInstance();
  const runtimeKey = getRuntimeKey();
  const queueTarget = action === "queue" ? createMessageQueueTarget(sessionId, directory, runtimeKey) : null;
  const read = await Promise.all([readSteer(target), action === "queue" ? sessionSendConfig(target) : null]).catch((error: Error) => {
    console.warn("[pending-steer] reading the message failed", error);
    if (isCurrent()) toast.error(t("chat.pendingSteer.toast.withdrawFailed"));
    return null;
  });
  if (!read || !isCurrent()) return "failed";
  const [steer, sendConfig] = read;
  if (!steer) {
    toast.info(t("chat.pendingSteer.toast.alreadyDelivered"));
    return "delivered";
  }
  if (action === "queue" && (!queueTarget || !sendConfig)) {
    toast.error(t("chat.pendingSteer.toast.queueUnavailable"));
    return "failed";
  }

  const result = await withdrawFromInbox(sessionId, messageId, directory);
  const keepAfterSwitch = () => {
    if (action !== "delete") restoreToComposer(target, runtimeKey, steer);
    return result.outcome;
  };
  if (!isCurrent()) return result.outcome === "withdrawn" || result.outcome === "unknown" ? keepAfterSwitch() : result.outcome;
  if (result.outcome === "delivered") {
    toast.info(t("chat.pendingSteer.toast.alreadyDelivered"));
    return result.outcome;
  }
  if (result.outcome === "failed") {
    console.warn("[pending-steer] withdrawing the message failed", result.error);
    toast.error(t("chat.pendingSteer.toast.withdrawFailed"), { description: result.error instanceof Error ? result.error.message : undefined });
    return result.outcome;
  }
  await Promise.all(steer.context.map(({ id }) => opencodeInbox.cancelInboxItem(sessionId, id, directory)
    .catch((error: Error) => console.warn("[pending-steer] withdrawing attached context failed", error))));
  if (!isCurrent()) return keepAfterSwitch();
  dropPendingContexts(new Set(steer.context.map(({ id }) => id)));
  if (action === "delete") return result.outcome;
  if (result.outcome === "unknown") {
    console.warn("[pending-steer] the withdrawn message could not be confirmed", result.error);
    restoreToComposer(target, runtimeKey, steer);
    toast.warning(t("chat.pendingSteer.toast.outcomeUnknown"));
    return result.outcome;
  }
  if (!queueTarget || !sendConfig) {
    restoreToComposer(target, runtimeKey, steer);
    return result.outcome;
  }
  try {
    await useMessageQueueStore.getState().addToQueue(queueTarget, {
      content: steer.text,
      text: steer.text,
      attachments: steer.files.length > 0 ? steer.files.map(restoredAttachedFile) : undefined,
      context: steer.context.length > 0 ? steer.context.map(({ text }) => ({ kind: "synthetic" as const, text })) : undefined,
      sendConfig,
    });
  } catch (error) {
    if (!isCurrent()) return keepAfterSwitch();
    console.warn("[pending-steer] queueing the withdrawn message failed", error);
    restoreToComposer(target, runtimeKey, steer);
    toast.error(t("chat.pendingSteer.toast.queueFailed"));
  }
  return result.outcome;
}
async function runPendingSteer(action: PendingSteerAction, target: SteerTarget): Promise<void> {
  if (untracked(withdrawing).has(target.messageId)) return;
  withdrawing.set(new Set(untracked(withdrawing)).add(target.messageId));
  try {
    await run(action, target);
  } finally {
    const left = new Set(untracked(withdrawing));
    left.delete(target.messageId);
    withdrawing.set(left);
  }
}

export type PendingSteer = { pending: boolean; run: (action: PendingSteerAction) => Promise<void> };
export function pendingSteerOf(sessionId: string | null, directory: string | null, messageId: string): PendingSteer | undefined {
  if (!sessionId || !directory) return undefined;
  return { get pending() { return withdrawing().has(messageId); }, run: (action) => runPendingSteer(action, { sessionId, directory, messageId }) };
}
