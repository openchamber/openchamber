import { attachmentWireName } from "@/lib/attachmentIdentity"
import { readLeadReturn } from "@/lib/leadReturn"
import { createContextPart, type ContextPart, type ContextPartMetadata } from "@/lib/messages/contextParts"
import { getLeadDigest, isLeadSession } from "@/lib/sessionLead"
import type { AttachedFile } from "@/stores/types/sessionTypes"
import { getAllSyncSessionMap, getSyncMessages, getDirectoryState } from "./sync-refs"
import { Binary } from "./binary"

function leadReturnContextPart(sessionId: string, directory: string | null | undefined, now: number): ContextPart | null {
  const sessions = directory ? getDirectoryState(directory)?.session : undefined
  const match = sessions && Binary.search(sessions, sessionId, (item) => item.id)
  const session = match?.found ? sessions?.[match.index] : getAllSyncSessionMap().get(sessionId)
  if (!isLeadSession(session)) return null
  const messages = getSyncMessages(sessionId, directory ?? session?.directory ?? undefined)
  const found = readLeadReturn(messages, getLeadDigest(session)?.questions.length ?? 0, now)
  return found ? createContextPart({ kind: "lead-return", ...found }) : null
}

type PromptPart = { id?: string; text: string; attachments?: AttachedFile[]; synthetic?: boolean; metadata?: ContextPartMetadata }

export function promptParts(parts: readonly PromptPart[] | undefined, sessionId: string | null | undefined, directory: string | null | undefined, now: number, noteId?: string) {
  const leadReturn = sessionId ? leadReturnContextPart(sessionId, directory, now) : null
  const all: readonly PromptPart[] | undefined = leadReturn ? [{ ...leadReturn, id: noteId, synthetic: true }, ...(parts ?? [])] : parts
  return all?.map((part) => ({
    id: part.id,
    text: part.text,
    synthetic: part.synthetic,
    metadata: part.metadata,
    files: part.attachments?.map((attachment) => ({
      type: "file" as const,
      mime: attachment.mimeType,
      url: attachment.dataUrl,
      filename: attachmentWireName(attachment),
    })),
  }))
}
