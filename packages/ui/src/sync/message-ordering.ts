import type { Message } from "@/lib/opencode/model"
import { findAnswer, holdAboveAnswer, isAwaitingDelivery, isPendingInboxMessage, isUnechoedOptimistic, queueUntilEcho } from "./optimistic"

export const findMessageIndex = (messages: readonly Message[], messageID: string): number => (
  messages.findIndex((message) => message.id === messageID)
)

export function previousMoveDirectory(messages: readonly Message[], index: number): string | undefined {
  if (index >= 0) {
    const existing = messages[index]
    return existing.role === "location-switched" ? existing.previous : undefined
  }
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]
    if (message.role === "location-switched") return message.directory
  }
}

type Compaction = Extract<Message, { role: "compaction" }>

const settlement = ({ status, reason, summary, model, cost, tokens, error }: Compaction) => JSON.stringify([
  status, reason, summary, model?.providerID, model?.id, model?.variant, cost,
  tokens?.input, tokens?.output, tokens?.reasoning, tokens?.cache.read, tokens?.cache.write,
  error?.type, error?.message, error?.status,
])

export const findSettledCompactionTwin = (
  settled: Message,
  candidates: readonly Message[],
  rest: readonly Message[] = [],
): Message | undefined => {
  if (settled.role !== "compaction" || settled.status === "running") return undefined
  const key = settlement(settled)
  const until = settled.time.created
  const between = (started: number) => ({ time }: Message) => time.created > started && time.created < until
  return candidates.find((candidate) => {
    if (candidate.role !== "compaction" || settlement(candidate) !== key) return false
    if (settled.status === "completed") return true
    const started = candidate.time.created
    return started <= until && !candidates.some(between(started)) && !rest.some(between(started))
  })
}

export const insertMessageInEventOrder = <T extends Message>(messages: T[], message: T): number => {
  let prompt = -1
  if (message.role === "synthetic" && !message.pending) {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role !== "user" || messages[i].time.created !== message.time.created) continue
      prompt = i
      break
    }
  }
  let index = prompt < 0 ? messages.length : prompt
  if (index > 0 && isAwaitingDelivery(messages[index - 1])) queueUntilEcho(message)
  if (prompt < 0 && !isAwaitingDelivery(message)) while (index > 0 && isAwaitingDelivery(messages[index - 1])) index -= 1
  messages.splice(index, 0, message)
  return index
}

const insertMessageAboveWaiting = <T extends Message>(messages: T[], message: T): void => {
  let index = messages.length
  while (index > 0 && isAwaitingDelivery(messages[index - 1])) index -= 1
  messages.splice(index, 0, message)
}

export const replaceMessageInEventOrder = <T extends Message>(messages: T[], index: number, message: T): void => {
  const existing = messages[index]
  const next = messages[index + 1]
  if (message.role === "synthetic" && next && (message.pending || !isAwaitingDelivery(next))
    && messages.slice(index + 1).every(isUnechoedOptimistic)) {
    messages[index] = message
    return
  }
  const answer = findAnswer(messages, index)
  messages.splice(index, 1)
  if (answer >= 0) messages.splice(answer - 1, 0, holdAboveAnswer(message))
  else if (existing.time.created !== message.time.created) insertMessageInEventOrder(messages, message)
  else if (isPendingInboxMessage(existing) && !isPendingInboxMessage(message)) insertMessageAboveWaiting(messages, message)
  else messages.splice(index, 0, message)
}

export const messagesBefore = <T extends Message>(messages: readonly T[], messageID?: string): T[] => {
  if (!messageID) return messages as T[]
  const index = findMessageIndex(messages, messageID)
  return index < 0 ? messages as T[] : messages.slice(0, index)
}

export const messagesFrom = <T extends Message>(messages: readonly T[], messageID?: string): T[] => {
  if (!messageID) return []
  const index = findMessageIndex(messages, messageID)
  return index < 0 ? [] : messages.slice(index)
}
