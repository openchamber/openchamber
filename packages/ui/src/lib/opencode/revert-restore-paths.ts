import { captureRuntimeInstance } from "@/lib/runtime-switch"
import { opencodeClient } from "./client"
import { findMessagePageItem } from "./messagePaging"

export async function readRevertRestorePaths(sessionId: string, messageId: string | null, directory?: string | null): Promise<{ directory: string; files: string[] }> {
  const isCurrent = captureRuntimeInstance()
  const session = await opencodeClient.getSession(sessionId, directory)
  if (!isCurrent()) throw new Error("Runtime changed while reading the revert")
  const files = new Set(session.revert?.snapshot ? session.revert.files?.map(({ file }) => file) : undefined)
  if (messageId !== null) {
    const boundary = await findMessagePageItem(sessionId, ({ info }) => {
      if (info.id === messageId) return true
      if (info.role === "assistant" && info.snapshot?.start) {
        for (const file of info.snapshot.files ?? []) files.add(file)
      }
      return false
    }, { order: "desc", requireComplete: true, isCurrent }, directory)
    if (!boundary) throw new Error("Session history changed while reading the revert")
  }
  return { directory: session.directory, files: [...files] }
}
