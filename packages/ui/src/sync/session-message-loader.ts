import type { Message, Part } from "@/lib/opencode/model"
import type { MessagePage, PendingInboxMessage } from "@/lib/opencode/client"
import { findCompletedReplyIds } from "@/lib/messages/latestReply"
import { olderMessagesCursor } from "@/lib/opencode/messageCursor"
import type { ChildStoreManager, DirectoryStore } from "./child-store"
import { retry } from "./retry"
import {
  createOptimisticItem,
  dropShadowsOutsidePage,
  idsOutsideInbox,
  inboxCandidateIDs,
  isUndelivered,
  retireDeliveredShadows,
  withoutEchoedOptimisticRecords,
  withoutHistoryOutsideWindow,
  withoutUndeliveredOutsidePage,
  type OptimisticItem,
} from "./optimistic"
import { findMessageIndex, insertMessageInEventOrder } from "./message-ordering"
import { getSessionMaterializationStatus, materializeFetchedSessionPage } from "./materialization"
import {
  clearDirectorySessionPrefetch,
  clearRuntimeSessionPrefetch,
  clearSessionPrefetch,
  getSessionPrefetch,
  setSessionPrefetch,
} from "./session-prefetch-cache"
import { isVSCodeRuntime } from "@/lib/desktop"
import { isMobileSurfaceRuntime } from "@/lib/runtimeSurface"
import { normalizePath } from "@/lib/pathNormalization"
import { nodeIdOfLocation } from "@/lib/locations/location"
import { startSessionLoadPerformanceEvent } from "./session-load-performance"
import { dropSessionCaches } from "./session-cache"
import { SessionCacheRetention } from "./session-cache-retention"
import { readOpeningInbox, type OpeningInboxRead } from "./session-opening-inbox"
import { SESSION_CACHE_LIMIT } from "./types"
import { fitPageToCachedWindow, isCachedTranscriptRecord, resolveSessionRevertMessageID } from "./transcript-cache"
import { extendWindow, findHistoryTrimIndex, hasInitialTurns, hasUserMessage, INITIAL_USER_TURNS, readOlderWindow, MAX_MESSAGE_PAGE_SIZE, refreshWindowGoal, canShowBeforeWindow, windowCoverage, trimToColdWindow, type FetchedPage } from "./session-cold-window"

const INITIAL_MESSAGE_PAGE_SIZE = 100
const CONSTRAINED_INITIAL_MESSAGE_PAGE_SIZE = 50
const HISTORY_MESSAGE_PAGE_SIZE = 100
const CONSTRAINED_SESSION_CACHE_LIMIT = 6
const INITIAL_WINDOW_MAX_RECORDS = 300
const CONSTRAINED_INITIAL_WINDOW_MAX_RECORDS = 200
const STALE_HISTORY_TAIL_LIMIT = 30
export type SessionMessageTarget = {
  directory: string
  sessionID: string
}

export type SessionMessageLoadKind = "initial" | "older" | "refresh" | "prefetch"
export type SessionMessageLoadStatus = "idle" | "loading" | "ready" | "error"

export type SessionMessageLoadState = {
  status: SessionMessageLoadStatus
  loadingKind: SessionMessageLoadKind | null
  error: Error | null
  resolved: boolean
  limit: number
  cursor: string | undefined
  complete: boolean
  generation: number
  updatedAt: number | undefined
  olderCompletedReplyIds: ReadonlySet<string>
}

const entryCoversHistory = (entry: LoaderEntry): boolean => entry.snapshot.resolved && !entry.evicted

type LoaderEntry = {
  target: SessionMessageTarget
  snapshot: SessionMessageLoadState
  listeners: Set<() => void>
  inflight: Promise<void> | null
  queuedRefresh: Promise<void> | null
  queuedRefreshLimit: number
  needsFreshInbox?: boolean
  fillingWindow?: symbol
  optimistic: Map<string, OptimisticItem>
  evicted: boolean
  verifiedEpoch: number
  historyEpoch: number
  gapAnchorID: string | null
  inboxSeeded: boolean
  openingInbox?: OpeningInboxRead
}

type LoadPerformanceDetails = {
  retryCount: number
  recordCount: number
}

export type SessionMessagePageSource = {
  getSessionMessages(
    id: string,
    options?: { limit?: number; cursor?: string; order?: "asc" | "desc"; partShells?: boolean; coldWindow?: boolean },
    directory?: string | null,
  ): Promise<MessagePage>
  getSessionInbox?(id: string, directory?: string | null): Promise<readonly PendingInboxMessage[]>
}

type LoaderConfiguration = {
  sdk: SessionMessagePageSource
  runtimeKey: string
}

type OpenCodeStartupSignal = {
  isStarting(): boolean
  waitForConnection(): Promise<void>
}

const NO_OPENCODE_STARTUP: OpenCodeStartupSignal = {
  isStarting: () => false,
  waitForConnection: () => Promise.resolve(),
}

const isConstrainedRuntime = () => isVSCodeRuntime() || isMobileSurfaceRuntime()
export const getInitialPageSize = () => isConstrainedRuntime()
  ? CONSTRAINED_INITIAL_MESSAGE_PAGE_SIZE
  : INITIAL_MESSAGE_PAGE_SIZE
const getInitialWindowMaxRecords = () => isConstrainedRuntime()
  ? CONSTRAINED_INITIAL_WINDOW_MAX_RECORDS
  : INITIAL_WINDOW_MAX_RECORDS

const toLoadError = (error: unknown): Error =>
  error instanceof Error ? error : new Error("Session messages could not be loaded")

