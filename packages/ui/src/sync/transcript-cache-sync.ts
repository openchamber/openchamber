import type { StoreApi } from "zustand"
import type { Message, Part } from "@/lib/opencode/model"
import { historyPartImageBytes } from "@/lib/opencode/history-image"
import { captureRuntimeInstance, getRuntimeKey } from "@/lib/runtime-switch"
import { afterDelay } from "@/lib/timing/afterDelay"
import { reportStartupContentReady } from "@/lib/startupContentSignal"
import { isOpencodeNotFound, opencodeClient } from "@/lib/opencode/client"
import { nodeIdOfLocation, upstreamRootDirectory } from "@/lib/locations/location"
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import { isLocationNotFoundError } from "@/lib/opencode/location-errors"
import type { DirectoryStore } from "./child-store"
import { isPendingInboxMessage, isUnechoedOptimistic } from "./optimistic"
import { getInitialPageSize } from "./session-message-loader"
import {
  type CachedTranscriptRecord,
  forgetCachedTranscript,
  isCachedTranscriptRecord,
  markCachedTranscript,
  readCachedTranscript,
  writeCachedTranscript,
} from "./transcript-cache"

type Target = { directory: string; sessionID: string }

type Stores = {
  ensureChild(directory: string, options: { bootstrap: false }): StoreApi<DirectoryStore>
}

type HistoryCoverage = { coversHistory(target: Target): boolean }

type SeedRequest = {
  store: StoreApi<DirectoryStore>
  loader: HistoryCoverage
  target: Target
  isCurrent: () => boolean
}

const CACHED_USER_TURNS = 10
const CACHED_MAX_RECORDS = 300
const CACHED_MAX_CHARS = 1_500_000
const WRITE_THROTTLE_MS = 1_000

export const seedTranscriptFromCache = (request: SeedRequest): Promise<void> => seedFromCache(request).finally(reportStartupContentReady)

async function seedFromCache({ store, loader, target, isCurrent }: SeedRequest): Promise<void> {
  const runtimeKey = getRuntimeKey()
  if (store.getState().message[target.sessionID] !== undefined) return
  const records = await readCachedTranscript(runtimeKey, target.sessionID)
  if (!records || records.length === 0 || !isCurrent() || getRuntimeKey() !== runtimeKey) return
  const current = store.getState()
  if (current.message[target.sessionID] !== undefined || loader.coversHistory(target)) return
  markCachedTranscript(records)
  const part = { ...current.part }
  for (const { info, parts } of records) part[info.id] ??= parts
  store.setState({ message: { ...current.message, [target.sessionID]: records.map(({ info }) => info) }, part })
}

const isSettled = (message: Message): boolean => {
  if (isPendingInboxMessage(message) || isUnechoedOptimistic(message)) return false
  if (message.role === "assistant") return message.time.completed !== undefined
  if (message.role === "shell") return message.status !== "running"
  if (message.role === "compaction") return message.status !== "running"
  return true
}

const lastConversationRole = (messages: readonly Message[]): Message["role"] | undefined => {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const role = messages[index].role
    if (role === "user" || role === "assistant") return role
  }
  return undefined
}

const tailStart = (messages: readonly Message[], turns: number, records: number): number | null => {
  const floor = Math.max(0, messages.length - CACHED_MAX_RECORDS)
  const recordFloor = records > 0 ? Math.max(floor, messages.length - records) : messages.length
  let promptStart = -1
  let prompts = 0
  for (let index = messages.length - 1; index >= floor; index -= 1) {
    if (messages[index].role !== "user") continue
    promptStart = index
    prompts += 1
    if (prompts >= turns && index <= recordFloor) break
  }
  if (promptStart < 0) return null
  let start = promptStart
  while (start > 0 && messages[start - 1].role === "synthetic") start -= 1
  return start
}

