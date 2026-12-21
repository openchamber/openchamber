import type { SyncEvent } from "@/lib/opencode/events"

export function coalesceKey(event: SyncEvent): string | undefined {
  switch (event.type) {
    case "session.status":
      return `session.status:${event.properties.sessionID}`
    case "session.patched":
      return `session.patched:${event.properties.sessionID}`
    case "message.patched":
      return `message.patched:${event.properties.sessionID}:${event.properties.messageID}`
    case "message.part.delta":
      return `message.part.delta:${event.properties.messageID}:${event.properties.partID}:${event.properties.field}`
    case "vcs.branch.updated":
      return "vcs.branch.updated"
    default:
      return undefined
  }
}

export function mergeCoalesced(previous: SyncEvent, next: SyncEvent): SyncEvent {
  if (previous.type === "session.status" && next.type === "session.status") {
    const turnStart = next.properties.turnStart ?? previous.properties.turnStart
    return turnStart && next.properties.status.type !== "idle"
      ? { ...next, properties: { ...next.properties, turnStart } }
      : next
  }
  if (previous.type === "message.part.delta" && next.type === "message.part.delta") {
    return { ...next, properties: { ...next.properties, delta: previous.properties.delta + next.properties.delta } }
  }
  if (previous.type === "session.patched" && next.type === "session.patched") {
    const time = previous.properties.patch.time || next.properties.patch.time
      ? { time: { ...previous.properties.patch.time, ...next.properties.patch.time } }
      : {}
    return { ...next, properties: { ...next.properties, patch: { ...previous.properties.patch, ...next.properties.patch, ...time } } }
  }
  if (previous.type === "message.patched" && next.type === "message.patched") {
    const time = previous.properties.patch.time || next.properties.patch.time
      ? { time: { ...previous.properties.patch.time, ...next.properties.patch.time } }
      : {}
    return { ...next, properties: { ...next.properties, patch: { ...previous.properties.patch, ...next.properties.patch, ...time } } }
  }
  return next
}