const filterIdentifiedParts = (parts: Part[]): Part[] => parts
  .filter((part) => Boolean(part?.id))

const createDefaultState = (generation = 0): SessionMessageLoadState => ({
  status: "idle",
  loadingKind: null,
  error: null,
  resolved: false,
  limit: getInitialPageSize(),
  cursor: undefined,
  complete: false,
  generation,
  updatedAt: undefined,
  olderCompletedReplyIds: new Set(),
})

export const EMPTY_SESSION_MESSAGE_LOAD_STATE = createDefaultState()

export class SessionMessageLoader {
  private sdk: SessionMessagePageSource
  private runtimeKey: string
  private sdkEpoch = 0
  private disposed = false
  private readonly entries = new Map<string, LoaderEntry>()
  private retention: SessionCacheRetention | null = null
  private releaseDerivedCache: (target: SessionMessageTarget) => void = () => undefined
  private readonly historyReaders = new Map<string, number>()
  private readonly renderedSessions = new Map<string, number>()
  private readonly historyBrowsers = new Map<string, number>()

  constructor(
    private readonly childStores: ChildStoreManager,
    configuration: LoaderConfiguration,
    private readonly openCodeStartup: OpenCodeStartupSignal = NO_OPENCODE_STARTUP,
  ) {
    this.sdk = configuration.sdk
    this.runtimeKey = configuration.runtimeKey
  }

  configure(configuration: LoaderConfiguration): void {
    if (this.sdk === configuration.sdk && this.runtimeKey === configuration.runtimeKey) return
    const runtimeChanged = this.runtimeKey !== configuration.runtimeKey
    const previousRuntimeKey = this.runtimeKey
    this.sdk = configuration.sdk
    this.runtimeKey = configuration.runtimeKey
    this.sdkEpoch += 1
    for (const entry of this.entries.values()) {
      entry.snapshot = {
        ...entry.snapshot,
        status: entry.snapshot.resolved ? "ready" : "idle",
        loadingKind: null,
        error: null,
        generation: entry.snapshot.generation + 1,
      }
      entry.inflight = null
      this.notify(entry)
    }
    if (runtimeChanged) {
      this.entries.clear()
      clearRuntimeSessionPrefetch(previousRuntimeKey)
    }
  }

  // external: https://react.dev/reference/react/StrictMode Effect setup runs again after development cleanup, so the ref-stable loader must accept new work.
  activate(): void {
    this.disposed = false
  }

  startCacheRetention(options: {
    idleTtlMs?: number
    isCurrent: () => boolean
    isViewed: (target: SessionMessageTarget) => boolean
    isActive: (target: SessionMessageTarget) => boolean
    releaseDerivedCache: (target: SessionMessageTarget) => void
  }): () => void {
    this.retention?.dispose()
    this.releaseDerivedCache = options.releaseDerivedCache
    const retention = new SessionCacheRetention(this.childStores, {
      limit: isConstrainedRuntime() ? CONSTRAINED_SESSION_CACHE_LIMIT : SESSION_CACHE_LIMIT,
      idleTtlMs: options.idleTtlMs,
      isCurrent: options.isCurrent,
      isViewed: options.isViewed,
      isProtected: (target) => {
        const key = this.keyFor(target)
        const entry = this.entries.get(key)
        return options.isActive(target) || Boolean(this.historyReaders.get(key))
          || Boolean(this.renderedSessions.get(key))
          || Boolean(entry?.inflight) || Boolean(entry?.optimistic.size)
      },
      evict: (target) => this.evictSessionHistory(target),
    })
    this.retention = retention
    return () => {
      retention.dispose()
      if (this.retention === retention) this.retention = null
    }
  }

  touchSessionCache(target: SessionMessageTarget): void {
    const normalized = this.normalizeTarget(target)
    if (normalized) this.retention?.touch(normalized)
  }

  scheduleCacheRetention(directory: string): void {
    const normalized = normalizePath(directory)
    if (normalized) this.retention?.schedule(normalized)
  }

  retainSessionHistory(target: SessionMessageTarget, reason: "read" | "rendered" | "browsing" = "read"): () => void {
    const normalized = this.normalizeTarget(target)
    if (!normalized) return () => undefined
    const key = this.keyFor(normalized)
    const holders = reason === "rendered"
      ? this.renderedSessions
      : reason === "browsing" ? this.historyBrowsers : this.historyReaders
    holders.set(key, (holders.get(key) ?? 0) + 1)
    let released = false
    return () => {
      if (released) return
      released = true
      const remaining = (holders.get(key) ?? 1) - 1
      if (remaining > 0) holders.set(key, remaining)
      else holders.delete(key)
      this.scheduleCacheRetention(normalized.directory)
    }
  }

