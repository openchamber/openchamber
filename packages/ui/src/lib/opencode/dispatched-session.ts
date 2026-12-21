
import { z } from "zod"

import type { Message } from "./model"

type DispatchedSessionState = "completed" | "error" | "cancelled"

type DispatchedSessionStatus = "done" | "waiting" | "needs-decision" | "failed"

export type DispatchedSessionResult = {
  sessionID: string
  state: DispatchedSessionState
  status?: DispatchedSessionStatus
  title?: string
  machine?: { id?: string; name: string }
  chosenByAuto?: true
  wakesLead?: true
  output: string
  reportedAt: number
}

const metadataSchema = z.object({
  source: z.literal("openchamber-session"),
  sessionID: z.string().min(1),
  state: z.enum(["completed", "error", "cancelled"]),
  status: z.enum(["done", "waiting", "needs-decision", "failed"]).optional().catch(undefined),
  title: z.string().optional(),
  origin: z.object({ kind: z.literal("node"), id: z.string().min(1), name: z.string() }).optional().catch(undefined),
  chosenByAuto: z.literal(true).optional().catch(undefined),
  wakesLead: z.literal(true).optional().catch(undefined),
})

const ENVELOPE = /^\s*<openchamber-session\b[^>]*>\n?([\s\S]*?)\n?<\/openchamber-session>\s*$/
const MACHINE_ATTRIBUTE = /^\s*<openchamber-session\b[^>]*\smachine="([^"]*)"/
const ENTITIES = new Map([["&amp;", "&"], ["&quot;", "\""], ["&lt;", "<"], ["&gt;", ">"]])

const unescapeAttribute = (value: string) => value.replace(/&(?:amp|quot|lt|gt);/g, (entity) => ENTITIES.get(entity) ?? entity)

const machineOf = (origin: z.infer<typeof metadataSchema>["origin"], text: string): DispatchedSessionResult["machine"] => {
  if (origin) return { id: origin.id, name: origin.name }
  const attribute = MACHINE_ATTRIBUTE.exec(text)?.[1]
  return attribute ? { name: unescapeAttribute(attribute) } : undefined
}

export function readDispatchedSessionResult(message: Message): DispatchedSessionResult | undefined {
  if (message.role !== "synthetic") return undefined
  const parsed = metadataSchema.safeParse(message.metadata ?? {})
  if (!parsed.success) return undefined
  const envelope = message.text.match(ENVELOPE)
  const result: DispatchedSessionResult = {
    sessionID: parsed.data.sessionID,
    state: parsed.data.state,
    status: parsed.data.status,
    title: parsed.data.title,
    machine: machineOf(parsed.data.origin, message.text),
    ...(parsed.data.chosenByAuto ? { chosenByAuto: true } : {}),
    output: envelope ? envelope[1] : message.text,
    reportedAt: message.time.created,
  }
  if (parsed.data.wakesLead) result.wakesLead = true
  return result
}
