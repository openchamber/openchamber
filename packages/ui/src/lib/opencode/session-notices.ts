
import { z } from "zod"

import { readContextPart } from "@/lib/messages/contextParts"

import { unwrapBackgroundResult } from "./background-result"
import { readShellCancellation, readShellCompletion } from "./background-shell"
import { readDispatchedSessionResult } from "./dispatched-session"
import { hookNoticeSchema, readHookNotice, type HookNotice } from "./hook-notice"
import { readWorkflowReport } from "@/lib/workflows/report"
import { readShareAnswer } from "@/lib/share-pages/answer"
import type { Message, Metadata, Part, ToolPart } from "./model"
import { LEAD_ANSWER_METADATA_KEY, leadReplySchema } from "@/lib/sessionLead"
import { isSubagentCancellationNote, readSubagentRun } from "./subagent-run"

const pullRequestNoticeSchema = z.object({
  kind: z.literal("pull-request"),
  url: z.string().min(1),
  number: z.number(),
  events: z.array(z.enum(["merged", "closed", "checks-failed", "checks-passed", "conflict", "behind", "activity", "queue-removed", "unreadable"])).min(1),
  failedChecks: z.array(z.string()),
  authors: z.array(z.string()),
  queueRemovalReason: z.string().optional(),
  text: z.string(),
})

export type PullRequestNotice = z.infer<typeof pullRequestNoticeSchema>

const extensionWaitNoticeSchema = z.object({
  kind: z.literal("extension-wait"),
  subject: z.string().min(1),
  outcome: z.enum(["fired", "ended"]),
  summary: z.string(),
  timerMinutes: z.number().optional(),
  scriptMinutes: z.number().optional(),
  text: z.string(),
})

type ExtensionWaitNotice = z.infer<typeof extensionWaitNoticeSchema>

const pageAnswerOutcomeSchema = z.enum(["answered", "declined", "ui-not-drawn"])

const pageAnswerNoticeSchema = z.object({
  kind: z.literal("page-answer"),
  title: z.string(),
  outcome: pageAnswerOutcomeSchema,
  summary: z.string(),
  details: z.string(),
  text: z.string(),
})

export type PageAnswerNotice = z.infer<typeof pageAnswerNoticeSchema>

const leadAnswerNoticeSchema = z.object({
  kind: z.literal("lead-answer"),
  answers: z.array(z.object({ question: z.string(), answer: z.string().optional(), note: z.string().optional() })),
  suggestions: z.array(z.object({ item: z.string(), accepted: z.boolean() })),
  text: z.string(),
})
const leadHandoverNoticeSchema = z.object({ kind: z.literal("lead-handover"), title: z.string(), text: z.string() })

type LeadNotice = z.infer<typeof leadAnswerNoticeSchema> | z.infer<typeof leadHandoverNoticeSchema>

const codemodeStateSchema = z.enum(["completed", "error", "cancelled"])

const codemodeNoticeSchema = z.object({
  kind: z.literal("codemode"),
  jobID: z.string().min(1),
  state: codemodeStateSchema,
  output: z.string(),
  exitCode: z.number().optional(),
  signal: z.string().min(1).optional(),
  shell: z.object({
    output: z.string(),
    killed: z.string().min(1).optional(),
    fullOutputPath: z.string().min(1).optional(),
    tail: z.string().optional(),
  }).optional(),
  text: z.string(),
})

export type CodemodeNotice = z.infer<typeof codemodeNoticeSchema>

const videoWakeSchema = z.object({
  source: z.literal("generate_video"),
  jobID: z.string().regex(/^video_[a-zA-Z0-9_-]+$/),
  state: codemodeStateSchema,
  path: z.string().min(1).optional(),
})

const videoNoticeSchema = videoWakeSchema.omit({ source: true }).extend({
  kind: z.literal("video"),
  sessionID: z.string(),
  messageID: z.string(),
  text: z.string(),
})

export type VideoNotice = z.infer<typeof videoNoticeSchema>

export type { HookNotice }

const stopSummarySchema = z.object({
  sessionID: z.string(), at: z.number(), count: z.number().int().positive(),
  status: z.enum(["ok", "warning", "error"]), unsupported: z.boolean(),
  outcomes: z.array(z.unknown()).optional(),
})

export function readStopSummary(value: Metadata[string] | undefined, sessionID: string, answeredAt: number | undefined) {
  if (!value || !answeredAt) return undefined
  const parsed = stopSummarySchema.safeParse(value)
  if (!parsed.success || parsed.data.sessionID !== sessionID || parsed.data.at < answeredAt) return undefined
  return parsed.data
}

