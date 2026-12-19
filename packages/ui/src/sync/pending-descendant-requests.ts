import type { StoreApi } from "zustand"
import type { FormRequest, PermissionRequest } from "@/lib/opencode/model"
import { opencodeClient } from "@/lib/opencode/client"
import { isVSCodeRuntime } from "@/lib/desktop"
import { captureRuntimeInstance } from "@/lib/runtime-switch"
import { runBackgroundNetworkTask } from "@/lib/background-network"
import { useConfigStore } from "@/stores/useConfigStore"
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import { useProjectsStore } from "@/stores/useProjectsStore"
import { resyncBlockingRequestsForDirectory } from "./blocking-request-recovery"
import type { ChildStoreManager, DirectoryStore } from "./child-store"
import { useGlobalBlockingRequestsStore } from "./global-blocking-requests"
import { findLiveSession } from "./live-aggregate"
import { LOCATION_SCOPED_FORM_SESSION_ID } from "./location-scoped-forms"
import { areRequestArraysReferentiallyEqual, blockingRequestKey, collectScopedBlockingRequests, computeSubtreeIds, createRequestAncestry } from "./scoped-blocking-requests"
import { isSessionAdmitted } from "./session-admission"
import { sessionReadDirectory } from "./session-read-directory"
import { useSessionUIStore } from "./session-ui-store"
import { EMPTY_FORM_REQUESTS, EMPTY_PERMISSION_REQUESTS } from "./sync-empty-values"

type ScopeStore = StoreApi<DirectoryStore>
export type ComposerBlockingRequests = { permissions: PermissionRequest[]; forms: FormRequest[] }
const EMPTY: ComposerBlockingRequests = { permissions: EMPTY_PERMISSION_REQUESTS, forms: EMPTY_FORM_REQUESTS }

const activeReads = new WeakMap<ChildStoreManager, { isCurrent: () => boolean; promise: Promise<string[] | null> }>()
const refreshing = new WeakMap<ScopeStore, Set<string>>()

function readActiveSessionIDs(childStores: ChildStoreManager): Promise<string[] | null> {
  const existing = activeReads.get(childStores)
  if (existing?.isCurrent()) return existing.promise
  const isCurrent = captureRuntimeInstance()
  const promise = opencodeClient.getActiveSessionStatuses().then((statuses) => statuses === null ? null : Object.keys(statuses))
    .finally(() => {
      if (activeReads.get(childStores)?.promise === promise) activeReads.delete(childStores)
    })
  activeReads.set(childStores, { isCurrent, promise })
  return promise
}

function refreshRequests(
  childStores: ChildStoreManager,
  directory: string,
  sessionIDs: string[],
  stillNeeded: (id: string) => boolean,
  isCurrent: () => boolean,
  knownActiveIds?: ReadonlySet<string>,
) {
  const store = childStores.ensureChild(directory, { bootstrap: false })
  const inFlight = refreshing.get(store) ?? new Set<string>()
  const ids = sessionIDs.filter((id) => !inFlight.has(id) && !store.getState().requestCoverage?.has(id))
  if (ids.length === 0) return
  refreshing.set(store, inFlight)
  for (const id of ids) inFlight.add(id)
  childStores.pin(directory)
  void runBackgroundNetworkTask(async () => {
    if (!isCurrent() || childStores.getChild(directory) !== store || !isSessionAdmitted(directory)) return
    const candidates = ids.filter((id) => !store.getState().requestCoverage?.has(id) && stillNeeded(id))
    if (candidates.length === 0) return
    const result = await resyncBlockingRequestsForDirectory(directory, store, candidates, { quiet: true, activeSessionIds: knownActiveIds })
    if (!result.succeeded) return
    if (!isCurrent() || childStores.getChild(directory) !== store) return
    const covered = candidates.filter((id) => result.listedIds.has(id))
    if (covered.length === 0) return
    store.setState((state) => ({ requestCoverage: new Set([...(state.requestCoverage ?? []), ...covered]) }))
  }, "active-session").finally(() => {
    for (const id of ids) inFlight.delete(id)
    childStores.unpin(directory)
  })
}

