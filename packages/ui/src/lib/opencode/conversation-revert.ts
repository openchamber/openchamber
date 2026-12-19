import { z } from "zod"
import { runtimeFetch } from "@/lib/runtime-fetch"
import { directoryHeaders } from "./directory-headers"
import type { Session } from "./model"

const CONVERSATION_REVERT_MARKER = "openchamber:conversation-revert:v1"
const stagedFileRefusal = z.object({ code: z.literal("openchamber:staged-file-revert") })

export function isConversationRevert(revert: Session["revert"]): revert is NonNullable<Session["revert"]> & { partID: typeof CONVERSATION_REVERT_MARKER } {
  return revert?.partID === CONVERSATION_REVERT_MARKER
}

type ConversationRevertRequest = { messageID: string; expectedMessageID?: string; clear?: true }

export class ConversationRevertRefused extends Error {
  constructor(readonly reason: "staged-files" | "unsupported" | "cascade") {
    super({
      "staged-files": "A file rewind is already staged",
      unsupported: "This OpenCode server cannot guarantee a conversation-only rewind",
      cascade: "Conversation-only rewind cannot safely change several sessions together",
    }[reason])
  }
}

export async function changeConversationRevert(sessionId: string, request: ConversationRevertRequest, directory: string | null | undefined): Promise<NonNullable<Session["revert"]>> {
  const response = await runtimeFetch(`/api/session/${encodeURIComponent(sessionId)}/revert/conversation-only`, {
    method: "POST",
    directory,
    headers: { ...directoryHeaders(directory), "Content-Type": "application/json" },
    body: JSON.stringify(request),
  })
  if (!response.ok) {
    if (response.status === 404 || response.status === 405 || response.status === 501) throw new ConversationRevertRefused("unsupported")
    if (response.status === 409 && stagedFileRefusal.safeParse(await response.json().catch(() => null)).success) {
      throw new ConversationRevertRefused("staged-files")
    }
    throw new Error(`Conversation rewind failed (${response.status})`)
  }
  return z.object({ data: z.object({ messageID: z.literal(request.messageID), partID: z.literal(CONVERSATION_REVERT_MARKER) }) }).parse(await response.json()).data
}