  trimHistory(target: SessionMessageTarget): boolean {
    const normalized = this.normalizeTarget(target)
    if (!normalized || this.disposed) return false
    const key = this.keyFor(normalized)
    const entry = this.entries.get(key)
    if (!entry || entry.snapshot.status !== "ready" || !entry.snapshot.resolved || entry.inflight || entry.evicted) return false
    if (this.historyReaders.get(key) || this.historyBrowsers.get(key) || entry.verifiedEpoch < entry.historyEpoch) return false
    const store = this.childStores.getChild(normalized.directory)
    if (!store) return false
    const current = store.getState()
    const messages = current.message[normalized.sessionID]
    if (!messages) return false
    if (resolveSessionRevertMessageID(current.session, normalized.sessionID)) return false
    const cut = findHistoryTrimIndex(messages, getInitialWindowMaxRecords())
    if (cut < 0 || isUndelivered(messages[cut], entry.optimistic)) return false
    const undelivered = messages.slice(0, cut).filter((message) => isUndelivered(message, entry.optimistic))
    if (undelivered.length === cut) return false
    retireDeliveredShadows(messages, entry.optimistic)
    const kept = [...undelivered, ...messages.slice(cut)]
    const keptIDs = new Set(undelivered.map((message) => message.id))
    const part = { ...current.part }
    for (let index = 0; index < cut; index += 1) if (!keptIDs.has(messages[index].id)) delete part[messages[index].id]
    store.setState({ message: { ...current.message, [normalized.sessionID]: kept }, part })
    this.patchEntry(entry, {
      limit: kept.length,
      cursor: olderMessagesCursor(messages[cut].id),
      complete: false,
      updatedAt: Date.now(),
    })
    this.persistCoverage(normalized, entry.snapshot)
    return true
  }

  private evictSessionHistory(target: SessionMessageTarget): void {
    const store = this.childStores.getChild(target.directory)
    if (!store) return
    const current = store.getState()
    const draft = {
      message: { ...current.message }, part: { ...current.part },
      session_status: { ...current.session_status }, permission: { ...current.permission },
      form: { ...current.form },
    }
    this.invalidateSession(target)
    this.getEntry(target).evicted = true
    clearSessionPrefetch(target.directory, [target.sessionID], this.runtimeKey)
    dropSessionCaches(draft, [target.sessionID])
    this.releaseDerivedCache(target)
    store.setState(draft)
  }

  initializeCreatedSession(target: SessionMessageTarget): void {
    const normalized = this.normalizeTarget(target)
    if (!normalized || this.disposed) return
    const store = this.childStores.ensureChild(normalized.directory, { bootstrap: false })
    const current = store.getState()
    const entry = this.getEntry(normalized)
    if (entryCoversHistory(entry)) return
    this.bumpGeneration(entry)
    entry.inflight = null
    entry.verifiedEpoch = entry.historyEpoch
    if (current.message[normalized.sessionID] === undefined) {
      store.setState({ message: { ...current.message, [normalized.sessionID]: [] } })
    }
    this.patchEntry(entry, {
      status: "ready",
      loadingKind: null,
      error: null,
      resolved: true,
      cursor: undefined,
      complete: true,
      updatedAt: Date.now(),
    })
    this.persistCoverage(normalized, entry.snapshot)
  }

  ensure(
    target: SessionMessageTarget,
    options?: { force?: boolean; reason?: "navigation" | "reactive" | "prefetch"; opening?: boolean },
  ): Promise<void> {
    const normalized = this.normalizeTarget(target)
    if (!normalized || this.disposed) return Promise.resolve()
    const entry = this.getEntry(normalized)
    const store = this.childStores.ensureChild(normalized.directory, { bootstrap: false })
    const materialization = getSessionMaterializationStatus(store.getState(), normalized.sessionID, {
      historyCovered: entryCoversHistory(entry),
    })
    if (options?.reason !== "prefetch") this.touchSessionCache(normalized)
    if (!options?.force && materialization.renderable) {
      const reconciling = options?.reason !== "prefetch" && !entry.inboxSeeded && !entry.openingInbox ? this.reconcilePrefetchedInbox(normalized, entry, store) : undefined
      if (options?.reason !== "prefetch" && this.revalidateIfStale(normalized)) return reconciling ?? Promise.resolve()
      return Promise.all([entry.inflight, reconciling, entry.openingInbox?.read]).then(() => undefined)
    }
    if (entry.inflight) {
      const promoting = options?.reason !== "prefetch" && entry.snapshot.loadingKind === "prefetch"
      if (!promoting) return entry.inflight
      this.patchEntry(entry, { loadingKind: "initial" })
      const generation = entry.snapshot.generation
      const sdkEpoch = this.sdkEpoch
      const inflight = entry.inflight
      return inflight.then(async () => {
        if (this.disposed || this.sdkEpoch !== sdkEpoch || entry.snapshot.generation !== generation) return
        if (this.childStores.getChild(normalized.directory) !== store || entry.inboxSeeded) return
        await this.reconcilePrefetchedInbox(normalized, entry, store)
      })
    }
    if (options?.force) this.bumpGeneration(entry)
    const kind: SessionMessageLoadKind = options?.reason === "prefetch" ? "prefetch" : "initial"
    const startedBeforeOpenCode = this.openCodeStartup.isStarting()
    const opening = kind !== "prefetch" || options?.opening === true
    const candidates = kind === "initial" ? inboxCandidateIDs(store.getState().message[normalized.sessionID] ?? [], entry.optimistic) : []
    const generation = entry.snapshot.generation
    const epoch = this.sdkEpoch
    const history = this.startLoad(normalized, entry, store, kind, async (isCurrent, performance) => {
      try {
        await this.loadInitial(normalized, entry, store, isCurrent, performance, kind !== "prefetch", opening)
      } catch (error) {
        if (!startedBeforeOpenCode || entry.snapshot.loadingKind === "prefetch" || !isCurrent()) throw error
        await this.openCodeStartup.waitForConnection()
        if (!isCurrent()) return
        await this.loadInitial(normalized, entry, store, isCurrent, performance, kind !== "prefetch", opening)
      }
    })
    return Promise.all([history, entry.openingInbox?.read]).then(([, inbox]) => {
      const settled = idsOutsideInbox(candidates, inbox ?? null)
      if (settled.length && !this.disposed && this.sdkEpoch === epoch && entry.snapshot.generation === generation && entry.snapshot.resolved
        && this.childStores.getChild(normalized.directory) === store) return this.refreshTail(normalized, STALE_HISTORY_TAIL_LIMIT, settled)
    })
  }

