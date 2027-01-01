import { toast } from "@/components/ui"
import { attachmentBasename, withMissingCitations } from "@/lib/attachmentIdentity"
import { createChatDraftIdentity, readChatDraft } from "@/lib/chatDraftPersistence"
import type { useI18n } from "@/lib/i18n"
import { historyFilesForDraft } from "@/lib/opencode/history-image"
import { isOpencodeNotFound, normalizeOpencodeError, opencodeClient } from "@/lib/opencode/client"
import type { FilePart, Message, Part, TextPart } from "@/lib/opencode/model"
import { captureRuntimeInstance, getRuntimeKey } from "@/lib/runtime-switch"
import { createMessageQueueTarget, isServerOwnedMessageQueue, useMessageQueueStore, type QueuedMessageSendConfig } from "@/stores/messageQueueStore"
import { enqueueErrorKey } from "@/stores/messageQueueServer"
import { holdForDraft } from "@/stores/useHeldQueuedSendStore"
import { restoredAttachedFile, useInputStore } from "./input-store"
import { isPendingInboxMessage } from "./optimistic"
import { withContextIds } from "./synthetic-context-part"
import { restorePageReferences } from "./restore-page-references"
import { readContextPart, type ContextPartMetadata } from "@/lib/messages/contextParts"
import { dirStoreForSession, getSessionLastAssistantModel } from "./session-actions"
import { getKnownSession } from "./known-session"
import { useSessionUIStore } from "./session-ui-store"

export type InboxClient = {
  cancelInboxItem: (sessionId: string, inboxId: string, directory: string | undefined) => Promise<void>
  getSessionMessage: (sessionId: string, messageId: string, directory: string | undefined) => Promise<{ info: Message; parts: Part[] }>
}

const opencodeInbox: InboxClient = {
  cancelInboxItem: async (sessionId, inboxId, directory) => {
    const sdk = directory === undefined ? opencodeClient.getSdkClient() : opencodeClient.getScopedSdkClient(directory)
    try {
      await sdk.session.inbox.cancel({ sessionID: sessionId, inboxID: inboxId })
    } catch (error) {
      throw normalizeOpencodeError("session.inbox.cancel", error)
    }
  },
  getSessionMessage: (sessionId, messageId, directory) => opencodeClient.getSessionMessage(sessionId, messageId, directory),
}

type Translate = ReturnType<typeof useI18n>["t"]

export type SteerWithdrawal =
  | { outcome: "withdrawn" }
  | { outcome: "delivered" }
  | { outcome: "failed"; error: unknown }
  | { outcome: "unknown"; error: unknown }

const CONFIRM_ATTEMPTS = 2

export async function withdrawFromInbox(
  sessionId: string,
  messageId: string,
  directory: string | undefined,
  client: InboxClient = opencodeInbox,
): Promise<SteerWithdrawal> {
  try {
    await client.cancelInboxItem(sessionId, messageId, directory)
  } catch (error) {
    return { outcome: "failed", error }
  }
  let lastError: unknown
  for (let attempt = 0; attempt < CONFIRM_ATTEMPTS; attempt += 1) {
    try {
      await client.getSessionMessage(sessionId, messageId, directory)
      return { outcome: "delivered" }
    } catch (error) {
      if (isOpencodeNotFound(error)) return { outcome: "withdrawn" }
      lastError = error
    }
  }
  return { outcome: "unknown", error: lastError }
}

type SteerSnapshot = {
  directory: string | undefined
  text: string
  files: Awaited<ReturnType<typeof historyFilesForDraft>>
  context: Array<{ id: string; text: string; metadata?: ContextPartMetadata }>
}

const pendingContextBefore = (messages: readonly Message[], messageId: string) => {
  const context: SteerSnapshot["context"] = []
  for (let index = messages.findIndex((message) => message.id === messageId) - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message.role !== "synthetic" || !isPendingInboxMessage(message)) break
    const page = readContextPart({ metadata: message.metadata })
    const metadata = page?.kind === "shared-page" && page.receivedId ? { openchamberContext: page } : undefined
    context.unshift({ id: message.id, text: message.text, metadata })
  }
  return context
}

async function readSteer(sessionId: string, messageId: string): Promise<SteerSnapshot> {
  const { store, directory } = dirStoreForSession(sessionId)
  const state = store.getState()
  const parts = state.part[messageId] ?? []
  return {
    directory,
    text: parts.filter((part): part is TextPart => part.type === "text").map((part) => part.text).join("\n").trim(),
    files: await historyFilesForDraft(parts.filter((part): part is FilePart => part.type === "file")),
    context: pendingContextBefore(state.message[sessionId] ?? [], messageId),
  }
}

