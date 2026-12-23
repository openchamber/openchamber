import type { Message, Session } from "@/lib/opencode/model"
import { ConversationRevertRefused, changeConversationRevert, isConversationRevert } from "@/lib/opencode/conversation-revert"
import { findMessagePageItem } from "@/lib/opencode/messagePaging"
import { opencodeClient } from "@/lib/opencode/client"
import { CONVERSATION_ONLY_REWIND_CAPABILITY, serverCapabilities } from "@/lib/opencode/server-capabilities"
import { readSubagentRun } from "@/lib/opencode/subagent-run"
import { upstreamKeyOf, type UpstreamKey } from "@/lib/locations/location"
import { runtimeFetch } from "@/lib/runtime-fetch"
import { z } from "zod"
import type { DescendantSession } from "./session-descendants"
import { getKnownSession } from "./known-session"

type StagedRevert = NonNullable<Session["revert"]>
export type RevertTurn = { since: number; until: number | null }
export type DescendantRevert = { sessionId: string; directory: string; messageId: string; turns: RevertTurn[] }

async function abortDescendantIfBusy(sessionId: string, directory: string, isBusy: (id: string) => boolean): Promise<void> {
  if (!isBusy(sessionId)) return
  await opencodeClient.abortSession(sessionId, directory).catch(() => undefined)
}

function firstUserMessageAtOrAfter(messages: Message[], cutoff: number): Message | null {
  let target: Message | null = null
  for (const message of messages) {
    if (message.role !== "user" || message.time.created < cutoff) continue
    if (!target || message.time.created < target.time.created) target = message
  }
  return target
}

async function planDescendantReverts(descendants: DescendantSession[], cutoff: number, assertRuntime: () => void, isBusy: (id: string) => boolean, conversationOnly: boolean): Promise<DescendantRevert[]> {
  const plans: DescendantRevert[] = []
  for (const { session, directory } of descendants) {
    try {
      assertRuntime()
      if (conversationOnly) {
        const found = await findMessagePageItem(session.id, ({ info }) => info.role === "user" && info.time.created >= cutoff,
          { order: "asc", requireComplete: true }, directory)
        assertRuntime()
        if (found) plans.push({ sessionId: session.id, directory, messageId: found.info.id, turns: [] })
        continue
      }
      await abortDescendantIfBusy(session.id, directory, isBusy)
      assertRuntime()
      const page = await opencodeClient.getSessionMessages(session.id, undefined, directory)
      const messages = page.items.map(({ info }) => info)
      assertRuntime()
      const target = firstUserMessageAtOrAfter(messages, cutoff)
      if (target) plans.push({ sessionId: session.id, directory, messageId: target.id, turns: revertTurns(messages, target.time.created) })
    } catch (error) {
      assertRuntime()
      if (conversationOnly) throw error
      console.error(`[session-actions] Failed to plan revert for descendant ${session.id}:`, error)
    }
  }
  return plans
}

export async function clearDescendantReverts(descendants: DescendantSession[], assertRuntime: () => void, mirror: (session: Session, directory: string) => void): Promise<void> {
  for (const { session, directory } of descendants) {
    assertRuntime()
    try {
      await opencodeClient.clearRevert(session.id, directory)
      assertRuntime()
      const restored = await opencodeClient.getSession(session.id, directory)
      assertRuntime()
      mirror(restored, directory)
    } catch (error) {
      assertRuntime()
      console.error(`[session-actions] Failed to clear revert in descendant ${session.id}:`, error)
    }
  }
}

export function descendantRevertCutoff(state: { session: readonly Session[] }, target: Message): number {
  const run = readSubagentRun(target)
  const child = run ? (state.session.find((session) => session.id === run.childSessionID) ?? getKnownSession(run.childSessionID)) : undefined
  return child ? Math.min(child.time.created, target.time.created) : target.time.created
}

export function revertTurns(messages: readonly Message[], since: number): RevertTurn[] {
  const turns: RevertTurn[] = []
  const reverted = messages.filter((message) => message.time.created >= since).sort((a, b) => a.time.created - b.time.created)
  for (const message of reverted) {
    if (message.role === "user" || turns.length === 0) turns.push({ since: message.time.created, until: message.time.created })
    if (message.role !== "assistant") continue
    const turn = turns[turns.length - 1]
    turn.until = Math.max(turn.until ?? 0, message.time.completed ?? message.time.created)
  }
  const replies = reverted.filter((message) => message.role === "assistant")
  const last = replies[replies.length - 1]
  if (last?.role === "assistant" && last.time.completed === undefined) turns[turns.length - 1].until = null
  if (turns.length === 0) return [{ since, until: since }]
  turns[0].since = since
  return turns
}

const restoreCheckSchema = z.object({ collision: z.string().nullable(), paths: z.array(z.string()) })

type RevertRestore = {
  sessionId: string
  messageId: string | null
  directory: string | null | undefined
}

function assertConversationRevertSafe(restores: readonly RevertRestore[]) {
  if (new Set(restores.map(({ directory }) => upstreamKeyOf(directory))).size !== 1) {
    throw new ConversationRevertRefused("unsupported")
  }
  if (restores.length > 1) throw new ConversationRevertRefused("cascade")
}