  markHistoryStale(belongs?: (directory: string) => boolean): void {
    for (const entry of this.entries.values()) {
      if (belongs && !belongs(entry.target.directory)) continue
      const previous = entry.historyEpoch++
      if (!entry.snapshot.resolved || entry.verifiedEpoch < previous) continue
      const messages = this.childStores.getChild(entry.target.directory)?.getState().message[entry.target.sessionID] ?? []
      const confirmed = messages.filter((message) => !isUndelivered(message, entry.optimistic))
      entry.gapAnchorID = confirmed.at(-1)?.id ?? null
    }
  }

  revalidateIfStale(target: SessionMessageTarget): boolean {
    const normalized = this.normalizeTarget(target)
    if (!normalized || this.disposed) return false
    const entry = this.entries.get(this.keyFor(normalized))
    if (!entry?.snapshot.resolved || entry.inflight || entry.verifiedEpoch >= entry.historyEpoch) return false
    void this.refreshTail(normalized, STALE_HISTORY_TAIL_LIMIT)
    return true
  }

  prefetch(target: SessionMessageTarget, options?: { opening?: boolean }): Promise<void> {
    const normalized = this.normalizeTarget(target)
    if (!normalized || this.disposed) return Promise.resolve()
    this.childStores.ensureChild(normalized.directory, { bootstrap: false })
    if (this.retention && !this.retention.admitPrefetch(normalized)) return Promise.resolve()
    return this.ensure(normalized, { reason: "prefetch", opening: options?.opening })
  }

  loadOlder(target: SessionMessageTarget, until?: (message: Message) => boolean): Promise<void> {
    return this.loadOlderPage(target, "interactive", until)
  }

  private loadOlderPage(target: SessionMessageTarget, mode: "interactive" | "opening" | "complete", until?: (message: Message) => boolean): Promise<void> {
    const normalized = this.normalizeTarget(target)
    if (!normalized || this.disposed) return Promise.resolve()
    const entry = this.getEntry(normalized)
    if (entry.inflight) {
      if (entry.snapshot.loadingKind === "older") return entry.inflight
      return entry.inflight.then(() => this.loadOlderPage(normalized, mode, until))
    }
    if (entry.snapshot.complete || !entry.snapshot.cursor) return Promise.resolve()
    const store = this.childStores.ensureChild(normalized.directory, { bootstrap: false })
    const cursor = entry.snapshot.cursor
    return this.startLoad(normalized, entry, store, "older", async (isCurrent, performance) => {
      const settled = mode === "opening" ? [] : await this.readSettledIDs(normalized, inboxCandidateIDs([], entry.optimistic))
      const fetchOlder = (before: string) => this.fetchPage(normalized, HISTORY_MESSAGE_PAGE_SIZE, before, "older", performance)
      const page = mode === "complete" ? { ...await fetchOlder(cursor), failure: undefined } : await readOlderWindow(cursor, fetchOlder, isCurrent, until)
      if (!page || !isCurrent()) return
      dropShadowsOutsidePage(entry.optimistic, settled, page, store.getState().message[normalized.sessionID])
      const committed = this.commitPage(normalized, entry, store, page, "prepend", isCurrent)
      if (!committed || !isCurrent()) return
      this.patchEntry(entry, {
        olderCompletedReplyIds: new Set([
          ...entry.snapshot.olderCompletedReplyIds,
          ...findCompletedReplyIds(page.session.map((info) => ({ info, parts: page.partsByMessageID.get(info.id) ?? [] }))),
        ]),
        status: page.failure ? "loading" : "ready",
        loadingKind: page.failure ? "older" : null,
        error: null,
        resolved: true,
        limit: Math.max(entry.snapshot.limit, committed.messages.length),
        cursor: page.cursor,
        complete: page.complete,
        updatedAt: Date.now(),
      })
      this.persistCoverage(normalized, entry.snapshot)
      if (page.failure) throw page.failure.error
    })
  }

  async loadComplete(target: SessionMessageTarget): Promise<void> {
    const normalized = this.normalizeTarget(target)
    if (!normalized || this.disposed) throw new Error("Session message loader is unavailable")
    const release = this.retainSessionHistory(normalized)
    try {
      const initial = this.getSnapshot(normalized)
      await this.ensure(normalized, { force: !initial.resolved })

      const visitedCursors = new Set<string>()
      while (true) {
        const snapshot = this.getSnapshot(normalized)
        if (snapshot.status === "error") throw snapshot.error ?? new Error("Session history could not be loaded")
        if (snapshot.complete) return
        if (!snapshot.cursor) throw new Error("Session history coverage is unresolved")
        if (visitedCursors.has(snapshot.cursor)) {
          throw new Error("Session history pagination made no progress")
        }
        visitedCursors.add(snapshot.cursor)

        await this.loadOlderPage(normalized, "complete")
      }
    } finally {
      release()
    }
  }