const fitsTranscriptCache = (records: readonly CachedTranscriptRecord[]): boolean => {
  let attachmentChars = 0
  let binaryBytes = 0
  for (const { parts } of records) {
    for (const part of parts) {
      if (part.type === "file") attachmentChars += part.url?.length ?? 0
      binaryBytes += historyPartImageBytes(part)
      if (attachmentChars + binaryBytes > CACHED_MAX_CHARS) return false
    }
  }
  return JSON.stringify(records).length + binaryBytes <= CACHED_MAX_CHARS
}

export function buildCachedTranscript(
  state: Pick<DirectoryStore, "message" | "part" | "session_status">,
  sessionID: string,
): CachedTranscriptRecord[] | "unsettled" | "too-large" {
  const messages = state.message[sessionID] ?? []
  const status = state.session_status[sessionID]?.type
  if ((status && status !== "idle") || lastConversationRole(messages) !== "assistant" || !messages.every(isSettled)) return "unsettled"
  const firstPage = getInitialPageSize()
  for (let turns = CACHED_USER_TURNS; turns >= 1; turns = turns === 1 ? 0 : Math.ceil(turns / 2)) {
    const start = tailStart(messages, turns, turns === CACHED_USER_TURNS ? firstPage : 0)
    if (start === null) return "too-large"
    const records = messages.slice(start).map((info) => ({ info, parts: state.part[info.id] ?? [] }))
    if (fitsTranscriptCache(records)) return records
  }
  return "too-large"
}

const pendingFlushes = new Set<() => void>()

const flushPending = (): void => {
  for (const flush of [...pendingFlushes]) flush()
}

globalThis.window?.addEventListener("pagehide", flushPending, { capture: true })
globalThis.document?.addEventListener("visibilitychange", () => {
  if (globalThis.document?.visibilityState === "hidden") flushPending()
})

const tailMessages = (messages: readonly Message[]): readonly Message[] => messages.slice(-CACHED_MAX_RECORDS)

const tailParts = (state: Pick<DirectoryStore, "part">, messages: readonly Message[]): (Part[] | undefined)[] =>
  tailMessages(messages).map((message) => state.part[message.id])

const tailChanged = (part: Record<string, Part[]>, previous: Record<string, Part[]>, messages: readonly Message[]): boolean =>
  tailMessages(messages).some((message) => part[message.id] !== previous[message.id])

type LoadOutcome = {
  getSnapshot(target: Target): { status: string; error: Error | null }
  subscribe(target: Target, listener: () => void): () => void
  ensure(target: Target, options: { reason: "navigation"; force?: boolean }): Promise<void>
}
type NavigationLoader = HistoryCoverage & LoadOutcome
export type MissingSessionHandler = (identity: { runtimeKey: string; directory: string; sessionId: string }) => void

type SessionRead = {
  loader: LoadOutcome
  store: { getState(): Pick<DirectoryStore, "message"> }
  target: Target
  runtimeKey: string
  onMissing: MissingSessionHandler
  schedule?: (ms: number, run: () => void) => (() => void) | void
}

const READ_RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000]

const pendingReadRetries = new Map<string, () => void>()

const showsCachedRows = (read: SessionRead): boolean =>
  read.store.getState().message[read.target.sessionID]?.some((message) => isCachedTranscriptRecord(message)) === true

const whenReadSettles = (loader: LoadOutcome, target: Target, run: () => void): void => {
  if (loader.getSnapshot(target).status !== "loading") return run()
  const stop = loader.subscribe(target, () => {
    if (loader.getSnapshot(target).status === "loading") return
    stop()
    run()
  })
}

export function settleSessionRead(read: SessionRead, attempt = 0): void {
  whenReadSettles(read.loader, read.target, () => {
    const { status, error } = read.loader.getSnapshot(read.target)
    if (status !== "error") return
    if (isOpencodeNotFound(error) && !isLocationNotFoundError(error ?? undefined)) {
      const { directory, sessionID } = read.target
      const node = nodeIdOfLocation(directory)
      const isCurrent = captureRuntimeInstance()
      const confirm = () => {
        const owner = useGlobalSessionsStore.getState().entityById.get(sessionID)
        if (isCurrent() && (!owner || resolveGlobalSessionDirectory(owner) === directory)) {
          read.onMissing({ runtimeKey: read.runtimeKey, directory, sessionId: sessionID })
        }
      }
      if (node) {
        void opencodeClient.getSession(sessionID, upstreamRootDirectory(`node:${node}`)).catch((detailError: Error) => {
          if (isOpencodeNotFound(detailError) && !isLocationNotFoundError(detailError)) confirm()
          else if (isCurrent()) scheduleReadRetry(read, attempt)
        })
      } else confirm()
      return
    }
    scheduleReadRetry(read, attempt)
  })
}

