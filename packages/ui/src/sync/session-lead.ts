import { z } from "zod"

import { isVSCodeRuntime } from "@/lib/desktop"
import { nodeIdOfLocation, spaceIdOfLocation } from "@/lib/locations/location"
import { opencodeClient } from "@/lib/opencode/client"
import { ascendingId } from "@/lib/opencode/ids"
import { subscribeOpenchamberEvents } from "@/lib/openchamberEvents"
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointWillChange } from "@/lib/runtime-switch"
import { runtimeFetch } from "@/lib/runtime-fetch"
import type { Metadata, Session } from "@/lib/opencode/model"
import { withSessionMetadata } from "@/lib/opencode/projection"
import { answeredQuestionKey, LEAD_ANSWER_METADATA_KEY, leadReplyText, withDismissedSuggestions, withLeadAvatar, withSessionLead, type LeadReply } from "@/lib/sessionLead"
import { syncSessionKnowledge } from "@/lib/sessionKnowledgeApi"
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import { commitStagedRevert, patchSessionMetadata } from "./session-actions"
import { mirrorSessionIntoLiveStores } from "./live-session-writes"
import { createLeadAvatarPicks, type LeadAvatarPick } from "./lead-avatar-picks"
import { useSessionUIStore } from "./session-ui-store"

export async function setSessionLead(
  sessionId: string,
  directory: string | null | undefined,
  lead: boolean,
): Promise<Session | null> {
  const runtimeKeyAtClick = getRuntimeKey()
  try {
    const updated = await patchSessionMetadata(sessionId, directory, (metadata) => withSessionLead(metadata, lead, Date.now()), runtimeKeyAtClick)
    await syncSessionKnowledge(updated.directory || directory, sessionId, undefined, runtimeKeyAtClick)
    return updated
  } catch (error) {
    if (getRuntimeKey() !== runtimeKeyAtClick) return null
    throw error
  }
}

export function setDraftLead(lead: boolean): void {
  const { newSessionDraft } = useSessionUIStore.getState()
  if (!newSessionDraft.open || (newSessionDraft.lead === true) === lead) return
  useSessionUIStore.setState({ newSessionDraft: { ...newSessionDraft, lead: lead ? true : undefined } })
}

export function openOrToggleLeadDraft(options?: { directoryOverride?: string | null }): void {
  const { currentSessionId, newSessionDraft, openNewSessionDraft } = useSessionUIStore.getState()
  if (!currentSessionId && newSessionDraft.open) {
    setDraftLead(newSessionDraft.lead !== true)
    return
  }
  openNewSessionDraft({ ...options, lead: true })
}

export async function sendLeadReply(sessionId: string, directory: string, reply: LeadReply): Promise<void> {
  const runtimeKey = getRuntimeKey()
  const isCurrentVisit = captureRuntimeInstance()
  const answered = reply.answers.flatMap(({ id, at }) => (id && at !== undefined ? [answeredQuestionKey({ id, at })] : []))
  const messageId = ascendingId("msg")
  const keepsQueue = !isVSCodeRuntime()
  try {
    if (keepsQueue) await postLeadAction("lead.answer", { sessionId, messageId, add: answered, reply }, directory, isCurrentVisit)
    if (!isCurrentVisit()) throw new Error("Runtime changed before sending the answer")
    await commitStagedRevert(sessionId, directory)
    if (!isCurrentVisit()) throw new Error("Runtime changed before sending the answer")
    await opencodeClient.resumeWithSyntheticInput({
      runtimeKey,
      id: messageId,
      sessionId,
      directory,
      text: leadReplyText(reply),
      metadata: { [LEAD_ANSWER_METADATA_KEY]: reply },
    })
  } catch (error) {
    if (keepsQueue && isCurrentVisit()) {
      const reconcile = async () => {
        const response = await requestLeadAction("lead.answer", { sessionId, messageId, remove: answered }, directory, isCurrentVisit).catch(() => null)
        if (!response || response.status >= 500) return null
        if (!response.ok) return false
        const result = answerReconciliationSchema.safeParse(await response.json().catch(() => null))
        return result.success ? "confirmed" in result.data : null
      }
      const confirmed = await reconcile()
      if (confirmed) return
      const nodeId = nodeIdOfLocation(directory)
      const spaceId = spaceIdOfLocation(directory)
      if (confirmed === null && (nodeId || spaceId) && isCurrentVisit()) retryAnswerRollback(nodeId, spaceId, reconcile)
    }
    throw error
  }
  if (keepsQueue && isCurrentVisit()) await postLeadAction("lead.answer", { sessionId, messageId, confirm: true }, directory, isCurrentVisit).catch(() => undefined)
}

