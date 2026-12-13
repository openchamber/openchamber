import { z } from "zod"

import { opencodeClient } from "@/lib/opencode/client"
import { ascendingId } from "@/lib/opencode/ids"
import { getRuntimeKey } from "@/lib/runtime-switch"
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
  const answered = reply.answers.flatMap(({ id, at }) => (id && at !== undefined ? [answeredQuestionKey({ id, at })] : []))
  if (answered.length > 0) await recordLeadAnswers(sessionId, { add: answered })
  try {
    await commitStagedRevert(sessionId, directory)
    await opencodeClient.resumeWithSyntheticInput({
      runtimeKey,
      id: ascendingId("msg"),
      sessionId,
      directory,
      text: leadReplyText(reply),
      metadata: { [LEAD_ANSWER_METADATA_KEY]: reply },
    })
  } catch (error) {
    if (answered.length > 0) await recordLeadAnswers(sessionId, { remove: answered }).catch(() => undefined)
    throw error
  }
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

async function runLeadAction(action: string, input: Record<string, string | number | null | readonly string[]>): Promise<void> {
  const response = await runtimeFetch("/api/openchamber/control", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, input }),
  })
  if (response.ok) return
  const body = controlErrorSchema.safeParse(await response.json().catch(() => null))
  throw new Error(body.data?.error ?? `${action} failed with ${response.status}`)
}

function recordLeadAnswers(sessionId: string, change: { add: readonly string[] } | { remove: readonly string[] }): Promise<void> {
  return runLeadAction("lead.answer", { sessionId, ...change })
}

export function handSessionToLead(sessionId: string, leadId: string): Promise<void> {
  return runLeadAction("lead.handover", { sessionId, leadId })
}

async function sendLeadAvatar(sessionId: string, { at, avatar }: LeadAvatarPick, isCurrent: () => boolean): Promise<void> {
  await runLeadAction("lead.avatar", { sessionId, at, icon: avatar.icon, color: avatar.color })
  const held = useGlobalSessionsStore.getState().entityById.get(sessionId)
  if (!held || !isCurrent()) return
  const updated = withSessionMetadata(held, withLeadAvatar(held.metadata ?? {}, at, avatar))
  useGlobalSessionsStore.getState().upsertSession(updated)
  mirrorSessionIntoLiveStores(updated, updated.directory)
}

export const pickLeadAvatar = createLeadAvatarPicks(sendLeadAvatar)
