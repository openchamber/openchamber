
import { z } from "zod"

import type { Message } from "./model"

type DispatchedSessionState = "completed" | "error" | "cancelled"

type DispatchedSessionStatus = "done" | "waiting" | "needs-decision" | "failed"

export type DispatchedSessionResult = {
  sessionID: string
  state: DispatchedSessionState
  status?: DispatchedSessionStatus
  title?: string
  output: string
  reportedAt: number
}

const metadataSchema = z.object({
  source: z.literal("openchamber-session"),
  sessionID: z.string().min(1),
  state: z.enum(["completed", "error", "cancelled"]),
  status: z.enum(["done", "waiting", "needs-decision", "failed"]).optional().catch(undefined),
  title: z.string().optional(),
})

const ENVELOPE = /^\s*<openchamber-session\b[^>]*>\n?([\s\S]*?)\n?<\/openchamber-session>\s*$/

export function readDispatchedSessionResult(message: Message): DispatchedSessionResult | undefined {
  if (message.role !== "synthetic") return undefined
  const parsed = metadataSchema.safeParse(message.metadata ?? {})
  if (!parsed.success) return undefined
  const envelope = message.text.match(ENVELOPE)
  return {
    sessionID: parsed.data.sessionID,
    state: parsed.data.state,
    status: parsed.data.status,
    title: parsed.data.title,
    output: envelope ? envelope[1] : message.text,
    reportedAt: message.time.created,
  }
}