function retryAnswerRollback(nodeId: string | null, spaceId: string | null, reconcile: () => Promise<boolean | null>) {
  let running = false
  let pending = false
  const stop = () => {
    pending = false
    unsubscribe()
    unsubscribeRuntime()
  }
  const retry = () => {
    if (running) {
      pending = true
      return
    }
    running = true
    pending = false
    void reconcile().then((settled) => {
      running = false
      if (settled !== null) stop()
      else if (pending) retry()
    })
  }
  const unsubscribe = subscribeOpenchamberEvents((event) => {
    if (event.type === "event-stream-ready"
      || (event.type === "node-queue-stream" && event.nodeId === nodeId)
      || (event.type === "space-queue-stream" && event.spaceId === spaceId)) retry()
  })
  const unsubscribeRuntime = subscribeRuntimeEndpointWillChange(({ runtimeKey, previousRuntimeKey }) => {
    if (runtimeKey !== previousRuntimeKey) stop()
  })
}

const leadPatches = new Map<string, Promise<unknown>>()

function patchLead(sessionId: string, directory: string, change: (metadata: Metadata) => Metadata): Promise<void> {
  const runtimeKey = getRuntimeKey()
  const run = (leadPatches.get(sessionId) ?? Promise.resolve())
    .then(() => patchSessionMetadata(sessionId, directory, change, runtimeKey))
    .then(() => undefined)
  const settled = run.catch(() => undefined)
  leadPatches.set(sessionId, settled)
  void settled.then(() => {
    if (leadPatches.get(sessionId) === settled) leadPatches.delete(sessionId)
  })
  return run
}

export function dismissLeadSuggestions(sessionId: string, directory: string, items: readonly string[]): Promise<void> {
  return patchLead(sessionId, directory, (metadata) => withDismissedSuggestions(metadata, items))
}

const controlErrorSchema = z.object({ error: z.string() })
const answerReconciliationSchema = z.union([z.object({ confirmed: z.literal(true) }), z.object({ answered: z.array(z.string()) })])

type LeadActionInput = Record<string, string | number | boolean | null | readonly string[] | LeadReply>

async function runLeadAction(action: string, input: LeadActionInput, directory?: string): Promise<void> {
  await postLeadAction(action, input, directory)
}

function requestLeadAction(action: string, input: LeadActionInput, directory?: string, isCurrentVisit?: () => boolean): Promise<Response> {
  return runtimeFetch("/api/openchamber/control", {
    method: "POST",
    directory,
    isCurrentVisit,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, input }),
  })
}

async function postLeadAction(action: string, input: LeadActionInput, directory?: string, isCurrentVisit?: () => boolean): Promise<void> {
  const response = await requestLeadAction(action, input, directory, isCurrentVisit)
  if (response.ok) return
  const body = controlErrorSchema.safeParse(await response.json().catch(() => null))
  throw new Error(body.data?.error ?? `${action} failed with ${response.status}`)
}

export function handSessionToLead(sessionId: string, leadId: string): Promise<void> {
  return runLeadAction("lead.handover", { sessionId, leadId })
}

async function sendLeadAvatar(sessionId: string, { at, avatar, directory }: LeadAvatarPick, isCurrent: () => boolean): Promise<void> {
  await postLeadAction("lead.avatar", { sessionId, at, icon: avatar.icon, color: avatar.color }, directory, isCurrent)
  const held = useGlobalSessionsStore.getState().entityById.get(sessionId)
  if (!held || held.directory !== directory || !isCurrent()) return
  const updated = withSessionMetadata(held, withLeadAvatar(held.metadata ?? {}, at, avatar))
  useGlobalSessionsStore.getState().upsertSession(updated)
  mirrorSessionIntoLiveStores(updated, updated.directory)
}

export const pickLeadAvatar = createLeadAvatarPicks(sendLeadAvatar)
