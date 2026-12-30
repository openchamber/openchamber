
import { z } from "zod"

import { unwrapBackgroundResult } from "./background-result"
import type { Message, Metadata, ToolInput, ToolPart } from "./model"

export type RunningShell = {
  id: string
  sessionID: string
  command: string
  file: string
  startedAt: number
  callID?: string
  title?: string
}

export type ShellEnd =
  | { kind: "exited"; status: "exited" | "timeout" | "killed"; exit?: number }
  | { kind: "removed" }

export type ShellCompletion = {
  shellID: string
  state: "completed" | "cancelled" | "error"
  exit?: number
  signal?: string
  timeout?: boolean
  output: string
  endedAt: number
}

const callMetadataSchema = z.object({
  status: z.literal("running"),
  shellID: z.string().min(1),
})

export function readBackgroundShellID(part: ToolPart): string | undefined {
  if (part.state.status !== "completed") return undefined
  return readBackgroundShellIDFromMetadata(part.state.metadata)
}

export function readBackgroundShellIDFromMetadata(metadata: Metadata | undefined): string | undefined {
  const parsed = callMetadataSchema.safeParse(metadata ?? {})
  return parsed.success ? parsed.data.shellID : undefined
}

const runningCallMetadataSchema = z.object({ shellID: z.string().min(1) })

export function readRunningShellID(part: ToolPart): string | undefined {
  if (part.state.status !== "running") return undefined
  const parsed = runningCallMetadataSchema.safeParse(part.state.metadata ?? {})
  return parsed.success ? parsed.data.shellID : undefined
}

const completionMetadataSchema = z.object({
  source: z.literal("shell"),
  shellID: z.string().min(1),
  state: z.enum(["completed", "cancelled", "error"]),
  exit: z.number().nullish(),
  signal: z.string().nullish(),
  timeout: z.boolean().nullish(),
})

export function readShellCompletion(message: Message): ShellCompletion | undefined {
  if (message.role !== "synthetic") return undefined
  const parsed = completionMetadataSchema.safeParse(message.metadata ?? {})
  if (!parsed.success) return undefined
  return {
    shellID: parsed.data.shellID,
    state: parsed.data.state,
    exit: parsed.data.exit ?? undefined,
    signal: parsed.data.signal ?? undefined,
    timeout: parsed.data.timeout ?? undefined,
    output: unwrapBackgroundResult(message.text, "shell") ?? message.text,
    endedAt: message.time.created,
  }
}

export function findShellCompletion(messages: readonly Message[], shellID: string): ShellCompletion | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const completion = readShellCompletion(messages[index])
    if (completion?.shellID === shellID) return completion
  }
  return undefined
}

export const shellCompletionFailed = (completion: ShellCompletion): boolean => (
  completion.state !== "completed"
  || completion.timeout === true
  || completion.signal !== undefined
  || (completion.exit !== undefined && completion.exit !== 0)
)

// external: https://github.com/anomalyco/opencode/tree/v2.4.1/packages/core/src/job.ts A cancelled job reports only "Cancelled" (before 2.4.0, removal reported Shell.NotFoundError), so a note saying the user stopped it precedes the cancel.


const CANCELLATION_METADATA_KEY = "openchamberShellCancellation"

const cancellationMetadataSchema = z.object({
  [CANCELLATION_METADATA_KEY]: z.union([
    z.object({ shellIDs: z.array(z.string().min(1)).min(1) }),
    z.object({ shellID: z.string().min(1) }).transform((value) => ({ shellIDs: [value.shellID] })),
  ]),
})

export type StoppedShell = { shellID: string; command: string }

export type ShellToStop = StoppedShell & { shellDirectory: string }

const describeStoppedShell = (shell: StoppedShell): string => `\`${shell.command}\` (shell ID: ${shell.shellID})`

export function shellCancellationNote(shells: readonly [StoppedShell, ...StoppedShell[]]) {
  const single = shells.length === 1
  return {
    text: (single
      ? [
        `The user stopped the background command ${describeStoppedShell(shells[0])}.`,
        "Older servers may report cancellation or Shell.NotFoundError.",
        "That is how the stop shows up: the command did not fail on its own, the user cancelled it.",
        "Do not start it again just because of that notice. The command itself is fine to run later when the task or the user needs it.",
      ]
      : [
        `The user stopped these background commands together: ${shells.map(describeStoppedShell).join(", ")}.`,
        "Older servers may report cancellations or Shell.NotFoundError.",
        "That is how the stop shows up: the commands did not fail on their own, the user cancelled them.",
        "Do not start them again just because of those notices. The commands themselves are fine to run later when the task or the user needs them.",
      ]).join(" "),
    description: single ? "Background command stopped by the user" : "Background commands stopped by the user",
    metadata: { [CANCELLATION_METADATA_KEY]: { shellIDs: shells.map((shell) => shell.shellID) } } satisfies Metadata,
  }
}

export function readShellCancellation(message: Message): { shellIDs: string[]; stoppedAt: number } | undefined {
  if (message.role !== "synthetic") return undefined
  const parsed = cancellationMetadataSchema.safeParse(message.metadata ?? {})
  return parsed.success ? { shellIDs: parsed.data[CANCELLATION_METADATA_KEY].shellIDs, stoppedAt: message.time.created } : undefined
}

export function findShellCancellation(messages: readonly Message[], shellID: string): { stoppedAt: number } | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const cancellation = readShellCancellation(messages[index])
    if (cancellation?.shellIDs.includes(shellID)) return { stoppedAt: cancellation.stoppedAt }
  }
  return undefined
}

const shellOwnerSchema = z.object({
  sessionID: z.string().min(1),
  callID: z.string().min(1).optional().catch(undefined),
})

const shellCallInputSchema = z.object({
  command: z.string().min(1),
  description: z.string().optional().catch(undefined),
})

export function shellTitleFromCallInput(input: ToolInput | undefined): string | undefined {
  const parsed = shellCallInputSchema.safeParse(input)
  if (!parsed.success) return undefined
  return parsed.data.description?.trim() || undefined
}

type ShellInfoWire = {
  id: string
  status: string
  command: string
  file: string
  metadata: Metadata
  time: { started: number }
}

export function runningShellFromWire(info: ShellInfoWire): RunningShell | undefined {
  if (info.status !== "running") return undefined
  const owner = shellOwnerSchema.safeParse(info.metadata)
  if (!owner.success) return undefined
  const shell: RunningShell = {
    id: info.id,
    sessionID: owner.data.sessionID,
    command: info.command,
    file: info.file,
    startedAt: info.time.started,
  }
  if (owner.data.callID) shell.callID = owner.data.callID
  return shell
}
