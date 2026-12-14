import { z } from "zod"

import type { Metadata, ToolInput } from "./model"

const optionalText = z.string().optional().catch(undefined)

const subagentInputSchema = z
  .object({
    agent: optionalText,
    subagent_type: optionalText,
    description: optionalText,
  })
  .catch({})

const subagentMetadataSchema = z
  .object({
    sessionID: optionalText,
    sessionId: optionalText,
  })
  .catch({})

export function subagentAgent(input: ToolInput | undefined): string | undefined {
  const parsed = subagentInputSchema.parse(input ?? {})
  return parsed.agent?.trim() || parsed.subagent_type?.trim() || undefined
}

export function subagentDescription(input: ToolInput | undefined): string | undefined {
  return subagentInputSchema.parse(input ?? {}).description
}

export function subagentSessionId(metadata: Metadata | undefined): string | undefined {
  const parsed = subagentMetadataSchema.parse(metadata ?? {})
  return parsed.sessionID ?? parsed.sessionId
}
