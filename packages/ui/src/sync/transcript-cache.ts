import { z } from "zod"
import type { Message, Part } from "@/lib/opencode/model"
import { olderMessagesCursor } from "@/lib/opencode/messageCursor"
import { compactHistoryPart, historyPartImageBytes } from "@/lib/opencode/history-image"


export type CachedTranscriptRecord = { info: Message; parts: Part[] }

const DATABASE = "openchamber-transcripts"
const DATABASE_VERSION = 1
const STORE = "transcripts"
const SAVED_AT_INDEX = "savedAt"
const TRANSCRIPT_CACHE_SCHEMA = 1
const TRANSCRIPT_CACHE_MAX_RECORDS = 30

const recordKey = (runtimeKey: string, sessionID: string): string => `${runtimeKey}\n${sessionID}`

let databasePromise: Promise<IDBDatabase | null> | null = null

const openDatabase = (): Promise<IDBDatabase | null> => {
  if (databasePromise) return databasePromise
  databasePromise = new Promise<IDBDatabase | null>((resolve) => {
    const factory = globalThis.indexedDB
    if (!factory) {
      resolve(null)
      return
    }
    let request: IDBOpenDBRequest
    try {
      request = factory.open(DATABASE, DATABASE_VERSION)
    } catch {
      resolve(null)
      return
    }
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: "key" }).createIndex(SAVED_AT_INDEX, "savedAt")
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => resolve(null)
    request.onblocked = () => resolve(null)
  })
  return databasePromise
}

const cachedMessageFields = z.looseObject({
  id: z.string().min(1),
  sessionID: z.string().min(1),
  role: z.string().min(1),
  time: z.looseObject({ created: z.number() }),
})

const cachedPartFields = z.looseObject({
  id: z.string().min(1),
  sessionID: z.string().min(1),
  messageID: z.string().min(1),
  type: z.string().min(1),
})

const cachedMessageSchema = z.custom<Message>((value) => cachedMessageFields.safeParse(value).success)
const cachedPartSchema = z.custom<Part>((value) => cachedPartFields.safeParse(value).success)

const storedRecordSchema = z.object({
  key: z.string(),
  schema: z.literal(TRANSCRIPT_CACHE_SCHEMA),
  runtimeKey: z.string(),
  sessionID: z.string(),
  savedAt: z.number(),
  records: z.array(z.object({ info: cachedMessageSchema, parts: z.array(cachedPartSchema) })),
})

type StoredRecord = z.infer<typeof storedRecordSchema>

const requestResult = <T>(request: IDBRequest<T>): Promise<T> => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error ?? new Error("Transcript cache request failed."))
})

const startsAtPrompt = (messages: readonly { role: string }[], start = 0): boolean => {
  let index = start
  while (index < messages.length && messages[index].role === "synthetic") index += 1
  return index < messages.length && messages[index].role === "user"
}

const belongsTo = (stored: StoredRecord, runtimeKey: string, sessionID: string): boolean =>
  stored.runtimeKey === runtimeKey && stored.sessionID === sessionID && stored.records.every(({ info, parts }) => (
    info.sessionID === sessionID && parts.every((part) => part.sessionID === sessionID && part.messageID === info.id)
  ))

const deleteKey = (database: IDBDatabase, key: string): void => {
  void requestResult(database.transaction(STORE, "readwrite").objectStore(STORE).delete(key)).catch(() => undefined)
}

export const readCachedTranscript = async (runtimeKey: string, sessionID: string): Promise<CachedTranscriptRecord[] | null> => {
  const database = await openDatabase()
  if (!database) return null
  const key = recordKey(runtimeKey, sessionID)
  try {
    const raw = await requestResult(database.transaction(STORE, "readonly").objectStore(STORE).get(key))
    if (raw === undefined) return null
    const parsed = storedRecordSchema.safeParse(raw)
    if (!parsed.success || !belongsTo(parsed.data, runtimeKey, sessionID) || !startsAtPrompt(parsed.data.records.map(({ info }) => info))) {
      deleteKey(database, key)
      return null
    }
    return parsed.data.records.map(({ info, parts }) => ({
      info,
      parts: parts.map(compactHistoryPart),
    }))
  } catch {
    return null
  }
}

let writeChain: Promise<void> = Promise.resolve()