function appendRequests<T extends { id: string; sessionID: string }>(local: T[], extra: T[]): T[] {
  if (extra.length === 0) return local
  const seen = new Set(local.map((entry) => blockingRequestKey(entry.sessionID, entry.id)))
  const merged = [...local]
  for (const entry of extra) {
    const key = blockingRequestKey(entry.sessionID, entry.id)
    if (seen.has(key)) continue
    seen.add(key)
    merged.push(entry)
  }
  return merged
}

function createComposerRequests(childStores: ChildStoreManager, localStore: ScopeStore, rootID: string) {
  const listeners = new Set<() => void>()
  const records = new Map<string, ReturnType<typeof findLiveSession>>()
  let localSessions: DirectoryStore["session"] | undefined
  let localIDs: ReadonlySet<string> = new Set()
  let snapshot = EMPTY
  let stop: (() => void) | undefined

  function* liveStates() {
    for (const store of childStores.children.values()) yield store.getState()
  }

  const findSession = (id: string) => {
    if (!records.has(id)) {
      records.set(id, useGlobalSessionsStore.getState().entityById.get(id) ?? findLiveSession(liveStates(), id))
    }
    return records.get(id)
  }
  const ownDirectoryOf = (id: string) => {
    const record = findSession(id)
    return record ? resolveGlobalSessionDirectory(record) : null
  }
  const ancestry = createRequestAncestry(rootID, findSession)
  const resetAncestry = () => {
    ancestry.clear()
    records.clear()
  }

  const updateSnapshot = () => {
    const local = localStore.getState()
    const localForms = local.form[LOCATION_SCOPED_FORM_SESSION_ID] ?? EMPTY.forms
    const hasLocalRequests = Object.keys(local.permission).some((id) => local.permission[id]?.length)
      || Object.keys(local.form).some((id) => id !== LOCATION_SCOPED_FORM_SESSION_ID && local.form[id]?.length)
    if (hasLocalRequests && local.session !== localSessions) {
      localSessions = local.session
      localIDs = computeSubtreeIds(local.session, rootID)
    }
    const orderedLocalIDs = hasLocalRequests ? localIDs : []
    const localPermissions = collectScopedBlockingRequests(orderedLocalIDs, local.permission, EMPTY.permissions)
    const localSessionForms = collectScopedBlockingRequests(orderedLocalIDs, local.form, EMPTY.forms)
    const extraPermissions: PermissionRequest[] = []
    const extraForms: FormRequest[] = []
    for (const [directory, store] of childStores.children) {
      const state = store.getState()
      const localSource = store === localStore
      let admitted = localSource ? true : undefined
      const collect = <T,>(buckets: Record<string, T[]>, result: T[]) => {
        for (const id in buckets) {
          const requests = buckets[id]
          if (!requests?.length || id === LOCATION_SCOPED_FORM_SESSION_ID || (localSource && localIDs.has(id))) continue
          if (!ancestry.contains(id)) continue
          admitted ??= isSessionAdmitted(directory)
          if (admitted && sessionReadDirectory(id, ownDirectoryOf(id) ?? directory) === directory) result.push(...requests)
        }
      }
      collect(state.permission, extraPermissions)
      collect(state.form, extraForms)
    }
    const permissions = appendRequests(localPermissions, extraPermissions)
    const sessionForms = appendRequests(localSessionForms, extraForms)
    const forms = localForms.length === 0 ? sessionForms : [...sessionForms, ...localForms]
    const stablePermissions = areRequestArraysReferentiallyEqual(snapshot.permissions, permissions) ? snapshot.permissions : permissions
    const stableForms = areRequestArraysReferentiallyEqual(snapshot.forms, forms) ? snapshot.forms : forms
    if (stablePermissions === snapshot.permissions && stableForms === snapshot.forms) return
    snapshot = { permissions: stablePermissions, forms: stableForms }
    for (const notify of listeners) notify()
  }

  const start = () => {
    const isCurrent = captureRuntimeInstance()
    let active = true
    let scheduled = false
    let refreshNeeded = false
    let coldActiveIDs = new Set<string>()
    const targetDirectory = (id: string) => {
      if (id === rootID || id === LOCATION_SCOPED_FORM_SESSION_ID) return null
      const indexed = useGlobalBlockingRequestsStore.getState().bySession.get(id)
      const pending = indexed && (indexed.permissions.length > 0 || indexed.forms.length > 0)
      if ((!pending && !coldActiveIDs.has(id)) || !ancestry.contains(id)) return null
      const ownDirectory = ownDirectoryOf(id) ?? indexed?.directory
      if (!ownDirectory) return null
      const directory = sessionReadDirectory(id, ownDirectory)
      if (!directory || !isSessionAdmitted(directory) || childStores.getChild(directory)?.getState().requestCoverage?.has(id)) return null
      return directory
    }
    const refresh = () => {
      const targets = new Map<string, string[]>()
      const candidates = new Set([...useGlobalBlockingRequestsStore.getState().bySession.keys(), ...coldActiveIDs])
      for (const id of candidates) {
        const directory = targetDirectory(id)
        if (!directory) continue
        const ids = targets.get(directory)
        if (ids) ids.push(id)
        else targets.set(directory, [id])
      }
      for (const [directory, ids] of targets) {
        refreshRequests(childStores, directory, ids, (id) => active && targetDirectory(id) === directory, isCurrent, coldActiveIDs)
      }
    }
    const schedule = () => {
      if (scheduled) return
      scheduled = true
      queueMicrotask(() => {
        scheduled = false
        if (!active || !isCurrent()) return
        updateSnapshot()
        if (refreshNeeded) {
          refreshNeeded = false
          refresh()
        }
      })
    }
    const scheduleRefresh = () => {
      refreshNeeded = true
      schedule()
    }
    const ancestryChanged = () => {
      resetAncestry()
      scheduleRefresh()
    }
    const unsubscribers = [
      childStores.subscribeAllSelected((state) => state.session, ancestryChanged),
      childStores.subscribeAllSelected((state) => state.permission, schedule),
      childStores.subscribeAllSelected((state) => state.form, schedule),
      useGlobalBlockingRequestsStore.subscribe(scheduleRefresh),
      useGlobalSessionsStore.subscribe((state, previous) => {
        if (state.entityById !== previous.entityById) ancestryChanged()
      }),
      useProjectsStore.subscribe((state, previous) => {
        if (state.projects !== previous.projects) scheduleRefresh()
      }),
      useSessionUIStore.subscribe((state, previous) => {
        if (state.availableWorktreesByProject !== previous.availableWorktreesByProject) scheduleRefresh()
      }),
    ]
    ancestryChanged()
    if (isVSCodeRuntime()) {
      let discovered = false
      let reading = false
      let recoveredDuringRead = false
      const discover = () => {
        if (discovered || !active || !isCurrent()) return
        if (reading) {
          recoveredDuringRead = true
          return
        }
        reading = true
        recoveredDuringRead = false
        void readActiveSessionIDs(childStores).then((ids) => {
          reading = false
          if (!active || !isCurrent()) return
          if (ids === null) {
            if (recoveredDuringRead) discover()
            return
          }
          discovered = true
          coldActiveIDs = new Set(ids)
          scheduleRefresh()
        })
      }
      unsubscribers.push(useConfigStore.subscribe((state, previous) => {
        if (state.isConnected && !previous.isConnected) discover()
      }))
      discover()
    }
    return () => {
      active = false
      for (const unsubscribe of unsubscribers) unsubscribe()
    }
  }

  return {
    read: () => {
      if (!stop) {
        resetAncestry()
        updateSnapshot()
      }
      return snapshot
    },
    subscribe: (notify: () => void, release: () => void) => {
      listeners.add(notify)
      stop ??= start()
      return () => {
        listeners.delete(notify)
        if (listeners.size > 0) return
        stop?.()
        stop = undefined
        release()
      }
    },
  }
}

const composers = new WeakMap<ScopeStore, Map<string, ReturnType<typeof createComposerRequests>>>()

export function composerRequestReader(childStores: ChildStoreManager, store: ScopeStore, sessionID: string) {
  const get = () => {
    let bySession = composers.get(store)
    if (!bySession) composers.set(store, bySession = new Map())
    let reader = bySession.get(sessionID)
    if (!reader) bySession.set(sessionID, reader = createComposerRequests(childStores, store, sessionID))
    return { bySession, reader }
  }
  return {
    read: () => get().reader.read(),
    subscribe: (notify: () => void) => {
      const { bySession, reader } = get()
      return reader.subscribe(notify, () => bySession.delete(sessionID))
    },
  }
}
