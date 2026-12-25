import { useSyncExternalStore } from "react"
import { captureRuntimeInstance } from "@/lib/runtime-switch"
import { onNextFrame } from "@/lib/timing/onNextFrame"
import { runNextTask } from "@/lib/timing/runNextTask"
import { useSessionUIStore } from "./session-ui-store"

type Press = { id: string; openedFrom: string | null }

let press: Press | null = null
let cancelOpening: (() => void) | null = null
const listeners = new Set<() => void>()

const setPress = (next: Press | null) => {
  if (press === next) return
  press = next
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  const stopStore = useSessionUIStore.subscribe(listener)
  return () => {
    listeners.delete(listener)
    stopStore()
  }
}

export const getHighlightedSessionId = (): string | null => {
  const { currentSessionId } = useSessionUIStore.getState()
  return press && press.openedFrom === currentSessionId ? press.id : currentSessionId
}

export const useHighlightedSession = <T extends string | boolean | null>(select: (sessionId: string | null) => T): T => {
  const read = () => select(getHighlightedSessionId())
  return useSyncExternalStore(subscribe, read, read)
}

export const selectSession = (id: string, directoryHint: string | null): void => {
  cancelOpening?.()
  cancelOpening = null
  const origin = useSessionUIStore.getState()
  if (id === origin.currentSessionId || document.visibilityState !== "visible") {
    setPress(null)
    if (id !== origin.currentSessionId) void origin.setCurrentSession(id, directoryHint)
    return
  }
  const isCurrentRuntime = captureRuntimeInstance()
  setPress({ id, openedFrom: origin.currentSessionId })
  const open = () => {
    cancelOpening = null
    const state = useSessionUIStore.getState()
    const superseded = !isCurrentRuntime() || state.currentSessionId !== origin.currentSessionId || state.newSessionDraft.open !== origin.newSessionDraft.open
    if (!superseded) void state.setCurrentSession(id, directoryHint)
    setPress(null)
  }
  cancelOpening = onNextFrame(() => { cancelOpening = runNextTask(open) })
}
