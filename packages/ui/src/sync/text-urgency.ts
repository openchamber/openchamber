import type { SyncEvent } from "@/lib/opencode/events"
import type { createEventFlushClock, FlushUrgency } from "./event-flush-clock"
import { onSessionTextShown } from "./session-message-subscribers"

type IsTextShown = (directory: string, sessionID: string) => boolean

type WaitingEvents = { queue: readonly SyncEvent[]; clock: Pick<ReturnType<typeof createEventFlushClock>, "showNextFrame"> }

export const urgencyOf = (isTextShown: IsTextShown, directory: string, event: SyncEvent): FlushUrgency => {
  if (event.type !== "message.part.delta") return "window"
  const namesFileInSidebar = event.properties.field === "raw"
  return namesFileInSidebar || isTextShown(directory, event.properties.sessionID) ? "frame" : "background"
}

export const publishTextOnceShown = (directories: ReadonlyMap<string, WaitingEvents>, isTextShown: IsTextShown): (() => void) => (
  onSessionTextShown(() => {
    for (const [directory, { queue, clock }] of directories) {
      if (queue.some((event) => urgencyOf(isTextShown, directory, event) === "frame")) clock.showNextFrame()
    }
  })
)