function restoreToComposer(sessionId: string, steer: SteerSnapshot, composerTarget: string | null) {
  const identity = createChatDraftIdentity(getRuntimeKey(), steer.directory, sessionId)
  const input = useInputStore.getState()
  for (const file of steer.files) input.addRestoredAttachment(file, identity)
  const synthetic = steer.context.filter((part) => !part.metadata)
  if (synthetic.length > 0) holdForDraft(identity, { goal: null, synthetic: withContextIds(synthetic.map(({ text }) => ({ text, synthetic: true }))) })
  const pages = restorePageReferences(steer.text, steer.context, identity)
  const text = withMissingCitations(pages.text, steer.files.map((file) => ({ filename: attachmentBasename(file.filename) })))
  if (!text) return
  const composerShowsSession = composerTarget !== null || useSessionUIStore.getState().currentSessionId === sessionId
  if (composerShowsSession) {
    input.setPendingInputText(text, "append", composerTarget)
    return
  }
  const saved = readChatDraft(identity).text.trim()
  input.setPendingSessionRestore(sessionId, saved ? `${saved}\n\n${text}` : text)
}

function sessionSendConfig(sessionId: string): QueuedMessageSendConfig | undefined {
  const session = dirStoreForSession(sessionId).store.getState().session.find((candidate) => candidate.id === sessionId) ?? getKnownSession(sessionId)
  const model = session?.model
    ? { providerID: session.model.providerID, modelID: session.model.id, ...(session.model.variant && { variant: session.model.variant }) }
    : getSessionLastAssistantModel(sessionId)
  if (!model) return undefined
  return { ...model, ...(session?.agent && { agent: session.agent }), keepSessionModel: true, keepSessionAgent: true }
}

export type PendingSteerAction = "edit" | "queue" | "delete"

export async function runPendingSteerAction(
  action: PendingSteerAction,
  { sessionId, messageId, composerTarget }: { sessionId: string; messageId: string; composerTarget: string | null },
  t: Translate,
): Promise<SteerWithdrawal["outcome"]> {
  const isCurrent = captureRuntimeInstance()
  const steer = await readSteer(sessionId, messageId).catch((error: unknown) => {
    console.warn("[pending-steer] reading the message failed", error)
    toast.error(t("chat.pendingSteer.toast.withdrawFailed"))
    return null
  })
  if (!steer) return "failed"
  const queueTarget = action === "queue" ? createMessageQueueTarget(sessionId, steer.directory) : null
  const sendConfig = action === "queue" ? sessionSendConfig(sessionId) : undefined
  if (action === "queue" && (!queueTarget || (!sendConfig && isServerOwnedMessageQueue()))) {
    toast.error(t("chat.pendingSteer.toast.queueUnavailable"))
    return "failed"
  }

  const result = await withdrawFromInbox(sessionId, messageId, steer.directory)
  if (!isCurrent()) return result.outcome
  if (result.outcome === "delivered") {
    toast.info(t("chat.pendingSteer.toast.alreadyDelivered"))
    return result.outcome
  }
  if (result.outcome === "failed") {
    console.warn("[pending-steer] withdrawing the message failed", result.error)
    toast.error(t("chat.pendingSteer.toast.withdrawFailed"), {
      description: result.error instanceof Error ? result.error.message : undefined,
    })
    return result.outcome
  }
  await Promise.all(steer.context.map(({ id }) => opencodeInbox.cancelInboxItem(sessionId, id, steer.directory)
    .catch((error) => console.warn("[pending-steer] withdrawing attached context failed", error))))
  if (!isCurrent() || action === "delete") return result.outcome
  if (result.outcome === "unknown") {
    console.warn("[pending-steer] the withdrawn message could not be confirmed", result.error)
    restoreToComposer(sessionId, steer, composerTarget)
    toast.warning(t("chat.pendingSteer.toast.outcomeUnknown"))
    return result.outcome
  }
  if (action === "edit" || !queueTarget) {
    restoreToComposer(sessionId, steer, composerTarget)
    return result.outcome
  }
  try {
    await useMessageQueueStore.getState().addToQueue(queueTarget, {
      content: steer.text,
      text: steer.text,
      ...(steer.files.length > 0 && { attachments: steer.files.map(restoredAttachedFile) }),
      ...(steer.context.length > 0 && { context: steer.context.map(({ text, metadata }) => metadata
        ? { kind: "context" as const, text, metadata }
        : { kind: "synthetic" as const, text }) }),
      sendConfig,
    })
  } catch (error) {
    if (!isCurrent()) return result.outcome
    console.warn("[pending-steer] queueing the withdrawn message failed", error)
    restoreToComposer(sessionId, steer, composerTarget)
    const key = enqueueErrorKey(error)
    toast.error(t(key === "chat.queuedMessage.toast.queueFull" ? key : "chat.pendingSteer.toast.queueFailed"))
  }
  return result.outcome
}
