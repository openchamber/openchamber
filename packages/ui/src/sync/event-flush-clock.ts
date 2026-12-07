import { afterDelay } from "@/lib/timing/afterDelay"
import { onNextFrame } from "@/lib/timing/onNextFrame"

export function createEventFlushClock(flush: () => void) {
  let cancelDeadline: (() => void) | undefined
  let cancelFrame: (() => void) | undefined
  let last = 0
  return {
    schedule(delta: boolean, backpressure: boolean) {
      if (!delta || backpressure) {
        cancelFrame?.()
        cancelFrame = undefined
      }
      if (cancelDeadline) return
      if (delta && !backpressure && typeof globalThis.window?.requestAnimationFrame === "function"
        && globalThis.document?.visibilityState !== "hidden") {
        cancelFrame = onNextFrame(flush)
      }
      const interval = backpressure ? 200 : 100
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