export function savedVideoPaths(notice: VideoNotice): string[] {
  const saved = /Saved (?:video|(\d+) videos): (.+)\.$/m.exec(notice.text)
  if (!saved) return notice.path ? [notice.path] : []
  if (!saved[1]) return [saved[2]]
  const paths = saved[2].split(", ")
  return paths.length === Number(saved[1]) ? paths : []
}

export type SessionNotice =
  | { kind: "plugin"; label: string; text: string }
  | { kind: "restart"; text: string }
  | { kind: "command-failed"; command: string; text: string }
  | { kind: "moved"; folder: string | null; text: string }
  | PullRequestNotice
  | ExtensionWaitNotice
  | PageAnswerNotice
  | LeadNotice
  | CodemodeNotice
  | VideoNotice
  | HookNotice

const HIDDEN_DESCRIPTIONS = new Set(["ACP embedded context"])

const restartSchema = z.object({ notice: z.literal("restart") })
const instructionsLoadedSchema = z.object({ instruction: z.object({ paths: z.array(z.string()) }) })
const failedCommandSchema = z.object({ source: z.literal("shell"), state: z.literal("error") })

const instructionsUpdatedSchema = z.object({ notice: z.literal("instructions"), instructionSources: z.array(z.string()) })
const ENVIRONMENT_SOURCE = "core/environment"
const WORKING_DIRECTORY_LINE = /^\s*Working directory: (.+)$/m

const readMove = (message: Extract<Message, { role: "system" }>): SessionNotice | undefined => {
  const parsed = instructionsUpdatedSchema.safeParse(message.metadata ?? {})
  if (!parsed.success || !parsed.data.instructionSources.includes(ENVIRONMENT_SOURCE)) return undefined
  const folder = message.text.match(WORKING_DIRECTORY_LINE)?.[1]?.trim() || null
  return { kind: "moved", folder, text: message.text }
}

const pullRequestWakeSchema = pullRequestNoticeSchema.pick({ url: true, events: true, queueRemovalReason: true }).extend({
  source: z.literal("openchamber-pr-watch"),
  failedChecks: z.array(z.string()).default([]),
  authors: z.array(z.string()).default([]),
})
const PULL_REQUEST_NUMBER = /^\s*<openchamber-pull-request\b[^>]*\bnumber="(\d+)"/

const readPullRequestWake = (text: string, metadata: Metadata): PullRequestNotice | undefined => {
  const parsed = pullRequestWakeSchema.safeParse(metadata)
  const number = text.match(PULL_REQUEST_NUMBER)?.[1]
  if (!parsed.success || !number) return undefined
  const { url, events, failedChecks, authors, queueRemovalReason } = parsed.data
  const notice: PullRequestNotice = { kind: "pull-request", url, number: Number(number), events, failedChecks, authors, text }
  if (queueRemovalReason) notice.queueRemovalReason = queueRemovalReason
  return notice
}

const extensionWaitWakeSchema = extensionWaitNoticeSchema.pick({ subject: true, outcome: true, summary: true }).extend({
  source: z.literal("openchamber-wait"),
  extension: z.string().nullable().optional().catch(undefined),
  type: z.string().optional().catch(undefined),
  minutes: z.number().optional().catch(undefined),
})

const readExtensionWaitWake = (text: string, metadata: Metadata): ExtensionWaitNotice | undefined => {
  const parsed = extensionWaitWakeSchema.safeParse(metadata)
  if (!parsed.success) return undefined
  const { subject, outcome, summary, extension, type, minutes } = parsed.data
  if (extension === null && minutes !== undefined) {
    if (type === "timer") return { kind: "extension-wait", subject, outcome, summary, timerMinutes: minutes, text }
    if (type === "script") return { kind: "extension-wait", subject, outcome, summary, scriptMinutes: minutes, text }
  }
  return { kind: "extension-wait", subject, outcome, summary, text }
}

const pageAnswerWakeSchema = z.object({
  source: z.literal("openchamber-page-answer"),
  title: z.string(),
  outcome: pageAnswerOutcomeSchema,
})
const findPageAnswerFieldsLine = (text: string) => text.split("\n").find((line) => line.startsWith("{") && line.endsWith("}"))
const pageAnswerFieldsSchema = z.object({
  page: z.string().catch(""),
  summary: z.string().catch(""),
  data: z.json().optional().catch(undefined),
  errors: z.array(z.string()).catch([]),
})