function scheduleReadRetry(read: SessionRead, attempt: number): void {
  const delay = READ_RETRY_DELAYS_MS[attempt]
  if (delay === undefined || !showsCachedRows(read)) return
  const key = `${read.runtimeKey}\n${read.target.directory}\n${read.target.sessionID}`
  pendingReadRetries.get(key)?.()
  let cancelled = false
  const cancelTimer = (read.schedule ?? afterDelay)(delay, () => {
    if (cancelled) return
    pendingReadRetries.delete(key)
    if (getRuntimeKey() !== read.runtimeKey || !showsCachedRows(read)) return
    void read.loader.ensure(read.target, { force: true, reason: "navigation" }).then(() => settleSessionRead(read, attempt + 1))
  })
  pendingReadRetries.set(key, () => {
    cancelled = true
    cancelTimer?.()
  })
}

export async function openSessionMessages(stores: Stores, loader: NavigationLoader, target: Target, onMissing: MissingSessionHandler): Promise<void> {
  const runtimeKey = getRuntimeKey()
  const store = stores.ensureChild(target.directory, { bootstrap: false })
  void seedTranscriptFromCache({ store, loader, target, isCurrent: captureRuntimeInstance() })
  await loader.ensure(target, { reason: "navigation" })
  settleSessionRead({ loader, store, target, runtimeKey, onMissing })
}

export { isCachedTranscriptRecord } from "./transcript-cache"

type WrittenTail = { messages: Message[]; parts: (Part[] | undefined)[]; status: unknown }

const sameTail = (written: WrittenTail | null, next: WrittenTail): boolean => Boolean(
  written
  && written.messages === next.messages
  && written.status === next.status
  && next.parts.every((value, index) => value === written.parts[index]),
)

export function watchTranscriptForCache({ stores, loader, target }: { stores: Stores; loader: HistoryCoverage; target: Target }): () => void {
  const runtimeKey = getRuntimeKey()
  const store = stores.ensureChild(target.directory, { bootstrap: false })
  let written: WrittenTail | null = null
  let cancelPending: (() => void) | null = null

  const write = () => {
    cancelPending?.()
    cancelPending = null
    pendingFlushes.delete(write)
    if (getRuntimeKey() !== runtimeKey || !loader.coversHistory(target)) return
    const state = store.getState()
    const messages = state.message[target.sessionID]
    if (!messages) return
    const next = { messages, parts: tailParts(state, messages), status: state.session_status[target.sessionID] }
    if (sameTail(written, next)) return
    const records = messages.length === 0 ? "too-large" : buildCachedTranscript(state, target.sessionID)
    if (records === "unsettled") return
    written = next
    void (records === "too-large"
      ? forgetCachedTranscript(runtimeKey, target.sessionID)
      : writeCachedTranscript(runtimeKey, target.sessionID, records))
  }

  const schedule = () => {
    if (cancelPending) return
    cancelPending = afterDelay(WRITE_THROTTLE_MS, write)
    pendingFlushes.add(write)
  }

  const unsubscribe = store.subscribe((state, previous) => {
    const messages = state.message[target.sessionID]
    if (
      messages !== previous.message[target.sessionID]
      || state.session_status[target.sessionID] !== previous.session_status[target.sessionID]
      || (state.part !== previous.part && messages && tailChanged(state.part, previous.part, messages))
    ) schedule()
  })
  schedule()
  return () => {
    unsubscribe()
    if (cancelPending) write()
  }
}
