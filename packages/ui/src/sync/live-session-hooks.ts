import React, { useRef, useCallback } from "react"
import type { Session, SessionStatus } from "@/lib/opencode/model"
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import { ChildStoreManager } from "./child-store"
import { aggregateLiveSessions, aggregateLiveSessionStatuses, areSessionListsEquivalent, areStatusMapsEquivalent, findLiveSession, indexedSession } from "./live-aggregate"
import { countSyncPerformance } from "./performance-diagnostics"
import { withGlobalRecord } from "./session-records"
import type { State } from "./types"
import { useSyncRuntime } from "./sync-runtime-context"
import { useDirectorySync, useDirectoryStore } from "./directory-sync-hooks"
import { normalizePath } from "@/lib/pathNormalization"

function getLiveStates(childStores: ChildStoreManager): State[] {
  return Array.from(childStores.children.values(), (store) => store.getState())
}

function useLiveSyncSelector<T>(
  selector: (states: State[]) => T,
  isEqual: (left: T, right: T) => boolean = Object.is,
  subscribe?: (childStores: ChildStoreManager, notify: () => void) => () => void,
): T {
  const { childStores } = useSyncRuntime()
  const sourceRevisionRef = useRef(0)
  const cacheRef = useRef<{
    childStores: ChildStoreManager
    selector: (states: State[]) => T
    revision: number
    value: T
  } | null>(null)

  const getSnapshot = useCallback(() => {
    const cached = cacheRef.current
    if (
      cached
      && cached.childStores === childStores
      && cached.selector === selector
      && cached.revision === sourceRevisionRef.current
    ) {
      return cached.value
    }
    const next = selector(getLiveStates(childStores))
    const value = cached && isEqual(cached.value, next) ? cached.value : next
    cacheRef.current = { childStores, selector, revision: sourceRevisionRef.current, value }
    return value
  }, [childStores, isEqual, selector])

  const subscribeToSource = useCallback((notify: () => void) => {
    const invalidate = () => {
      sourceRevisionRef.current += 1
      notify()
    }
    sourceRevisionRef.current += 1
    return subscribe ? subscribe(childStores, invalidate) : childStores.subscribeAll(invalidate)
  }, [childStores, subscribe])

  return React.useSyncExternalStore(
    subscribeToSource,
    getSnapshot,
    getSnapshot,
  )
}

export function useAllSessionStatuses(): Record<string, SessionStatus> {
  return useLiveSyncSelector(
    useCallback((states) => aggregateLiveSessionStatuses(states), []),
    areStatusMapsEquivalent,
    useCallback(
      (childStores: ChildStoreManager, notify: () => void) => childStores.subscribeAllSelected(
        (state: State) => state.session_status,
        notify,
      ),
      [],
    ),
  )
}

const subscribeLiveSessionLists = (childStores: ChildStoreManager, notify: () => void) => childStores.subscribeAllSelected(
  (state: State) => state.session,
  notify,
)

export function useAllLiveSessions(): Session[] {
  return useLiveSyncSelector(
    useCallback((states) => {
      countSyncPerformance("liveSessionAggregateRuns")
      return aggregateLiveSessions(states)
    }, []),
    areSessionListsEquivalent,
    subscribeLiveSessionLists,
  )
}

const EMPTY_LIVE_SESSIONS: Session[] = []

export function useLiveSessionsExcluding(excludedIds: ReadonlySet<string>): Session[] {
  return useLiveSyncSelector(
    useCallback((states) => {
      countSyncPerformance("liveSessionAggregateRuns")
      const sessions = aggregateLiveSessions(states).filter((session) => !excludedIds.has(session.id))
      return sessions.length === 0 ? EMPTY_LIVE_SESSIONS : sessions
    }, [excludedIds]),
    areSessionListsEquivalent,
    subscribeLiveSessionLists,
  )
}

export function useSessions(directory?: string) {
  return useDirectorySync(
    useCallback((state: State) => state.session, []),
    directory,
  )
}

const haveSameStartTimes = (left: ReadonlyMap<string, number>, right: ReadonlyMap<string, number>): boolean => {
  if (left === right) return true
  if (left.size !== right.size) return false
  for (const [sessionID, created] of left) {
    if (right.get(sessionID) !== created) return false
  }
  return true
}