const readPageAnswerFields = (text: string) => {
  const line = findPageAnswerFieldsLine(text)
  if (!line) return pageAnswerFieldsSchema.parse({})
  try {
    return pageAnswerFieldsSchema.parse(JSON.parse(line))
  } catch {
    return pageAnswerFieldsSchema.parse({})
  }
}

const readPageAnswerWake = (text: string, metadata: Metadata): PageAnswerNotice | undefined => {
  const parsed = pageAnswerWakeSchema.safeParse(metadata)
  if (!parsed.success) return undefined
  const { title, outcome } = parsed.data
  const fields = readPageAnswerFields(text)
  const summary = outcome === "answered" ? fields.summary.replace(/\s+/g, " ").trim() : ""
  const details = outcome === "answered"
    ? (fields.data === undefined || fields.data === null ? fields.summary : `\`\`\`json\n${JSON.stringify(fields.data, null, 2)}\n\`\`\``)
    : outcome === "ui-not-drawn" ? fields.errors.map((error) => `- ${error}`).join("\n") : ""
  return { kind: "page-answer", title, outcome, summary, details, text }
}

const leadReplyMetadataSchema = z.object({ [LEAD_ANSWER_METADATA_KEY]: leadReplySchema })
const leadHandoverMetadataSchema = z.object({ source: z.literal("openchamber-lead-handover"), title: z.string() })

const readLeadNotice = (text: string, metadata: Metadata): LeadNotice | undefined => {
  const reply = leadReplyMetadataSchema.safeParse(metadata).data?.[LEAD_ANSWER_METADATA_KEY]
  if (reply) {
    const answers = reply.answers.map(({ question, answer, note }) => {
      const entry: z.infer<typeof leadAnswerNoticeSchema>["answers"][number] = { question }
      if (answer) entry.answer = answer
      if (note) entry.note = note
      return entry
    })
    return { kind: "lead-answer", answers, suggestions: reply.suggestions, text }
  }
  const handover = leadHandoverMetadataSchema.safeParse(metadata).data
  return handover ? { kind: "lead-handover", title: handover.title, text } : undefined
}

const codemodeWakeSchema = z.object({
  source: z.literal("codemode"),
  jobID: z.string().min(1),
  state: codemodeStateSchema,
})

const codemodeShellResultSchema = z.strictObject({
  shellID: z.string().optional(),
  exitCode: z.number().int().nullable().optional(),
  signal: z.string().optional(),
  killed: z.string().optional(),
  fullOutputPath: z.string().optional(),
  pid: z.number().optional(),
  wallTimeSeconds: z.number().optional(),
  output: z.string(),
})

const codemodeJsonObjectSchema = z.record(z.string(), z.json())
const codemodeJsonArraySchema = z.array(z.json())
const codemodeExitCodeFieldSchema = z.object({ exitCode: z.number().int() })
const codemodeMultilineOutputFieldSchema = z.object({ output: z.string().refine((value) => value.includes("\n")) })

const trimEdgeNewlines = (value: string): string => value.replace(/^(?:\r?\n)+|(?:\r?\n)+$/g, "")