  refreshTail(target: SessionMessageTarget, limit: number, settledOnOpen?: readonly string[]): Promise<void> {
    const normalized = this.normalizeTarget(target)
    if (!normalized || this.disposed) return Promise.resolve()
    const entry = this.getEntry(normalized)
    if (entry.inflight) {
      entry.queuedRefreshLimit = Math.max(entry.queuedRefreshLimit, limit)
      if (!settledOnOpen) entry.needsFreshInbox = true
      if (entry.queuedRefresh) return entry.queuedRefresh
      const inflight = entry.inflight
      const entryKey = this.keyFor(normalized)
      const generation = entry.snapshot.generation
      const sdkEpoch = this.sdkEpoch
      const clearQueuedRefresh = () => {
        if (entry.queuedRefresh !== queuedRefresh) return
        entry.queuedRefresh = null
        entry.queuedRefreshLimit = 0
        entry.needsFreshInbox = false
      }
      const queuedRefresh = inflight.then(() => {
        if (
          this.disposed
          || this.sdkEpoch !== sdkEpoch
          || entry.snapshot.generation !== generation
          || this.entries.get(entryKey) !== entry
        ) {
          clearQueuedRefresh()
          return
        }
        const refreshLimit = entry.queuedRefreshLimit
        const settled = entry.needsFreshInbox ? undefined : settledOnOpen
        clearQueuedRefresh()
        return this.refreshTail(normalized, refreshLimit, settled)
      })
      entry.queuedRefresh = queuedRefresh
      return queuedRefresh
    }
    const store = this.childStores.ensureChild(normalized.directory, { bootstrap: false })
    this.bumpGeneration(entry, true)
    return this.startLoad(normalized, entry, store, "refresh", async (isCurrent, performance) => {
      const epoch = entry.historyEpoch
      const previousCoverage = entry.snapshot.resolved
        ? { cursor: entry.snapshot.cursor, complete: entry.snapshot.complete }
        : null
      const held = store.getState().message[normalized.sessionID] ?? []
      const heldBeforeRead = new Map(held.map((message) => [message.id, message.time.created] as const))
      const joinIDs = entry.verifiedEpoch < epoch
        ? new Set(entry.gapAnchorID ? [entry.gapAnchorID] : [])
        : new Set(held.filter((message) => !isUndelivered(message, entry.optimistic)).map((message) => message.id))
      retireDeliveredShadows(held, entry.optimistic)
      const candidates = inboxCandidateIDs(held, entry.optimistic)
      const settled = settledOnOpen ?? await this.readSettledIDs(normalized, candidates)
      let page = await this.fetchPage(normalized, Math.max(1, limit), undefined, "refresh", performance)
      if (!isCurrent()) return
      const firstCachedID = previousCoverage ? undefined : (store.getState().message[normalized.sessionID] ?? []).find(isCachedTranscriptRecord)?.id
      const window = await this.extendWindow(normalized, page, refreshWindowGoal(previousCoverage, joinIDs, firstCachedID), isCurrent, performance)
      if (!window) return
      page = previousCoverage ? window : fitPageToCachedWindow(store.getState(), normalized.sessionID, window, Boolean(resolveSessionRevertMessageID(store.getState().session, normalized.sessionID)))
      const replacesCache = Boolean(previousCoverage) && !page.complete && !page.session.some((message) => joinIDs.has(message.id))
      dropShadowsOutsidePage(entry.optimistic, settled, page)
      const committed = this.commitPage(normalized, entry, store, page, !previousCoverage ? "initial" : replacesCache ? "replace" : "merge", isCurrent, heldBeforeRead, settled)
      if (!committed || !isCurrent()) return
      entry.verifiedEpoch = Math.max(entry.verifiedEpoch, epoch)
      const coverage = replacesCache || page.complete || !previousCoverage ? page : previousCoverage
      this.patchEntry(entry, {
        status: "ready",
        loadingKind: null,
        error: null,
        resolved: true,
        limit: replacesCache ? committed.messages.length : Math.max(entry.snapshot.limit, committed.messages.length),
        cursor: coverage.cursor,
        complete: coverage.complete,
        updatedAt: Date.now(),
      })
      this.persistCoverage(normalized, entry.snapshot)
      if (!settledOnOpen) await readOpeningInbox(normalized.sessionID, entry, store, isCurrent, () => this.readInbox(normalized))
    })
  }

  getSnapshot(target: SessionMessageTarget): SessionMessageLoadState {
    const normalized = this.normalizeTarget(target)
    return normalized ? this.getEntry(normalized).snapshot : EMPTY_SESSION_MESSAGE_LOAD_STATE
  }

  coversHistory(target: SessionMessageTarget): boolean {
    const normalized = this.normalizeTarget(target)
    const entry = normalized ? this.entries.get(this.keyFor(normalized)) : undefined
    return Boolean(entry && entryCoversHistory(entry))
  }

  subscribe(target: SessionMessageTarget, listener: () => void): () => void {
    const normalized = this.normalizeTarget(target)
    if (!normalized) return () => undefined
    const entry = this.getEntry(normalized)
    entry.listeners.add(listener)
    return () => entry.listeners.delete(listener)
  }

  optimisticAdd(input: SessionMessageTarget & { message: Message; parts: Part[] }): void {
    const target = this.normalizeTarget(input)
    if (!target) return
    const store = this.childStores.ensureChild(target.directory, { bootstrap: false })
    const current = store.getState()
    this.getEntry(target).optimistic.set(input.message.id, createOptimisticItem(input.message, filterIdentifiedParts(input.parts), current.session_status[target.sessionID]))
    const messages = current.message[target.sessionID] ? [...current.message[target.sessionID]] : []
    if (findMessageIndex(messages, input.message.id) < 0) {
      insertMessageInEventOrder(messages, input.message)
    }
    store.setState({
      message: { ...current.message, [target.sessionID]: messages },
      part: { ...current.part, [input.message.id]: filterIdentifiedParts(input.parts) },
    })
  }

