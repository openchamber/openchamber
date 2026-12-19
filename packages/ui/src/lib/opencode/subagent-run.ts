
import { z } from "zod"

import { unwrapBackgroundResult } from "./background-result"
import { ascendingIdCreatedAt } from "./ids"
import type { Message, Metadata, Part, Session, SyntheticMessage, ToolPart } from "./model"
import { optionalText } from "./toolInputSchemas"
import { isSubagentTool, subagentDescription, subagentSessionId } from "./tools"

export type SubagentRunState = "running" | "completed" | "error" | "cancelled"

export type SubagentRun = {
  childSessionID: string
  agent?: string
  state: SubagentRunState
  description?: string
  output: string
  reportedAt: number
  called?: boolean
}

const calledReports = new WeakSet<Message>()

const runMetadataSchema = z.object({
  source: z.literal("subagent"),
  childID: z.string().min(1),
  agent: z.string().optional(),
  state: z.enum(["running", "completed", "error", "cancelled"]),
})

export function readSubagentRun(message: Message): SubagentRun | undefined {
  if (message.role !== "synthetic") return undefined
  const parsed = runMetadataSchema.safeParse(message.metadata ?? {})
  if (!parsed.success) return undefined
  const run: SubagentRun = {
    childSessionID: parsed.data.childID,
    agent: parsed.data.agent,
    state: parsed.data.state,
    description: message.description,
    output: unwrapBackgroundResult(message.text, "subagent") ?? message.text,
    reportedAt: message.time.created,
  }
  if (calledReports.has(message)) run.called = true
  return run
}

const RUNNING_ID_PREFIX = "subagent-run:"

export function runningSubagentRunMessage(parentSessionID: string, child: Session): SyntheticMessage {
  const metadata: Metadata = { source: "subagent", childID: child.id, state: "running" }
  if (child.agent) metadata.agent = child.agent
  return {
    id: `${RUNNING_ID_PREFIX}${child.id}`,
    sessionID: parentSessionID,
    role: "synthetic",
    time: { created: child.time.created },
    text: "",
    description: child.title,
    metadata,
  }
}

export const isRunningSubagentRunMessage = (messageID: string): boolean => messageID.startsWith(RUNNING_ID_PREFIX)


const backgroundCallMetadataSchema = z.object({
  status: z.literal("running"),
  sessionID: z.string().trim().min(1).optional(),
})

export function readBackgroundSubagentChildID(part: ToolPart): string | undefined {
  if (part.state.status !== "completed" || !isSubagentTool(part.tool)) return undefined
  const parsed = backgroundCallMetadataSchema.safeParse(part.state.metadata ?? {})
  return parsed.success ? parsed.data.sessionID ?? subagentFollowUpID(part) : undefined
}

const foregroundCallMetadataSchema = z.object({
  status: z.enum(["completed", "error", "cancelled"]).optional(),
  sessionID: z.string().min(1),
})

export function readForegroundSubagentRun(part: ToolPart): SubagentRun | undefined {
  if (!isSubagentTool(part.tool)) return undefined
  if (part.state.status !== "completed" && part.state.status !== "error") return undefined
  const parsed = foregroundCallMetadataSchema.safeParse(part.state.metadata ?? {})
  if (!parsed.success) return undefined
  const text = part.state.status === "completed" ? part.state.output : part.state.output || part.state.error
  const state = part.state.status === "error" ? "error" : parsed.data.status ?? "completed"
  return {
    childSessionID: parsed.data.sessionID,
    state,
    description: subagentDescription(part.state.input),
    output: unwrapBackgroundResult(text, "subagent") ?? text,
    reportedAt: part.state.time.end,
  }
}

export function subagentFollowUpID(part: ToolPart): string | undefined {
  const id = part.state.input.sessionID
  return id && isSubagentTool(part.tool) ? optionalText.parse(id) : undefined
}

export function subagentCallChildID(part: ToolPart): string | undefined {
  if (part.state.status === "pending") return undefined
  return subagentSessionId(part.state.metadata) ?? (part.state.status === "error" ? undefined : subagentFollowUpID(part))
}

