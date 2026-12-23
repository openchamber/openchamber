import React, { useRef, useCallback } from "react"
import { useStore } from "zustand"
import type { FormRequest, PermissionRequest } from "@/lib/opencode/model"
import { subscribeDirectoryPermission, subscribeDirectoryPermissions, subscribeDirectoryForms } from "./child-store"
import { deriveRecoveredQuestions, useRecoverableQuestionsStore, type RecoveredQuestion } from "./recoverable-questions"
import { useGlobalBlockingRequestsStore, type PendingBlockingRequests } from "./global-blocking-requests"
import { sessionReadDirectory } from "./session-read-directory"
import { getDirectoryState } from "./sync-refs"
import { normalizePath } from "@/lib/pathNormalization"
import { revealPanelQuestion } from "@/lib/workflows/panel"
import { revealRequest, revealWaitingPage } from "./request-reveal"
import type { State } from "./types"
import { computeSubtreeIds } from "./scoped-blocking-requests"
import { composerRequestReader, type ComposerBlockingRequests } from "./pending-descendant-requests"
import { useDirectoryStore } from "./directory-sync-hooks"
import { EMPTY_PERMISSION_REQUESTS, EMPTY_FORM_REQUESTS } from "./sync-empty-values"
import { useSyncRuntime } from "./sync-runtime-context"
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import { useGlobalSessionStatusStore } from "./global-session-status"

const ARCHIVED_IDLE_STATUS = { type: "idle" } as const