export const fencedBlock = (content: string, language: "text" | "json"): string => {
  const longestRun = content.match(/`+/g)?.reduce((max, run) => Math.max(max, run.length), 0) ?? 0
  const fence = "`".repeat(Math.max(3, longestRun + 1))
  return `${fence}${language}\n${content}\n${fence}`
}

const parseJsonPayload = (raw: string) => {
  try {
    const value = z.json().safeParse(JSON.parse(raw))
    return value.success ? value.data : undefined
  } catch {
    return undefined
  }
}

const parseLeadingJson = (body: string) => {
  const trimmed = body.trim()
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return undefined
  const whole = parseJsonPayload(trimmed)
  if (whole !== undefined) return { value: whole, tail: "" }
  const newline = trimmed.indexOf("\n")
  if (newline === -1) return undefined
  const head = parseJsonPayload(trimmed.slice(0, newline).trimEnd())
  if (head === undefined) return undefined
  return { value: head, tail: trimmed.slice(newline + 1).trim() }
}

const buildCodemodeNotice = (
  base: { jobID: string; state: z.infer<typeof codemodeStateSchema>; text: string },
  output: string,
  details?: { exitCode?: number; signal?: string; shell?: CodemodeNotice["shell"] },
): CodemodeNotice => {
  const notice: CodemodeNotice = { kind: "codemode", jobID: base.jobID, state: base.state, output, text: base.text }
  if (details?.exitCode !== undefined) notice.exitCode = details.exitCode
  if (details?.signal) notice.signal = details.signal
  if (details?.shell) notice.shell = details.shell
  return notice
}

const readCodemodeWake = (text: string, metadata: Metadata): CodemodeNotice | undefined => {
  const parsedMeta = codemodeWakeSchema.safeParse(metadata)
  if (!parsedMeta.success) return undefined
  const base = { jobID: parsedMeta.data.jobID, state: parsedMeta.data.state, text }
  const rawBody = unwrapBackgroundResult(text, "codemode") ?? text
  const parsed = parseLeadingJson(rawBody)

  if (parsed) {
    const shellResult = codemodeShellResultSchema.safeParse(parsed.value)
    if (shellResult.success && (
      shellResult.data.exitCode !== undefined
      || shellResult.data.wallTimeSeconds !== undefined
      || shellResult.data.signal !== undefined
      || shellResult.data.killed !== undefined
    )) {
      const data = shellResult.data
      const shell: NonNullable<CodemodeNotice["shell"]> = { output: trimEdgeNewlines(data.output) }
      if (data.killed) shell.killed = data.killed
      if (data.fullOutputPath) shell.fullOutputPath = data.fullOutputPath
      if (parsed.tail) shell.tail = parsed.tail
      return buildCodemodeNotice(base, "", {
        exitCode: data.exitCode ?? undefined,
        signal: data.signal || undefined,
        shell,
      })
    }

    const objectResult = codemodeJsonObjectSchema.safeParse(parsed.value)
    if (objectResult.success) {
      const record = objectResult.data
      const exitParsed = codemodeExitCodeFieldSchema.safeParse(record)
      const exitCode = exitParsed.success ? exitParsed.data.exitCode : undefined
      const multilineOutput = codemodeMultilineOutputFieldSchema.safeParse(record)
      if (multilineOutput.success) {
        const rest = Object.fromEntries(Object.entries(record).filter(([key]) => key !== "output"))
        const blocks: string[] = []
        if (Object.keys(rest).length > 0) blocks.push(fencedBlock(JSON.stringify(rest, null, 2), "json"))
        const bodyText = trimEdgeNewlines(multilineOutput.data.output)
        if (bodyText) blocks.push(fencedBlock(bodyText, "text"))
        if (parsed.tail) blocks.push(fencedBlock(parsed.tail, "text"))
        return buildCodemodeNotice(base, blocks.join("\n\n"), { exitCode })
      }
      const blocks = [fencedBlock(JSON.stringify(record, null, 2), "json")]
      if (parsed.tail) blocks.push(fencedBlock(parsed.tail, "text"))
      return buildCodemodeNotice(base, blocks.join("\n\n"), { exitCode })
    }

    const arrayResult = codemodeJsonArraySchema.safeParse(parsed.value)
    if (arrayResult.success) {
      const blocks = [fencedBlock(JSON.stringify(arrayResult.data, null, 2), "json")]
      if (parsed.tail) blocks.push(fencedBlock(parsed.tail, "text"))
      return buildCodemodeNotice(base, blocks.join("\n\n"))
    }
  }

  const plain = trimEdgeNewlines(rawBody)
  return buildCodemodeNotice(base, plain ? fencedBlock(plain, "text") : "")
}

export function readSessionNotice(message: Message): SessionNotice | undefined {
  if (message.role === "system") return readMove(message)
  if (message.role !== "synthetic") return undefined
  if (message.metadata?.source === "generate_video") {
    const video = videoWakeSchema.safeParse(message.metadata)
    if (video.success) {
      const { jobID, state, path } = video.data
      const text = unwrapBackgroundResult(message.text, "video") ?? message.text
      const notice: VideoNotice = { kind: "video", jobID, state, sessionID: message.sessionID, messageID: message.id, text }
      if (path) notice.path = path
      return notice
    }
  }
  const lead = readLeadNotice(message.text, message.metadata ?? {})
  if (lead) return lead
  const hook = readHookNotice(message.metadata ?? {})
  if (hook) return hook
  const description = message.description?.trim()
  if (!description) return undefined
  const metadata = message.metadata ?? {}
  if (readContextPart({ type: "text", metadata: message.metadata })) return undefined
  if (readSubagentRun(message) || readDispatchedSessionResult(message) || readWorkflowReport(message) || readShareAnswer(message)) return undefined
  if (readShellCompletion(message) || readShellCancellation(message) || isSubagentCancellationNote(message)) return undefined
  if (HIDDEN_DESCRIPTIONS.has(description) || instructionsLoadedSchema.safeParse(metadata).success) return undefined
  const text = message.text
  if (restartSchema.safeParse(metadata).success) return { kind: "restart", text }
  if (failedCommandSchema.safeParse(metadata).success) return { kind: "command-failed", command: description, text }
  return readPullRequestWake(text, metadata)
    ?? readExtensionWaitWake(text, metadata)
    ?? readPageAnswerWake(text, metadata)
    ?? readCodemodeWake(text, metadata)
    ?? { kind: "plugin", label: description, text }
}


const SESSION_NOTICE_TOOL = "openchamber-session-notice"

const SESSION_REPORT_TOOL = "openchamber-session-report"

const NOTICE_METADATA_KEY = "openchamberSessionNotice"

const noticeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("plugin"), label: z.string(), text: z.string() }),
  z.object({ kind: z.literal("restart"), text: z.string() }),
  z.object({ kind: z.literal("command-failed"), command: z.string(), text: z.string() }),
  z.object({ kind: z.literal("moved"), folder: z.string().nullable(), text: z.string() }),
  pullRequestNoticeSchema,
  extensionWaitNoticeSchema,
  pageAnswerNoticeSchema,
  leadAnswerNoticeSchema,
  leadHandoverNoticeSchema,
  codemodeNoticeSchema,
  videoNoticeSchema,
  hookNoticeSchema,
])

