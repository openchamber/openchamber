import { afterDelay } from "@/lib/timing/afterDelay"
import { onNextFrame } from "@/lib/timing/onNextFrame"

export type FlushUrgency = "frame" | "window" | "background"

const WINDOW_MS = 100
const BACKPRESSURE_WINDOW_MS = 200
export const BACKGROUND_WINDOW_MS = 500

export function createEventFlushClock(flush: () => void) {
  let cancelDeadline: (() => void) | undefined
  let cancelFrame: (() => void) | undefined
  let deadlineIsBackground = false
  let last = 0
  return {
    schedule(urgency: FlushUrgency, backpressure: boolean) {
      if (urgency === "window" || backpressure) {
        cancelFrame?.()
        cancelFrame = undefined
      }
      if (cancelDeadline) {
        if (!deadlineIsBackground || urgency === "background") return
        cancelDeadline()
      }
      if (urgency === "frame" && !backpressure && typeof globalThis.window?.requestAnimationFrame === "function"
        && globalThis.document?.visibilityState !== "hidden") {
        cancelFrame = onNextFrame(flush)
      }
      deadlineIsBackground = urgency === "background"
      const interval = deadlineIsBackground ? BACKGROUND_WINDOW_MS : backpressure ? BACKPRESSURE_WINDOW_MS : WINDOW_MS
      cancelDeadline = afterDelay(Math.max(0, interval - (Date.now() - last)), flush)
    },
    flushed() {
      cancelDeadline?.()
      cancelFrame?.()
      cancelDeadline = cancelFrame = undefined
      last = Date.now()
    },
  }
}