export async function assertRevertRestoresSafe(restores: readonly RevertRestore[], assertRuntime: () => void): Promise<void> {
  const pathsByUpstream = new Map<UpstreamKey, Set<string>>()
  for (const { sessionId, messageId, directory } of restores) {
    assertRuntime()
    const plan = await opencodeClient.readRevertRestorePaths(sessionId, messageId, directory)
    assertRuntime()
    if (plan.files.length === 0) continue
    if (!plan.directory) throw new Error("Could not resolve the session directory before restoring files")
    const response = await runtimeFetch("/api/fs/reverted-folders/check-restore", {
      method: "POST",
      directory: plan.directory,
      query: { directory: plan.directory },
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ files: plan.files }),
    })
    if (!response.ok) throw new Error(`Could not check the files before restoring them (${response.status})`)
    const { collision, paths } = restoreCheckSchema.parse(await response.json())
    assertRuntime()
    if (collision !== null) throw new Error(`Cannot restore ${collision}: a directory at that path could lose files`)
    if (paths.length !== plan.files.length) throw new Error("Could not check all the files before restoring them")
    const upstream = upstreamKeyOf(plan.directory)
    const checked = pathsByUpstream.get(upstream) ?? new Set<string>()
    for (const path of paths) checked.add(path)
    pathsByUpstream.set(upstream, checked)
  }

  for (const paths of pathsByUpstream.values()) {
    for (const path of paths) {
      for (let i = path.lastIndexOf("/"); i > 0; i = path.lastIndexOf("/", i - 1)) {
        if (paths.has(path.slice(0, i))) throw new Error(`Cannot restore ${path}: an overlapping restore path could introduce a link`)
      }
    }
  }
}

export async function planRevertTree(
  root: RevertRestore, descendants: DescendantSession[], cutoff: number,
  assertRuntime: () => void, isBusy: (id: string) => boolean, files?: boolean,
): Promise<DescendantRevert[]> {
  const conversationOnly = files === false
  const plans = await planDescendantReverts(descendants, cutoff, assertRuntime, isBusy, conversationOnly)
  const restores = [root, ...plans]
  if (conversationOnly) {
    assertConversationRevertSafe(restores)
    if (restores.some(({ sessionId }) => isBusy(sessionId))) throw new Error("Cannot rewind while a session is active")
  } else {
    await assertRevertRestoresSafe(restores, assertRuntime)
  }
  return plans
}

export async function stageDescendantReverts(
  plans: DescendantRevert[], assertRuntime: () => void,
  stage: (plan: DescendantRevert) => Promise<Session>, mirror: (session: Session, directory: string) => void,
): Promise<void> {
  for (const plan of plans) {
    try {
      assertRuntime()
      mirror(await stage(plan), plan.directory)
    } catch (error) {
      assertRuntime()
      console.error(`[session-actions] Failed to cascade revert to descendant ${plan.sessionId}:`, error)
    }
  }
}

async function removeRevertedFolders(staged: StagedRevert, directory: string, turns: RevertTurn[]): Promise<void> {
  const files = (staged.files ?? []).filter((file) => file.status === "deleted").map((file) => file.file)
  try {
    const response = await runtimeFetch("/api/fs/reverted-folders/remove", {
      method: "POST",
      directory,
      query: { directory },
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ files, turns }),
    })
    if (!response.ok) console.warn("[revert] could not remove the folders the revert emptied:", response.status)
  } catch (error) {
    console.warn("[revert] could not remove the folders the revert emptied:", error)
  }
}

async function assertConversationOnlyRewindSupported(
  directory: string | null | undefined,
  assertRuntime: () => void,
): Promise<void> {
  const support = await serverCapabilities.resolve(CONVERSATION_ONLY_REWIND_CAPABILITY, directory)
  assertRuntime()
  if (support === false) throw new ConversationRevertRefused("unsupported")
  if (support === undefined) throw new Error("Could not determine whether conversation-only rewind is available")
}

export async function stageRevertRemovingFolders(
  sessionId: string,
  messageId: string,
  turns: RevertTurn[],
  directory: string | null | undefined,
  assertRuntime: () => void,
  files?: boolean,
  expectedMessageID?: string,
): Promise<StagedRevert> {
  if (files === false) {
    await assertConversationOnlyRewindSupported(directory, assertRuntime)
    return changeConversationRevert(sessionId, { messageID: messageId, expectedMessageID }, directory)
  }
  const staged = await opencodeClient.stageRevert(sessionId, messageId, { directory })
  assertRuntime()
  if (directory) await removeRevertedFolders(staged, directory, turns)
  return staged
}

export async function clearWithoutFileRestore(sessionId: string, directory: string | null | undefined, assertRuntime: () => void): Promise<Session | undefined> {
  const current = await opencodeClient.getSession(sessionId, directory)
  assertRuntime()
  if (!current.revert) return current
  if (!isConversationRevert(current.revert)) return undefined
  await assertConversationOnlyRewindSupported(directory, assertRuntime)
  await changeConversationRevert(sessionId, { messageID: current.revert.messageID, clear: true }, directory)
  assertRuntime()
  const restored = await opencodeClient.getSession(sessionId, directory)
  assertRuntime()
  return restored
}

export async function readRevertMode(sessionId: string, directory: string | null | undefined, expectedMessageID: string): Promise<boolean> {
  const { revert } = await opencodeClient.getSession(sessionId, directory)
  if (revert?.messageID !== expectedMessageID) throw new Error("The staged rewind changed")
  return !isConversationRevert(revert)
}