  optimisticRemove(input: SessionMessageTarget & { messageID: string }): void {
    const target = this.normalizeTarget(input)
    if (!target) return
    const entry = this.getEntry(target)
    entry.optimistic.delete(input.messageID)
    const store = this.childStores.ensureChild(target.directory, { bootstrap: false })
    const current = store.getState()
    const existing = current.message[target.sessionID]
    const messages = existing ? existing.filter((message) => message.id !== input.messageID) : undefined
    const part = { ...current.part }
    delete part[input.messageID]
    store.setState({
      ...(messages ? { message: { ...current.message, [target.sessionID]: messages } } : {}),
      part,
    })
  }

  optimisticAdmit(input: SessionMessageTarget & { messageID: string }): void {
    const target = this.normalizeTarget(input)
    const item = target && this.getEntry(target).optimistic.get(input.messageID)
    if (target && item) this.getEntry(target).optimistic.set(input.messageID, { ...item, admitted: true })
  }

  optimisticConfirm(input: SessionMessageTarget & { messageID: string; removed?: boolean }): void {
    const target = this.normalizeTarget(input)
    if (!target) return
    const entry = this.getEntry(target)
    entry.optimistic.delete(input.messageID)
    if (input.removed) entry.openingInbox?.removed.add(input.messageID)
  }

  invalidateSession(target: SessionMessageTarget, preservedMessages: readonly Message[] = []): void {
    const normalized = this.normalizeTarget(target)
    if (!normalized) return
    clearSessionPrefetch(normalized.directory, [normalized.sessionID], this.runtimeKey)
    const entry = this.entries.get(this.keyFor(normalized))
    if (!entry) return
    this.bumpGeneration(entry)
    entry.inflight = null
    const preservedIDs = new Set(preservedMessages.map((message) => message.id))
    for (const messageID of entry.optimistic.keys()) {
      if (!preservedIDs.has(messageID)) entry.optimistic.delete(messageID)
    }
    const windowSurvives = entry.snapshot.resolved
      && preservedMessages.some((message) => !entry.optimistic.has(message.id))
    entry.snapshot = windowSurvives
      ? { ...entry.snapshot, status: "ready", loadingKind: null, error: null }
      : createDefaultState(entry.snapshot.generation)
    this.notify(entry)
  }

  invalidateDirectory(directory: string): void {
    const normalizedDirectory = normalizePath(directory)
    if (!normalizedDirectory) return
    const prefix = `${this.runtimeKey}\n${normalizedDirectory}\n`
    clearDirectorySessionPrefetch(normalizedDirectory, this.runtimeKey)
    for (const [key, entry] of this.entries) {
      if (!key.startsWith(prefix)) continue
      this.bumpGeneration(entry)
      entry.inflight = null
      entry.optimistic.clear()
      this.entries.delete(key)
      this.notify(entry)
    }
  }

  dispose(): void {
    this.disposed = true
    this.retention?.dispose()
    this.retention = null
    this.sdkEpoch += 1
    for (const entry of this.entries.values()) {
      this.bumpGeneration(entry)
      entry.inflight = null
      entry.optimistic.clear()
      this.notify(entry)
    }
    this.entries.clear()
    clearRuntimeSessionPrefetch(this.runtimeKey)
  }

  private normalizeTarget(target: SessionMessageTarget): SessionMessageTarget | null {
    const directory = normalizePath(target.directory)
    if (!directory || !target.sessionID) return null
    return { directory, sessionID: target.sessionID }
  }

  private keyFor(target: SessionMessageTarget): string {
    return `${this.runtimeKey}\n${target.directory}\n${target.sessionID}`
  }

  private getEntry(target: SessionMessageTarget): LoaderEntry {
    const key = this.keyFor(target)
    const existing = this.entries.get(key)
    if (existing) return existing
    const prefetched = getSessionPrefetch(target.directory, target.sessionID, this.runtimeKey)
    const entry: LoaderEntry = {
      target: { directory: target.directory, sessionID: target.sessionID },
      snapshot: prefetched
        ? {
            ...createDefaultState(),
            limit: prefetched.limit,
            cursor: prefetched.cursor,
            complete: prefetched.complete,
            updatedAt: prefetched.at,
          }
        : createDefaultState(),
      listeners: new Set(),
      inflight: null,
      queuedRefresh: null,
      queuedRefreshLimit: 0,
      optimistic: new Map(),
      evicted: false,
      verifiedEpoch: 0,
      historyEpoch: 0,
      gapAnchorID: null,
      inboxSeeded: false,
    }
    this.entries.set(key, entry)
    return entry
  }

  private patchEntry(entry: LoaderEntry, patch: Partial<SessionMessageLoadState>): void {
    entry.snapshot = { ...entry.snapshot, ...patch }
    this.notify(entry)
  }

  private bumpGeneration(entry: LoaderEntry, keepOpeningFill = false): number {
    if (!keepOpeningFill) delete entry.fillingWindow
    const generation = entry.snapshot.generation + 1
    entry.snapshot = { ...entry.snapshot, generation }
    return generation
  }

  private notify(entry: LoaderEntry): void {
    for (const listener of entry.listeners) listener()
  }

