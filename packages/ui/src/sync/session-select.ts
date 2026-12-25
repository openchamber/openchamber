import { useEffect, useSyncExternalStore } from "react"
import { captureRuntimeInstance } from "@/lib/runtime-switch"
import { onNextPaint } from "@/lib/timing/onNextPaint"
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import { useGlobalSessionStatusStore } from "./global-session-status"
import { useSessionUIStore } from "./session-ui-store"
import { isSessionUnread } from "./session-unread"

type Press = { id: string; openedFrom: string | null }

let press: Press | null = null
let previewId: string | null = null
let catchesUp = false
const readyTranscripts = new Set<string>()
let cancelOpening: (() => void) | null = null
const listeners = new Set<() => void>()

const notifyPress = () => {
  for (const listener of listeners) listener()
}

const setPress = (next: Press | null) => {
  if (press === next) return
  press = next
  notifyPress()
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

export const useCaughtUpSession = <T extends string | boolean | null>(select: (sessionId: string | null) => T): T => (
  useSelected(() => (catchesUp ? getPreviewedSessionId() : null), select)
)

export const useReadyTranscript = (id: string, showable: boolean): void => {
  useEffect(() => {
    if (!showable) return
    readyTranscripts.add(id)
    return () => { readyTranscripts.delete(id) }
  }, [id, showable])
}

const getEarlySessionId = (): string | null => {
  const id = getPreviewedSessionId()
  return id !== null && readyTranscripts.has(id) ? id : null
}

export const useEarlySession = <T extends string | boolean | null>(select: (sessionId: string | null) => T): T => useSelected(getEarlySessionId, select)

export const readShownSessionId = (columnSessionId: string | null, pinned: boolean): string | null => (
  (pinned || columnSessionId === null ? null : getEarlySessionId()) ?? columnSessionId
)

export type TranscriptVersion = { readonly updated: number | undefined; readonly idle: number | undefined; readonly runningAt: number | null }

const LIVE_TEXT_AGE_MS = 3000
const retainedTranscripts = new Map<string, TranscriptVersion | null>()

export const retainTranscript = (id: string): (() => void) => {
  retainedTranscripts.set(id, null)
  return () => { retainedTranscripts.delete(id) }
}

export const readTranscriptVersion = (id: string): TranscriptVersion => {
  const time = useGlobalSessionsStore.getState().entityById.get(id)?.time
  return {
    updated: time?.updated,
    idle: time?.idle,
    runningAt: useGlobalSessionStatusStore.getState().activeSessionIds.has(id) ? performance.now() : null,
  }
}

export const recordTranscript = (id: string, version: TranscriptVersion | null): void => {
  if (retainedTranscripts.has(id)) retainedTranscripts.set(id, version)
}

export const isTranscriptCurrent = (id: string): boolean => {
  const shown = retainedTranscripts.get(id)
  if (!shown) return false
  const now = readTranscriptVersion(id)
  return shown.runningAt === null && now.runningAt === null && shown.updated === now.updated
}

const canShowAsIs = (id: string): boolean => {
  const shown = retainedTranscripts.get(id)
  if (!shown) return false
  if (shown.runningAt === null) return isTranscriptCurrent(id)
  const now = readTranscriptVersion(id)
  return now.runningAt !== null && now.idle === shown.idle && performance.now() - shown.runningAt < LIVE_TEXT_AGE_MS
}

useSessionUIStore.subscribe(({ currentSessionId }, previous) => {
  if (currentSessionId !== previewId && currentSessionId !== press?.openedFrom) previewId = null
  if (currentSessionId === previous.currentSessionId || !previous.currentSessionId) return
  const leftId = previous.currentSessionId
  const unread = isSessionUnread(useGlobalSessionsStore.getState().entityById.get(leftId))
  recordTranscript(leftId, unread ? null : readTranscriptVersion(leftId))
})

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
  previewId = canShowAsIs(id) ? id : null
  catchesUp = false
  setPress({ id, openedFrom: origin.currentSessionId })
  const open = () => {
    cancelOpening = null
    const state = useSessionUIStore.getState()
    const superseded = !isCurrentRuntime() || state.currentSessionId !== origin.currentSessionId || state.newSessionDraft.open !== origin.newSessionDraft.open
    if (!superseded) void state.setCurrentSession(id, directoryHint)
    setPress(null)
  }
  const afterPaint = (run: () => void) => {
    cancelOpening = onNextPaint(run)
  }
  if (previewId === id || !readyTranscripts.has(id)) {
    afterPaint(open)
    return
  }
  afterPaint(() => {
    previewId = id
    catchesUp = true
    notifyPress()
    afterPaint(open)
  })
}
