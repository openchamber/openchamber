import { useSyncExternalStore } from "react"
import { captureRuntimeInstance } from "@/lib/runtime-switch"
import { onNextFrame } from "@/lib/timing/onNextFrame"
import { runNextTask } from "@/lib/timing/runNextTask"
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import { useGlobalSessionStatusStore } from "./global-session-status"
import { useSessionUIStore } from "./session-ui-store"
import { isSessionUnread } from "./session-unread"

type Press = { id: string; openedFrom: string | null }

let press: Press | null = null
let previewId: string | null = null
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

const useSelected = <T extends string | boolean | null>(getSessionId: () => string | null, select: (sessionId: string | null) => T): T => {
  const read = () => select(getSessionId())
  return useSyncExternalStore(subscribe, read, read)
}

export const useHighlightedSession = <T extends string | boolean | null>(select: (sessionId: string | null) => T): T => useSelected(getHighlightedSessionId, select)

export const getPreviewedSessionId = (): string | null => (previewId === getHighlightedSessionId() ? previewId : null)

export const usePreviewedSession = <T extends string | boolean | null>(select: (sessionId: string | null) => T): T => useSelected(getPreviewedSessionId, select)

const leftAtVersion = new Map<string, number | undefined>()
const versionOf = (id: string): number | undefined => useGlobalSessionsStore.getState().entityById.get(id)?.time.updated

useSessionUIStore.subscribe(({ currentSessionId }, previous) => {
  if (currentSessionId !== previewId && currentSessionId !== press?.openedFrom) previewId = null
  if (currentSessionId === previous.currentSessionId || !previous.currentSessionId) return
  const leftId = previous.currentSessionId
  if (useGlobalSessionStatusStore.getState().activeSessionIds.has(leftId)) leftAtVersion.delete(leftId)
  else leftAtVersion.set(leftId, versionOf(leftId))
})

const isUnchangedSinceLeft = (id: string): boolean => (
  leftAtVersion.has(id)
  && leftAtVersion.get(id) === versionOf(id)
  && !useGlobalSessionStatusStore.getState().activeSessionIds.has(id)
  && !isSessionUnread(useGlobalSessionsStore.getState().entityById.get(id))
)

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
  previewId = isUnchangedSinceLeft(id) ? id : null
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