  private startLoad(
    target: SessionMessageTarget,
    entry: LoaderEntry,
    store: { getState: () => DirectoryStore; setState: DirectoryStoreSetter },
    kind: SessionMessageLoadKind,
    run: (isCurrent: () => boolean, performance: LoadPerformanceDetails) => Promise<void>,
  ): Promise<void> {
    const generation = entry.snapshot.generation
    const sdkEpoch = this.sdkEpoch
    const finishPerformanceEvent = startSessionLoadPerformanceEvent({
      operation: kind === "prefetch" ? "session-prefetch" : `session-messages.${kind}`,
      caller: kind,
    })
    const isCurrent = () => (
      !this.disposed
      && this.sdkEpoch === sdkEpoch
      && entry.snapshot.generation === generation
      && this.childStores.getChild(target.directory) === store
    )
    const performance = { retryCount: 0, recordCount: 0 }
    this.patchEntry(entry, { status: "loading", loadingKind: kind, error: null })
    let loadPromise: Promise<void>
    try {
      loadPromise = run(isCurrent, performance)
    } catch (error) {
      loadPromise = Promise.reject(error)
    }
    const promise = loadPromise
      .then(() => finishPerformanceEvent(isCurrent() ? "complete" : "stale", performance))
      .catch((error: unknown) => {
        if (!isCurrent()) {
          finishPerformanceEvent("stale", performance)
          return
        }
        finishPerformanceEvent("error", performance)
        this.patchEntry(entry, {
          status: "error",
          loadingKind: null,
          error: toLoadError(error),
        })
      })
      .finally(() => {
        if (entry.inflight === promise) entry.inflight = null
        this.scheduleCacheRetention(target.directory)
      })
    entry.inflight = promise
    return promise
  }

  private async loadInitial(
    target: SessionMessageTarget,
    entry: LoaderEntry,
    store: { getState: () => DirectoryStore; setState: DirectoryStoreSetter },
    isCurrent: () => boolean,
    performance?: LoadPerformanceDetails,
    foreground = true,
    opening = foreground,
  ): Promise<void> {
    const epoch = entry.historyEpoch
    const held = store.getState().message[target.sessionID] ?? []
    const storeMessageCount = held.length
    const coldNavigation = (entry.evicted || held.every((message) => isUndelivered(message, entry.optimistic))) && !this.historyReaders.get(this.keyFor(target))
    const machineOpen = coldNavigation && opening && nodeIdOfLocation(target.directory) !== null
    const wholeWindow = coldNavigation && opening && !machineOpen && !isConstrainedRuntime()
    const firstLimit = machineOpen ? STALE_HISTORY_TAIL_LIMIT : wholeWindow
      ? Math.max(entry.snapshot.limit, storeMessageCount, MAX_MESSAGE_PAGE_SIZE)
      : Math.max(entry.snapshot.limit, storeMessageCount, getInitialPageSize())
    retireDeliveredShadows(held, entry.optimistic)
    if (foreground) void readOpeningInbox(target.sessionID, entry, store, isCurrent, () => this.readInbox(target))
    const firstPage = await this.fetchPage(target, firstLimit, undefined, "initial-page", performance, wholeWindow)
    if (!isCurrent() || (coldNavigation && !isConstrainedRuntime() && canShowBeforeWindow(firstPage) && !this.publishWindow(target, entry, store, firstPage, epoch, true, isCurrent))) return
    const extended = await this.extendWindow(target, firstPage, coldNavigation && !machineOpen
      ? { isSatisfied: (window) => hasInitialTurns(window.session), targetTurns: INITIAL_USER_TURNS }
      : { isSatisfied: (window) => hasUserMessage(window.session), targetTurns: 1 }, isCurrent, performance)
    if (!extended) return
    const window = wholeWindow ? trimToColdWindow(extended, getInitialPageSize()) : extended
    const acceptedPage = fitPageToCachedWindow(store.getState(), target.sessionID, window, Boolean(resolveSessionRevertMessageID(store.getState().session, target.sessionID)))
    if (!this.publishWindow(target, entry, store, acceptedPage, epoch, false, isCurrent)) return
    if (machineOpen && !acceptedPage.complete) {
      const fill = Symbol()
      const sdkEpoch = this.sdkEpoch
      entry.fillingWindow = fill
      void entry.inflight?.then(async () => {
        const seen = new Set<string>()
        while (!this.disposed && this.sdkEpoch === sdkEpoch && entry.fillingWindow === fill && this.childStores.getChild(target.directory) === store
          && entry.snapshot.cursor && !entry.snapshot.complete && !seen.has(entry.snapshot.cursor)) {
          const messages = (store.getState().message[target.sessionID] ?? []).filter((message) => !isUndelivered(message, entry.optimistic))
          if (messages.length >= getInitialWindowMaxRecords() || hasInitialTurns(messages)) return
          seen.add(entry.snapshot.cursor)
          await this.loadOlderPage(target, "opening")
        }
      })
    }
  }

  private publishWindow(target: SessionMessageTarget, entry: LoaderEntry, store: { getState: () => DirectoryStore; setState: DirectoryStoreSetter }, page: FetchedPage, epoch: number, filling: boolean, isCurrent: () => boolean): boolean {
    const committed = this.commitPage(target, entry, store, page, "initial", isCurrent)
    if (!committed || !isCurrent()) return false
    entry.evicted = false
    entry.verifiedEpoch = Math.max(entry.verifiedEpoch, epoch)
    this.patchEntry(entry, { ...windowCoverage(page, committed.messages.length), status: filling ? entry.snapshot.status : "ready", loadingKind: filling ? entry.snapshot.loadingKind : null, error: null })
    this.persistCoverage(target, entry.snapshot)
    return true
  }