// external: https://github.com/anomalyco/opencode/tree/v2.3.0/packages/core/src/session Interrupting a child reports cancellation as failure to its parent; a user-stop note precedes interruption.

const CANCELLATION_METADATA_KEY = "openchamberSubagentCancellation"

const cancellationMetadataSchema = z.object({
  [CANCELLATION_METADATA_KEY]: z.object({ sessionID: z.string().min(1) }),
})

export function subagentCancellationNote(input: { childSessionID: string; description: string | undefined }) {
  const named = input.description ? `the subagent "${input.description}"` : "a subagent"
  return {
    text: [
      `The user stopped ${named} (sessionID: ${input.childSessionID}).`,
      "The result for it that follows reports that the subagent was cancelled.",
      "That is how the stop shows up: the subagent did not fail on its own, the user cancelled it.",
      "Do not start it again just because of that result. The same work is fine to delegate later when the task or the user needs it.",
    ].join(" "),
    description: "Subagent stopped by the user",
    metadata: { [CANCELLATION_METADATA_KEY]: { sessionID: input.childSessionID } } satisfies Metadata,
  }
}

export const isSubagentCancellationNote = (message: Message): boolean => (
  message.role === "synthetic" && cancellationMetadataSchema.safeParse(message.metadata ?? {}).success
)

export function findSubagentCancellation(
  messages: readonly Message[],
  childSessionID: string,
  call: { start: number; end: number },
): boolean {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message.role !== "synthetic") continue
    const parsed = cancellationMetadataSchema.safeParse(message.metadata ?? {})
    if (!parsed.success || parsed.data[CANCELLATION_METADATA_KEY].sessionID !== childSessionID) continue
    // external: https://github.com/anomalyco/opencode/blob/v2.5.1/packages/core/src/session/projector.ts Delivery restamps `time.created` after the call has ended; the ID keeps the moment of the stop.
    const stoppedAt = ascendingIdCreatedAt(message.id) ?? message.time.created
    if (stoppedAt >= call.start && stoppedAt <= call.end) return true
  }
  return false
}

const endsAnswer = (message: Message): boolean => (
  message.role === "assistant" && message.finish !== undefined && message.finish !== "tool-calls"
)

type LaunchReport = SubagentRun | "unassigned"
export type SubagentHistory = ReadonlyMap<string, LaunchReport>

export function projectSubagentHistory<T extends { info: Message; parts: Part[] }>(
  records: T[],
  childStartedAt?: (childSessionID: string) => number | undefined,
) {
  const called = new Set<string>()
  const reused = new Set<string>()
  const reports = new Map<string, LaunchReport>()
  const loadedSince = records[0]?.info.time.created ?? 0
  let answered = false
  const kept = records.filter((record) => {
    if (record.info.role === "assistant" || record.info.role === "user") answered = endsAnswer(record.info)
    if (record.info.role === "assistant") {
      for (const part of record.parts) {
        if (part.type !== "tool" || !isSubagentTool(part.tool)) continue
        const childID = subagentCallChildID(part)
        if (!childID) continue
        called.add(childID)
        if (!subagentFollowUpID(part)) continue
        // external: https://github.com/anomalyco/opencode/issues/62588 A follow-up can join ongoing work. Reports identify only the child.
        reused.add(childID)
        if (!reports.has(childID)) reports.set(childID, "unassigned")
      }
      return true
    }
    const run = readSubagentRun(record.info)
    if (!run) return true
    if (called.has(run.childSessionID)) {
      if (!reused.has(run.childSessionID)) {
        reports.set(run.childSessionID, run)
        if (!answered) return false
      }
      calledReports.add(record.info)
      return true
    }
    if (!childStartedAt) return true
    const startedAt = childStartedAt(run.childSessionID)
    return startedAt !== undefined && startedAt >= loadedSince
  })
  return { messages: kept.length === records.length ? records : kept, reports }
}
