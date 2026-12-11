import type { Message, Session } from "@/lib/opencode/model"
import { opencodeClient } from "@/lib/opencode/client"
import { readSubagentRun } from "@/lib/opencode/subagent-run"
import { runtimeFetch } from "@/lib/runtime-fetch"
import { z } from "zod"
import { requestRevertIgnoredConfirmation } from "./revert-ignored-confirmation"

type StagedRevert = NonNullable<Session["revert"]>
export type RevertTurn = { since: number; until: number | null }

export function descendantRevertCutoff(state: { session: readonly Session[] }, target: Message): number {
  const run = readSubagentRun(target)
  const child = run ? state.session.find((session) => session.id === run.childSessionID) : undefined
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

const folderRemovalSchema = z.object({ needsConfirmation: z.array(z.string()).default([]), checkedAt: z.number().optional() })
type FolderRemoval = z.infer<typeof folderRemovalSchema>
type FolderRemovalBody = { files: string[]; turns?: RevertTurn[]; removeIgnored?: string[] }

async function postRevertedFolders(directory: string, body: FolderRemovalBody): Promise<FolderRemoval | null> {
  try {
    const response = await runtimeFetch("/api/fs/reverted-folders/remove", {
      method: "POST",
      query: { directory },
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
    if (!response.ok) {
      console.warn("[revert] could not remove the folders the revert emptied:", response.status)
      return null
    }
    return folderRemovalSchema.parse(await response.json())
  } catch (error) {
    console.warn("[revert] could not remove the folders the revert emptied:", error)
    return null
  }
}

async function removeRevertedFolders(staged: StagedRevert, directory: string, turns: RevertTurn[], assertRuntime: () => void): Promise<void> {
  const files = (staged.files ?? []).filter((file) => file.status === "deleted").map((file) => file.file)
  const result = await postRevertedFolders(directory, { files, turns })
  if (!result?.needsConfirmation.length) return
  const prefix = directory.replace(/[\\/]+$/, "")
  const confirmed = await requestRevertIgnoredConfirmation(result.needsConfirmation.map((folder) => (folder.startsWith(prefix) ? folder.slice(prefix.length).replace(/^[\\/]+/, "") : folder)))
  assertRuntime()
  const checkedTurns = turns.map(({ since, until }) => ({ since, until: until ?? result.checkedAt ?? null }))
  if (confirmed) await postRevertedFolders(directory, { files: [], turns: checkedTurns, removeIgnored: result.needsConfirmation })
}

export async function stageRevertRemovingFolders(
  sessionId: string,
  messageId: string,
  turns: RevertTurn[],
  directory: string | null | undefined,
  assertRuntime: () => void,
): Promise<StagedRevert> {
  const staged = await opencodeClient.stageRevert(sessionId, messageId, { directory })
  assertRuntime()
  if (directory) await removeRevertedFolders(staged, directory, turns, assertRuntime)
  return staged
}