const pruneTranscripts = (database: IDBDatabase): Promise<void> => new Promise((resolve, reject) => {
  const transaction = database.transaction(STORE, "readwrite")
  transaction.oncomplete = () => resolve()
  transaction.onerror = () => reject(transaction.error ?? new Error("Transcript cache prune failed."))
  transaction.onabort = () => reject(transaction.error ?? new Error("Transcript cache prune aborted."))
  const store = transaction.objectStore(STORE)
  const countRequest = store.count()
  countRequest.onsuccess = () => {
    let excess = countRequest.result - TRANSCRIPT_CACHE_MAX_RECORDS
    if (excess <= 0) return
    const cursorRequest = store.index(SAVED_AT_INDEX).openKeyCursor()
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result
      if (!cursor || excess <= 0) return
      store.delete(cursor.primaryKey)
      excess -= 1
      cursor.continue()
    }
  }
})

const enqueue = (operation: (database: IDBDatabase) => Promise<void>): Promise<void> => {
  writeChain = writeChain.then(async () => {
    const database = await openDatabase()
    if (database) await operation(database)
  }).catch(() => undefined)
  return writeChain
}

export const writeCachedTranscript = (runtimeKey: string, sessionID: string, records: readonly CachedTranscriptRecord[]): Promise<void> =>
  enqueue(async (database) => {
    const record = { key: recordKey(runtimeKey, sessionID), schema: TRANSCRIPT_CACHE_SCHEMA, runtimeKey, sessionID, savedAt: Date.now(), records }
    await requestResult(database.transaction(STORE, "readwrite").objectStore(STORE).put(record))
    await pruneTranscripts(database)
  })

export const forgetCachedTranscript = (runtimeKey: string, sessionID: string): Promise<void> =>
  enqueue((database) => requestResult(database.transaction(STORE, "readwrite").objectStore(STORE).delete(recordKey(runtimeKey, sessionID))).then(() => undefined))

const cachedObjects = new WeakSet<object>()

export const markCachedTranscript = (records: readonly CachedTranscriptRecord[]): void => {
  for (const { info, parts } of records) {
    cachedObjects.add(info)
    for (const part of parts) cachedObjects.add(part)
  }
}

export const isCachedTranscriptRecord = (record: Message | Part): boolean => cachedObjects.has(record)

type TranscriptState = { message: Record<string, Message[]>; part: Record<string, Part[]> }

type ServerPage = { session: readonly Message[]; partsByMessageID: ReadonlyMap<string, readonly Part[]> }

const sameRecord = (cached: unknown, server: unknown): boolean => JSON.stringify(cached) === JSON.stringify(server)

const confirmParts = (parts: readonly Part[], server: readonly Part[] | undefined): boolean => {
  if (!server || parts.length !== server.length || !parts.every((candidate, index) => (
    historyPartImageBytes(candidate) === 0 && sameRecord(candidate, server[index])
  ))) return false
  for (const candidate of parts) cachedObjects.delete(candidate)
  return true
}

export const withoutCachedTranscript = <S extends TranscriptState>(state: S, sessionID: string, page: ServerPage): S => {
  const held = state.message[sessionID]
  if (!held) return state
  let part: Record<string, Part[]> | null = null
  for (const message of held) {
    const parts = state.part[message.id]
    if (!parts?.some((candidate) => cachedObjects.has(candidate))) continue
    if (confirmParts(parts, page.partsByMessageID.get(message.id))) continue
    part ??= { ...state.part }
    const live = parts.filter((candidate) => !cachedObjects.has(candidate))
    if (live.length > 0) part[message.id] = live
    else delete part[message.id]
  }
  const kept = held.filter((message) => !cachedObjects.has(message))
  if (kept.length === held.length && !part) return state
  return { ...state, message: { ...state.message, [sessionID]: kept }, part: part ?? state.part }
}

type FetchedWindow = { session: Message[]; partsByMessageID: Map<string, Part[]>; cursor: string | undefined; complete: boolean }

type HeldSession = { message: Record<string, Message[]>; session: readonly { id: string; revert?: unknown }[] }

export const fitPageToCachedWindow = <P extends FetchedWindow>(state: HeldSession, sessionID: string, page: P): P => {
  if (state.session.find((session) => session.id === sessionID)?.revert) return page
  const firstCached = (state.message[sessionID] ?? []).find((message) => cachedObjects.has(message))
  const start = firstCached ? page.session.findIndex((message) => message.id === firstCached.id) : -1
  if (start <= 0 || !startsAtPrompt(page.session, start)) return page
  const session = page.session.slice(start)
  const kept = new Set(session.map((message) => message.id))
  const partsByMessageID = new Map([...page.partsByMessageID].filter(([messageID]) => kept.has(messageID)))
  return { ...page, session, partsByMessageID, cursor: olderMessagesCursor(session[0].id), complete: false }
}
