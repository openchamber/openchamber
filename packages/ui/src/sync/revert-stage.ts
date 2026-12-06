import type { Message, Session } from "@/lib/opencode/model"
import { opencodeClient } from "@/lib/opencode/client"
import { readSubagentRun } from "@/lib/opencode/subagent-run"
import { runtimeFetch } from "@/lib/runtime-fetch"

type StagedRevert = NonNullable<Session["revert"]>

export function descendantRevertCutoff(state: { session: readonly Session[] }, target: Message): number {
  const run = readSubagentRun(target)
  const child = run ? state.session.find((session) => session.id === run.childSessionID) : undefined
  return child ? Math.min(child.time.created, target.time.created) : target.time.created
}

async function removeRevertedFolders(staged: StagedRevert, directory: string, since: number): Promise<void> {
  const files = (staged.files ?? []).filter((file) => file.status === "deleted").map((file) => file.file)
  if (files.length === 0) return
  try {
    const response = await runtimeFetch("/api/fs/reverted-folders/remove", {
      method: "POST",
      query: { directory },
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ files, since }),
    })
    if (!response.ok) console.warn("[revert] could not remove the folders the revert emptied:", response.status)
  } catch (error) {
    console.warn("[revert] could not remove the folders the revert emptied:", error)
  }
}

export async function stageRevertRemovingFolders(
  sessionId: string,
  messageId: string,
  since: number,
  directory: string | null | undefined,
  assertRuntime: () => void,
): Promise<StagedRevert> {
  const staged = await opencodeClient.stageRevert(sessionId, messageId, { directory })
  assertRuntime()
  if (directory) await removeRevertedFolders(staged, directory, since)
  return staged
}
