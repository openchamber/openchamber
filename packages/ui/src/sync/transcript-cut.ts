import { isFinalToolStatus, type Message, type Part } from "@/lib/opencode/model"
import { readShellCompletion } from "@/lib/opencode/background-shell"
import { readSubagentRun } from "@/lib/opencode/subagent-run"
import { readDispatchedSessionResult } from "@/lib/opencode/dispatched-session"
import { readWorkflowReport } from "@/lib/workflows/report"
import { readShareAnswer } from "@/lib/share-pages/answer"
import { isOpencodeNotFound, opencodeClient } from "@/lib/opencode/client"
import { findMessagePageItem } from "@/lib/opencode/messagePaging"

export async function forkAtTranscriptCut(
  sessionID: string,
  before: string | undefined,
  directory: string | null | undefined,
  isCurrent: () => boolean,
) {
  const fork = () => {
    if (!isCurrent()) throw new Error("runtime changed")
    return opencodeClient.forkSession(sessionID, { before, directory })
  }
  try {
    return await fork()
  } catch (error) {
    if (!before || !isOpencodeNotFound(error)) throw error
    return fork()
  }
}

const TURN_BOUNDARY_ROLES = new Set<Message["role"]>(["user", "compaction", "shell"])

const isTurnBoundary = (message: Message): boolean =>
  TURN_BOUNDARY_ROLES.has(message.role)
  || readSubagentRun(message) !== undefined
  || readShellCompletion(message) !== undefined
  || readDispatchedSessionResult(message) !== undefined
  || readWorkflowReport(message) !== undefined
  || readShareAnswer(message) !== undefined

export function transcriptCutForMessage(messages: readonly Message[], messageID: string, includeContext = false): string {
  const index = messages.findIndex((message) => message.id === messageID)
  if (!includeContext && messages[index]?.role !== "user") return messageID
  let first = index
  while (first > 0 && messages[first - 1].role === "synthetic") first -= 1
  return first >= 0 ? messages[first].id : messageID
}

export function transcriptCutAfterMessage(messages: readonly Message[], messageID: string, queued = false): string | undefined {
  const index = messages.findIndex((message) => message.id === messageID)
  if (index < 0) throw new Error("Fork source message is not loaded")
  const boundary = messages.slice(index + 1).find(isTurnBoundary)
  return boundary ? transcriptCutForMessage(messages, boundary.id, queued) : undefined
}

type TurnState = "running" | "ended" | "unknown"

function completedTurnMatcher(turn: TurnState) {
  let hasBoundary = false
  let hasIdle = false
  let next: Message | undefined
  return (message: Message, parts?: readonly Part[]): "answer" | "needs-idle" | undefined => {
    if (message.role !== "assistant") {
      hasBoundary ||= isTurnBoundary(message)
      hasIdle ||= message.role === "idle"
      next = message
      return
    }
    const closesTurn = hasBoundary && message.finish !== "tool-calls"
    const matches = message.time.completed !== undefined && (turn === "ended"
      || closesTurn
      || (turn === "unknown" && (hasIdle || (message.finish !== "tool-calls" && message.finish !== "length"))))
    const needsIdle = turn !== "ended" && message.finish === "length" && !hasIdle
      && (parts === undefined || next?.role !== "user" || (message.time.streamed !== undefined
        && parts.some((part) => part.type === "tool" && part.executed !== true && isFinalToolStatus(part.state.status))))
    hasBoundary = false
    hasIdle = false
    next = undefined
    if (!matches) return
    return needsIdle ? "needs-idle" : "answer"
  }
}

function findLastCompletedTurnMessageId(messages: readonly Message[], turnRunning: boolean): string | null {
  const matches = completedTurnMatcher(turnRunning ? "running" : "ended")
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const match = matches(messages[index])
    if (match) return match === "answer" ? messages[index].id : null
  }
  return null
}

export class NothingToForkError extends Error {
  constructor() {
    super("No completed turn to fork from")
    this.name = "NothingToForkError"
  }
}

export async function lastCompletedTurnCut(
  sessionId: string,
  directory: string | undefined,
  messages: readonly Message[],
  turnRunning: boolean,
  isCurrent: () => boolean,
  queued: boolean,
) {
  const localAnswer = findLastCompletedTurnMessageId(messages, turnRunning)
  const cut = localAnswer
    ? { before: transcriptCutAfterMessage(messages, localAnswer, queued), head: messages.at(-1)?.id ?? localAnswer, answer: localAnswer }
    : await readTurnCut(sessionId, directory, turnRunning, isCurrent, queued)
  return async () => {
    if (cut.before !== undefined) return cut.before
    if (queued) return (await readTurnCut(sessionId, directory, turnRunning, isCurrent, queued, cut)).before
    return localAnswer ? undefined : readFirstRecordAfter(sessionId, cut.head, directory, isCurrent)
  }
}

async function readTurnCut(
  sessionId: string,
  directory: string | undefined,
  turnRunning: boolean,
  isCurrent: () => boolean,
  queued: boolean,
  target?: { head: string; answer: string },
) {
  const match = completedTurnMatcher(turnRunning ? "running" : "unknown")
  let head: string | undefined
  let before: string | undefined
  let foundHead = false
  let extendsOverContext = target !== undefined
  const answer = await findMessagePageItem(sessionId, ({ info, parts }) => {
    head ??= info.id
    if (target) {
      foundHead ||= info.id === target.head
      if (info.id === target.answer) return true
    } else if (match(info, parts) === "answer") return true
    if (isTurnBoundary(info)) {
      before = info.id
      extendsOverContext = queued || info.role === "user"
    } else if (extendsOverContext && info.role === "synthetic") {
      before = info.id
    } else {
      extendsOverContext = false
    }
    return false
  }, { order: "desc", requireComplete: true, isCurrent }, directory)
  if (target && (!foundHead || !answer)) throw new Error("Session history changed while /fork read it")
  if (!answer) throw new NothingToForkError()
  return { before, head: head ?? answer.info.id, answer: answer.info.id }
}

async function readFirstRecordAfter(
  sessionId: string,
  head: string,
  directory: string | undefined,
  isCurrent: () => boolean,
): Promise<string | undefined> {
  let after: string | undefined
  const found = await findMessagePageItem(sessionId, ({ info }) => {
    if (info.id === head) return true
    after = info.id
    return false
  }, { order: "desc", requireComplete: true, isCurrent }, directory)
  if (!found) throw new Error("Session history changed while /fork read it")
  return after
}