export function useSessionStatus(sessionID: string, directory?: string) {
  const store = useDirectoryStore(directory)
  const archived = useGlobalSessionsStore((state) => (
    sessionID ? state.entityById.get(sessionID)?.time?.archived !== undefined : false
  ))
  const getSnapshot = useCallback(() => {
    if (!sessionID) return undefined
    const live = store.getState().session_status?.[sessionID]
    if (live) return live
    if (!archived) return undefined
    const global = useGlobalSessionStatusStore.getState().statusById.get(sessionID)
    if (global && (!directory || normalizePath(global.directory) === normalizePath(directory))) return global.status
    return ARCHIVED_IDLE_STATUS
  }, [archived, directory, sessionID, store])
  const subscribe = useCallback((notify: () => void) => {
    if (!sessionID) return () => undefined
    const unsubscribeStore = store.subscribe((state, previous) => {
      if (state.session_status?.[sessionID] !== previous.session_status?.[sessionID]) notify()
    })
    const unsubscribeGlobal = useGlobalSessionStatusStore.subscribe((state, previous) => {
      if (state.statusById.get(sessionID) !== previous.statusById.get(sessionID)) notify()
    })
    return () => {
      unsubscribeStore()
      unsubscribeGlobal()
    }
  }, [sessionID, store])
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

export function useSessionStatusSnapshotReady(directory?: string, sessionID?: string): boolean {
  const store = useDirectoryStore(directory)
  const archived = useGlobalSessionsStore((state) => (
    sessionID ? state.entityById.get(sessionID)?.time?.archived !== undefined : false
  ))
  const getSnapshot = useCallback(() => {
    if (archived) return true
    const state = store.getState()
    return state.sessionStatusReady === true && (!sessionID || !state.sessionStatusInvalidated?.[sessionID])
  }, [archived, sessionID, store])
  const subscribe = useCallback((notify: () => void) => store.subscribe((state, previous) => {
    if (state.sessionStatusReady !== previous.sessionStatusReady
      || (sessionID && state.sessionStatusInvalidated?.[sessionID] !== previous.sessionStatusInvalidated?.[sessionID])) notify()
  }), [sessionID, store])
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

export function useSessionPermissions(sessionID: string, directory?: string, options?: { bootstrap?: boolean }) {
  const store = useDirectoryStore(directory, options)
  const getSnapshot = useCallback(() => {
    if (!sessionID) return EMPTY_PERMISSION_REQUESTS
    return store.getState().permission[sessionID] ?? EMPTY_PERMISSION_REQUESTS
  }, [sessionID, store])
  const subscribe = useCallback((notify: () => void) => {
    if (!sessionID) return () => undefined
    return subscribeDirectoryPermission(store, sessionID, notify)
  }, [sessionID, store])
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

type SessionBlockingRequests = {
  hasPermission: boolean
  hasForm: boolean
}

const NO_SESSION_BLOCKING_REQUESTS: SessionBlockingRequests = {
  hasPermission: false,
  hasForm: false,
}

type RequestState = Pick<State, "permission" | "form" | "status" | "requestCoverage">

export const storeAnswersFor = (state: RequestState | undefined, sessionID: string): boolean => (
  state?.status === "complete" && Boolean(state.requestCoverage?.has(sessionID))
)

const heldRequests = <T extends RequestState>(state: T | undefined, indexed: PendingBlockingRequests | undefined, sessionID: string, directory: string) => {
  const pending = indexed || state?.permission[sessionID]?.length || state?.form[sessionID]?.length
  return pending && sessionReadDirectory(sessionID, directory) !== directory ? undefined : state
}

const firstPendingPermission = (state: RequestState | undefined, indexed: PendingBlockingRequests | undefined, sessionID: string) => (
  state?.permission[sessionID]?.[0] ?? (storeAnswersFor(state, sessionID) ? undefined : indexed?.permissions[0])
)

const firstPendingForm = (state: RequestState | undefined, indexed: PendingBlockingRequests | undefined, sessionID: string) => (
  state?.form[sessionID]?.[0] ?? (storeAnswersFor(state, sessionID) ? undefined : indexed?.forms[0])
)

export type BlockingRequestKind = "permission" | "form"

type BlockingRequestTarget = {
  sessionID: string
  directory: string
  reveal: { kind: "request"; requestID: string } | { kind: "page" }
}

export const findBlockingRequestTarget = (
  sessions: readonly { sessionID: string; directory: string }[],
  kind: BlockingRequestKind,
): BlockingRequestTarget | null => {
  const indexedBySession = useGlobalBlockingRequestsStore.getState().bySession
  for (const { sessionID, directory: rawDirectory } of sessions) {
    const directory = normalizePath(rawDirectory) ?? rawDirectory
    const indexed = indexedBySession.get(sessionID)
    const state = heldRequests(getDirectoryState(directory), indexed, sessionID, directory)
    if (kind === "permission") {
      const permission = firstPendingPermission(state, indexed, sessionID)
      if (permission) return { sessionID, directory, reveal: { kind: "request", requestID: permission.id } }
      continue
    }
    const form = firstPendingForm(state, indexed, sessionID)
    if (form) return { sessionID, directory, reveal: { kind: "request", requestID: form.id } }
    if (indexed?.pages.length) return { sessionID, directory, reveal: { kind: "page" } }
  }
  return null
}

export const openBlockingRequestTarget = (
  target: BlockingRequestTarget,
  openSession: (sessionID: string, directory: string) => void,
): void => {
  if (target.reveal.kind === "page") {
    revealWaitingPage(target.sessionID)
    openSession(target.sessionID, target.directory)
    revealPanelQuestion(target.sessionID, target.directory)
    return
  }
  openSession(target.sessionID, target.directory)
  revealRequest(target.reveal.requestID)
}

export function useSessionBlockingRequests(
  scopes: readonly { directory: string; sessionIDs: readonly string[] }[],
): SessionBlockingRequests {
  const { childStores } = useSyncRuntime()
  const scopedStores = React.useMemo(() => scopes.map((scope) => ({
    directory: scope.directory,
    sessionIDs: scope.sessionIDs,
    store: childStores.ensureChild(scope.directory, { bootstrap: false }),
  })), [childStores, scopes])
  React.useEffect(() => {
    for (const scope of scopes) childStores.pin(scope.directory)
    return () => {
      for (const scope of scopes) childStores.unpin(scope.directory)
    }
  }, [childStores, scopes])
  const snapshotRef = useRef(NO_SESSION_BLOCKING_REQUESTS)
  const getSnapshot = React.useCallback(() => {
    let hasPermission = false
    let hasForm = false
    const indexed = useGlobalBlockingRequestsStore.getState().bySession
    for (const { directory, sessionIDs, store } of scopedStores) {
      for (const sessionID of sessionIDs) {
        const pending = indexed.get(sessionID)
        const state = heldRequests(store.getState(), pending, sessionID, directory)
        hasPermission ||= Boolean(firstPendingPermission(state, pending, sessionID))
        hasForm ||= Boolean(pending?.pages.length) || Boolean(firstPendingForm(state, pending, sessionID))
      }
    }
    const previous = snapshotRef.current
    if (previous.hasPermission === hasPermission && previous.hasForm === hasForm) {
      return previous
    }
    const next = { hasPermission, hasForm }
    snapshotRef.current = next
    return next
  }, [scopedStores])
  const subscribe = React.useCallback((notify: () => void) => {
    const unsubscribers = [
      ...scopedStores.flatMap(({ sessionIDs, store }) => [
        subscribeDirectoryPermissions(store, sessionIDs, notify),
        subscribeDirectoryForms(store, sessionIDs, notify),
      ]),
      useGlobalBlockingRequestsStore.subscribe(notify),
    ]
    return () => {
      for (const unsubscribe of unsubscribers) unsubscribe()
    }
  }, [scopedStores])
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

const unsubscribeNothing = () => undefined
const subscribeNothing = () => unsubscribeNothing
const selectPermissions = (requests: ComposerBlockingRequests) => requests.permissions
const selectForms = (requests: ComposerBlockingRequests) => requests.forms

function useScopedBlockingRequests<T>(
  sessionID: string | null,
  directory: string | undefined,
  select: (requests: ComposerBlockingRequests) => T[],
  empty: T[],
): T[] {
  const { childStores } = useSyncRuntime()
  const store = useDirectoryStore(directory)
  const reader = React.useMemo(() => sessionID ? composerRequestReader(childStores, store, sessionID) : null, [childStores, sessionID, store])
  const read = useCallback(() => reader ? select(reader.read()) : empty, [empty, reader, select])
  return React.useSyncExternalStore(reader?.subscribe ?? subscribeNothing, read, read)
}

export function useScopedBlockingPermissions(sessionID: string | null, directory?: string): PermissionRequest[] {
  return useScopedBlockingRequests(sessionID, directory, selectPermissions, EMPTY_PERMISSION_REQUESTS)
}

export function useScopedBlockingForms(sessionID: string | null, directory?: string): FormRequest[] {
  return useScopedBlockingRequests(sessionID, directory, selectForms, EMPTY_FORM_REQUESTS)
}

const NO_RECOVERED_QUESTIONS: RecoveredQuestion[] = []

const sameRecoveredQuestions = (left: readonly RecoveredQuestion[], right: readonly RecoveredQuestion[]): boolean => (
  left.length === right.length
  && left.every((question, index) => {
    const other = right[index]
    return question.form === other.form
      && question.directory === other.directory
      && question.sessionID === other.sessionID
      && question.toolMessageID === other.toolMessageID
      && question.evidence === other.evidence
  })
)

export function useRecoveredQuestions(sessionID: string | null, directory?: string): RecoveredQuestion[] {
  const store = useDirectoryStore(directory)
  const recovery = useRecoverableQuestionsStore()
  const previousRef = useRef(NO_RECOVERED_QUESTIONS)
  const select = useCallback((state: State) => {
    const next = !sessionID || recovery.seen.size === 0
      ? NO_RECOVERED_QUESTIONS
      : deriveRecoveredQuestions(state, recovery, computeSubtreeIds(state.session, sessionID))
    if (sameRecoveredQuestions(previousRef.current, next)) return previousRef.current
    previousRef.current = next
    return next
  }, [recovery, sessionID])
  return useStore(store, select)
}