const listsHaveSameStartTimes = (left: State["session"], right: State["session"]): boolean => {
  if (left === right) return true
  if (left.length !== right.length) return false
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] === right[index]) continue
    if (left[index].id !== right[index].id || left[index].time.created !== right[index].time.created) return false
  }
  return true
}

export function useSessionStartTimes(directory?: string): ReadonlyMap<string, number> {
  const store = useDirectoryStore(directory)
  const cacheRef = useRef<{ sessions: State["session"]; startTimes: ReadonlyMap<string, number> } | null>(null)
  const getSnapshot = useCallback(() => {
    const sessions = store.getState().session
    const cached = cacheRef.current
    if (cached && listsHaveSameStartTimes(cached.sessions, sessions)) {
      cached.sessions = sessions
      return cached.startTimes
    }
    const next: ReadonlyMap<string, number> = new Map(sessions.map((session) => [session.id, session.time.created]))
    const startTimes = cached && haveSameStartTimes(cached.startTimes, next) ? cached.startTimes : next
    cacheRef.current = { sessions, startTimes }
    return startTimes
  }, [store])
  const subscribe = useCallback((notify: () => void) => store.subscribe((state, previous) => {
    if (state.session !== previous.session) notify()
  }), [store])
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

const getSessionById = (sessions: State["session"], sessionID?: string | null): Session | undefined => {
  return sessionID ? indexedSession(sessions, sessionID) : undefined
}

export function useParentSession(sessionID: string | null, directory?: string): Session | null {
  const { childStores } = useSyncRuntime()
  const liveParentID = React.useSyncExternalStore(
    useCallback((notify: () => void) => {
      if (!sessionID) return () => undefined
      if (directory) {
        return childStores.ensureChild(directory, { bootstrap: false }).subscribe((state, previous) => {
          if (state.session !== previous.session || state.sessionDeletedRevision !== previous.sessionDeletedRevision) {
            notify()
          }
        })
      }
      const unsubSessions = childStores.subscribeAllSelected((state) => state.session, notify)
      const unsubDeleted = childStores.subscribeAllSelected((state) => state.sessionDeletedRevision, notify)
      return () => {
        unsubSessions()
        unsubDeleted()
      }
    }, [childStores, directory, sessionID]),
    useCallback((): string | null | undefined => {
      if (!sessionID) return null
      if (directory) {
        const state = childStores.getChild(directory)?.getState()
        if (!state) return undefined
        if (state.sessionDeletedRevision?.[sessionID] !== undefined) return null
        const session = getSessionById(state.session, sessionID)
        return session === undefined ? undefined : (session.parentID ?? null)
      }
      const states = getLiveStates(childStores)
      const session = findLiveSession(states, sessionID)
      if (session) return session.parentID ?? null
      return states.some((state) => state.sessionDeletedRevision?.[sessionID] !== undefined) ? null : undefined
    }, [childStores, directory, sessionID]),
    () => null,
  )
  const globalParentID = useGlobalSessionsStore(
    useCallback((state) => (
      sessionID && liveParentID === undefined
        ? state.entityById.get(sessionID)?.parentID ?? null
        : null
    ), [liveParentID, sessionID]),
  )
  const parentID = liveParentID !== undefined ? liveParentID : globalParentID
  const globalParent = useGlobalSessionsStore(
    useCallback((state) => (parentID ? state.entityById.get(parentID) ?? null : null), [parentID]),
  )
  return React.useSyncExternalStore(
    useCallback((notify: () => void) => {
      if (!parentID) return () => undefined
      const unsubSessions = childStores.subscribeAllSelected((state) => state.session, notify)
      const unsubDeleted = childStores.subscribeAllSelected((state) => state.sessionDeletedRevision, notify)
      return () => {
        unsubSessions()
        unsubDeleted()
      }
    }, [childStores, parentID]),
    useCallback((): Session | null => {
      if (!parentID) return null
      const parentDir = globalParent ? resolveGlobalSessionDirectory(globalParent) : null
      if (parentDir) {
        const parentState = childStores.getChild(parentDir)?.getState()
        if (parentState) {
          const inParentDir = getSessionById(parentState.session, parentID)
          if (inParentDir) return inParentDir
          if (parentState.sessionDeletedRevision?.[parentID] !== undefined) return null
        }
      }
      if (directory && directory !== parentDir) {
        const local = childStores.getChild(directory)?.getState()
        const sameDir = local ? getSessionById(local.session, parentID) : undefined
        if (sameDir) return sameDir
      }
      const live = findLiveSession(getLiveStates(childStores), parentID)
      if (live) return live
      return globalParent
    }, [childStores, directory, globalParent, parentID]),
    () => null,
  )
}

const getArchivedGlobalSession = (sessionID?: string | null): Session | undefined => {
  if (!sessionID) return undefined
  const session = useGlobalSessionsStore.getState().entityById.get(sessionID)
  return session?.time?.archived ? session : undefined
}

const subscribeToGlobalSession = (sessionID: string | null | undefined, notify: () => void): (() => void) => {
  if (!sessionID) return () => undefined
  let current = useGlobalSessionsStore.getState().entityById.get(sessionID)
  return useGlobalSessionsStore.subscribe((state) => {
    const next = state.entityById.get(sessionID)
    if (next === current) return
    current = next
    notify()
  })
}

export function useSession(sessionID?: string | null, directory?: string) {
  const { childStores } = useSyncRuntime()
  const getSnapshot = useCallback(() => {
    if (!sessionID) return undefined
    if (directory) {
      const sessions = childStores.getChild(directory)?.getState().session
      const live = sessions ? getSessionById(sessions, sessionID) : undefined
      return live ?? getArchivedGlobalSession(sessionID)
    }
    return findLiveSession(getLiveStates(childStores), sessionID)
      ?? getArchivedGlobalSession(sessionID)
  }, [childStores, directory, sessionID])

  const subscribe = useCallback((notify: () => void) => {
    const unsubscribeLive = directory
      ? childStores.ensureChild(directory, { bootstrap: false }).subscribe((state, previous) => {
          if (state.session !== previous.session) notify()
        })
      : childStores.subscribeAllSelected((state) => state.session, notify)
    const unsubscribeGlobal = subscribeToGlobalSession(sessionID, notify)
    return () => {
      unsubscribeLive()
      unsubscribeGlobal()
    }
  }, [childStores, directory, sessionID])

  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

export function useSessionSelector<T>(
  sessionID: string | null | undefined,
  directory: string | undefined,
  select: (session: Session | undefined) => T,
  isEqual: (left: T, right: T) => boolean = Object.is,
): T {
  const { childStores } = useSyncRuntime()
  const cacheRef = useRef<{ value: T } | null>(null)
  const getSnapshot = useCallback(() => {
    let session: Session | undefined
    if (directory) {
      const sessions = childStores.getChild(directory)?.getState().session
      session = sessions ? getSessionById(sessions, sessionID) : undefined
    } else {
      session = findLiveSession(getLiveStates(childStores), sessionID)
    }
    if (!session) {
      session = getArchivedGlobalSession(sessionID)
    }
    const next = select(session)
    const cached = cacheRef.current
    if (cached && isEqual(cached.value, next)) return cached.value
    cacheRef.current = { value: next }
    return next
  }, [childStores, directory, isEqual, select, sessionID])

  const subscribe = useCallback(
    (notify: () => void) => subscribeSessionList(childStores, sessionID, directory, notify),
    [childStores, directory, sessionID],
  )

  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

const subscribeSessionList = (
  childStores: ChildStoreManager,
  sessionID: string | null | undefined,
  directory: string | undefined,
  notify: () => void,
): (() => void) => {
  const unsubscribeLive = directory
    ? childStores.ensureChild(directory, { bootstrap: false }).subscribe((state, previous) => {
        if (state.session !== previous.session) notify()
      })
    : childStores.subscribeAllSelected((state) => state.session, notify)
  const unsubscribeGlobal = subscribeToGlobalSession(sessionID, notify)
  return () => {
    unsubscribeLive()
    unsubscribeGlobal()
  }
}

const readGlobalSessionRecord = (sessionID: string | null | undefined, directory: string | undefined): Session | undefined => {
  if (!sessionID) return undefined
  const record = useGlobalSessionsStore.getState().entityById.get(sessionID)
  if (!record) return undefined
  if (!directory || record.time?.archived) return record
  const recordDirectory = resolveGlobalSessionDirectory(record)
  return !recordDirectory || normalizePath(recordDirectory) === normalizePath(directory) ? record : undefined
}

export function useSessionSelectorInStoreOrIndex<T>(
  sessionID: string | null | undefined,
  directory: string | undefined,
  select: (session: Session | undefined) => T,
  isEqual: (left: T, right: T) => boolean = Object.is,
): T {
  const { childStores } = useSyncRuntime()
  const cacheRef = useRef<{ value: T } | null>(null)
  const getSnapshot = useCallback(() => {
    let session: Session | undefined
    if (directory) {
      const sessions = childStores.getChild(directory)?.getState().session
      session = sessions ? getSessionById(sessions, sessionID) : undefined
    } else {
      session = findLiveSession(getLiveStates(childStores), sessionID)
    }
    if (!session) {
      session = readGlobalSessionRecord(sessionID, directory)
    }
    const next = select(session)
    const cached = cacheRef.current
    if (cached && isEqual(cached.value, next)) return cached.value
    cacheRef.current = { value: next }
    return next
  }, [childStores, directory, isEqual, select, sessionID])

  const subscribe = useCallback(
    (notify: () => void) => subscribeSessionList(childStores, sessionID, directory, notify),
    [childStores, directory, sessionID],
  )

  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

export function useLeadSessionSelector<T>(
  sessionID: string | null | undefined,
  directory: string | undefined,
  select: (session: Session | undefined) => T,
): T {
  const { childStores } = useSyncRuntime()
  const selectShown = useCallback((local: Session | undefined) => {
    const state = directory ? childStores.getChild(directory)?.getState() : undefined
    const deleted = Boolean(sessionID && state?.sessionDeletedRevision?.[sessionID] !== undefined)
    return select(sessionID && directory && !deleted ? withGlobalRecord(sessionID, local, directory) : local)
  }, [childStores, directory, select, sessionID])
  useGlobalSessionsStore(useCallback(
    () => selectShown(directory ? getSessionById(childStores.getChild(directory)?.getState().session ?? [], sessionID) : undefined),
    [childStores, directory, selectShown, sessionID],
  ))
  return useSessionSelector(sessionID, directory, selectShown)
}

const sameSessions = (left: readonly (Session | undefined)[], right: readonly (Session | undefined)[]) => (
  left.length === right.length && left.every((session, index) => session === right[index])
)

export function useSessionsByIds(sessionIDs: readonly string[]): readonly (Session | undefined)[] {
  const { childStores } = useSyncRuntime()
  const cacheRef = useRef<{ value: readonly (Session | undefined)[] } | null>(null)
  const getSnapshot = useCallback(() => {
    const states = getLiveStates(childStores)
    const next = sessionIDs.map((sessionID) => (
      findLiveSession(states, sessionID) ?? getArchivedGlobalSession(sessionID)
    ))
    const cached = cacheRef.current
    if (cached && sameSessions(cached.value, next)) return cached.value
    cacheRef.current = { value: next }
    return next
  }, [childStores, sessionIDs])
  const subscribe = useCallback((notify: () => void) => {
    const unsubscribeLive = subscribeLiveSessionLists(childStores, notify)
    let current = sessionIDs.map((sessionID) => useGlobalSessionsStore.getState().entityById.get(sessionID))
    const unsubscribeGlobal = useGlobalSessionsStore.subscribe((state) => {
      const next = sessionIDs.map((sessionID) => state.entityById.get(sessionID))
      if (next.every((session, index) => session === current[index])) return
      current = next
      notify()
    })
    return () => {
      unsubscribeLive()
      unsubscribeGlobal()
    }
  }, [childStores, sessionIDs])
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

const selectSessionDirectory = (session: Session | undefined): string | undefined => session?.directory ?? undefined

export function useSessionDirectory(sessionID?: string | null, directory?: string): string | undefined {
  return useSessionSelector(sessionID, directory, selectSessionDirectory)
}