const noticePartMetadataSchema = z.object({ [NOTICE_METADATA_KEY]: noticeSchema })

export type SessionNoticePlacement = "before" | "after"

const PLACEMENT_METADATA_KEY = "openchamberSessionNoticePlacement"

const placementMetadataSchema = z.object({ [PLACEMENT_METADATA_KEY]: z.enum(["before", "after"]) })

export function sessionNoticePart(
  message: Message,
  notice: SessionNotice,
  ownerMessageID: string,
  placement: SessionNoticePlacement,
): ToolPart {
  const created = message.time.created
  return {
    id: `notice:${message.id}`,
    sessionID: message.sessionID,
    messageID: ownerMessageID,
    type: "tool",
    callID: message.id,
    tool: SESSION_NOTICE_TOOL,
    state: {
      status: "completed",
      input: {},
      output: notice.text,
      metadata: { [NOTICE_METADATA_KEY]: notice, [PLACEMENT_METADATA_KEY]: placement } satisfies Metadata,
      time: { start: created, end: created },
    },
  }
}

export function readSessionNoticePart(part: ToolPart): SessionNotice | undefined {
  if (part.tool !== SESSION_NOTICE_TOOL || part.state.status !== "completed") return undefined
  const parsed = noticePartMetadataSchema.safeParse(part.state.metadata ?? {})
  return parsed.success ? parsed.data[NOTICE_METADATA_KEY] : undefined
}

const reportByPart = new WeakMap<Part, Message>()

export function sessionReportPart(report: Message, ownerMessageID: string, placement: SessionNoticePlacement): ToolPart {
  const created = report.time.created
  const part: ToolPart = {
    id: `report:${report.id}`,
    sessionID: report.sessionID,
    messageID: ownerMessageID,
    type: "tool",
    callID: report.id,
    tool: SESSION_REPORT_TOOL,
    state: {
      status: "completed",
      input: {},
      output: "",
      metadata: { [PLACEMENT_METADATA_KEY]: placement } satisfies Metadata,
      time: { start: created, end: created },
    },
  }
  reportByPart.set(part, report)
  return part
}

export const readSessionReportPart = (part: Part): Message | undefined => reportByPart.get(part)

export const isSessionNoticePart = (part: Part): boolean =>
  part.type === "tool" && (part.tool === SESSION_NOTICE_TOOL || part.tool === SESSION_REPORT_TOOL)

export function sessionNoticePlacement(part: Part): SessionNoticePlacement | undefined {
  if (!isSessionNoticePart(part) || part.type !== "tool" || part.state.status !== "completed") return undefined
  const parsed = placementMetadataSchema.safeParse(part.state.metadata ?? {})
  return parsed.success ? parsed.data[PLACEMENT_METADATA_KEY] : undefined
}