  private extendWindow(target: SessionMessageTarget, firstPage: FetchedPage, goal: { isSatisfied: (window: FetchedPage) => boolean; targetTurns: number }, isCurrent: () => boolean, performance?: LoadPerformanceDetails): Promise<FetchedPage | null> {
    return extendWindow(firstPage, goal, getInitialWindowMaxRecords(), (limit, cursor) => this.fetchPage(target, limit, cursor, "initial-page", performance), isCurrent)
  }

  private async readSettledIDs(target: SessionMessageTarget, candidates: readonly string[]): Promise<string[]> {
    return candidates.length > 0 ? idsOutsideInbox(candidates, await this.readInbox(target)) : []
  }

  private async readInbox(target: SessionMessageTarget): Promise<readonly PendingInboxMessage[] | null> {
    return this.sdk.getSessionInbox?.(target.sessionID, target.directory).catch(() => null) ?? null
  }

  private async reconcilePrefetchedInbox(
    target: SessionMessageTarget,
    entry: LoaderEntry,
    store: { getState: () => DirectoryStore; setState: DirectoryStoreSetter },
  ): Promise<void> {
    const generation = entry.snapshot.generation
    const sdkEpoch = this.sdkEpoch
    const isCurrent = () => (
      !this.disposed
      && this.sdkEpoch === sdkEpoch
      && entry.snapshot.generation === generation
      && this.childStores.getChild(target.directory) === store
    )
    const candidates = inboxCandidateIDs(store.getState().message[target.sessionID] ?? [], entry.optimistic)
    const items = await readOpeningInbox(target.sessionID, entry, store, isCurrent, () => this.readInbox(target))
    const settled = idsOutsideInbox(candidates, items)
    if (settled.length && isCurrent()) return this.refreshTail(target, STALE_HISTORY_TAIL_LIMIT, settled)
  }

  private async fetchPage(
    target: SessionMessageTarget,
    requestedLimit: number,
    cursor?: string,
    caller: "initial-page" | "older" | "refresh" = "initial-page",
    performance?: LoadPerformanceDetails, coldWindow?: boolean,
  ): Promise<FetchedPage> {
    const limit = Math.min(Math.max(1, requestedLimit), MAX_MESSAGE_PAGE_SIZE)
    const finishPagePerformance = startSessionLoadPerformanceEvent({
      operation: "session-messages.page",
      caller,
      requestLimit: limit,
      cursorPresent: cursor !== undefined,
    })
    let attempts = 0
    let recordCount = 0
    try {
      const page = await retry(async () => {
        attempts += 1
        return this.sdk.getSessionMessages(target.sessionID, { limit, cursor, partShells: true, coldWindow }, target.directory)
      })
      const records = page.items.filter((record) => Boolean(record?.info?.id))
      recordCount = records.length
      if (performance) performance.recordCount += recordCount
      const session = records.map((record) => record.info).reverse()
      const partsByMessageID = new Map<string, Part[]>()
      for (const record of records) {
        partsByMessageID.set(record.info.id, filterIdentifiedParts(record.parts ?? []))
      }
      const nextCursor = page.cursor?.next
      finishPagePerformance("complete", { retryCount: Math.max(0, attempts - 1), recordCount })
      return { session, partsByMessageID, cursor: nextCursor, complete: !nextCursor }
    } catch (error) {
      finishPagePerformance("error", { retryCount: Math.max(0, attempts - 1), recordCount })
      throw error
    } finally {
      if (performance) performance.retryCount += Math.max(0, attempts - 1)
    }
  }

  private commitPage(
    target: SessionMessageTarget,
    entry: LoaderEntry,
    store: { getState: () => DirectoryStore; setState: DirectoryStoreSetter },
    page: FetchedPage,
    mode: "merge" | "prepend" | "replace" | "initial",
    isCurrent: () => boolean,
    heldBeforeRead: ReadonlyMap<string, number> = new Map(),
    settled: readonly string[] = [],
  ): { messages: Message[] } | null {
    if (!isCurrent()) return null
    const current = store.getState()
    const echoed = withoutEchoedOptimisticRecords(current, target.sessionID, page, entry.optimistic)
    const waiting = withoutUndeliveredOutsidePage(echoed, target.sessionID, page, settled)
    const state = mode === "replace"
      ? withoutHistoryOutsideWindow(waiting, target.sessionID, page, entry.optimistic, heldBeforeRead)
      : waiting
    const materialized = materializeFetchedSessionPage(state, target.sessionID, page, entry.optimistic, mode)
    if (!isCurrent()) return null
    const messagesChanged = materialized.message !== current.message
    const partsChanged = materialized.part !== current.part
    if (messagesChanged || partsChanged) {
      store.setState({
        ...(messagesChanged ? { message: materialized.message } : {}),
        ...(partsChanged ? { part: materialized.part } : {}),
      })
    }
    return { messages: materialized.messages }
  }

  private persistCoverage(target: SessionMessageTarget, state: SessionMessageLoadState): void {
    setSessionPrefetch({
      directory: target.directory,
      sessionID: target.sessionID,
      limit: state.limit,
      cursor: state.cursor,
      complete: state.complete,
      at: state.updatedAt,
      runtimeKey: this.runtimeKey,
    })
  }
}

type DirectoryStoreSetter = (
  partial: Partial<DirectoryStore> | ((state: DirectoryStore) => Partial<DirectoryStore> | DirectoryStore),
) => void

let imperativeLoader: SessionMessageLoader | null = null

export function setImperativeSessionMessageLoader(loader: SessionMessageLoader | null): void {
  imperativeLoader = loader
}

export function getImperativeSessionMessageLoader(): SessionMessageLoader | null {
  return imperativeLoader
}
