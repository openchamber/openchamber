import { describe, expect, test } from "bun:test"
import type { MessagePage } from "@/lib/opencode/client"
import { translateWireEvent } from "@/lib/opencode/events"
import { projectInboxMessage, type InboxMessageItem } from "@/lib/opencode/projection"
import { isWaitingSteer, type Message, type Part, type Session, type UserMessage } from "@/lib/opencode/model"
import { ChildStoreManager } from "./child-store"
import { applyDirectoryEvent } from "./event-reducer"
import { SessionMessageLoader, type SessionMessagePageSource } from "./session-message-loader"
import { clearSessionPrefetch, setSessionPrefetch } from "./session-prefetch-cache"
import { markCachedTranscript } from "./transcript-cache"
import { olderMessagesCursor } from "@/lib/opencode/messageCursor"
import {
  createFirstVisibleSessionPerformanceTracker,
  startSessionLoadPerformanceEvent,
} from "./session-load-performance"

const createRecord = (sessionID: string, id = "msg_1", created = 1, role: Message["role"] = "user") => ({
  info: { id, sessionID, role, time: { created } } as Message,
  parts: [{ id: `part_${id}`, messageID: id, sessionID, type: "text", text: "hello" }] as Part[],
})

const deferred = <T>() => {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((next, fail) => {
    resolve = next
    reject = fail
  })
  return { promise, resolve, reject }
}

const response = (items: ReturnType<typeof createRecord>[], cursor?: string): MessagePage => ({
  // Fixtures read oldest first; OpenCode's default message page is newest first.
  items: [...items].reverse(),
  cursor: cursor ? { next: cursor } : {},
})

/** The adapter rejects; the loader only ever sees a thrown error with a status. */
const failure = (status: number, message: string): never => {
  throw Object.assign(new Error(`session.messages failed (${status}): ${message}`), { status })
}

type PageRequest = { sessionID: string; directory?: string; limit?: number; cursor?: string }

/** A pending inbox item as `session.inbox.list` answers it. */
type InboxFixture = InboxMessageItem & { id: string; sessionID: string; time: { created: number }; delivery: "steer" | "queue" }

const createLoader = (
  getPage: (input: PageRequest) => Promise<MessagePage>,
  getInbox?: (sessionID: string, directory?: string | null) => Promise<readonly InboxFixture[]>,
) => {
  const childStores = new ChildStoreManager()
  const sdk: SessionMessagePageSource = {
    getSessionMessages: (
      sessionID: string,
      options?: { limit?: number; cursor?: string },
      directory?: string | null,
    ) => getPage({ sessionID, directory: directory ?? undefined, limit: options?.limit, cursor: options?.cursor }),
  }
  // The client projects each pending item the way the live event does.
  if (getInbox) {
    sdk.getSessionInbox = async (sessionID, directory) => (await getInbox(sessionID, directory)).flatMap((item) => {
      const projected = projectInboxMessage(item, { sessionID, messageID: item.id, created: item.time.created })
      return projected ? [projected] : []
    })
  }
  const loader = new SessionMessageLoader(childStores, { sdk, runtimeKey: "runtime-a" })
  return { childStores, loader }
}

describe("SessionMessageLoader", () => {
  test("requests history while a pending prompt's inbox read is outstanding and reuses the result", async () => {
    const target = { directory: "/nodes/aaaaaaaaaaaa/repo", sessionID: "machine-inbox" }
    const history = createRecord(target.sessionID, "history")
    const pending = { ...history.info, id: "pending", role: "user", pending: true } as UserMessage
    const inbox = deferred<InboxFixture[]>()
    let inboxReads = 0
    let historyReads = 0
    const { loader, childStores } = createLoader(async () => { historyReads++; return response([history]) }, () => {
      inboxReads++
      return inbox.promise
    })
    const store = childStores.ensureChild(target.directory, { bootstrap: false })
    store.setState({ message: { [target.sessionID]: [pending] } })
    const opening = loader.ensure(target, { force: true, reason: "navigation" })
    expect(historyReads).toBe(1)
    await new Promise((resolve) => setImmediate(resolve))
    expect(messageIDs(childStores, target)).toEqual(["history", "pending"])
    inbox.reject(new Error("machine inbox offline"))
    await opening
    expect(inboxReads).toBe(1)
    expect(messageIDs(childStores, target)).toEqual(["history", "pending"])
    loader.dispose()
    childStores.disposeAll()
  })
  test("confirms a queued prompt delivered between the history and inbox snapshots", async () => {
    const target = { directory: "/nodes/aaaaaaaaaaaa/repo", sessionID: "machine-delivery" }
    const history = createRecord(target.sessionID, "history")
    const delivered = createRecord(target.sessionID, "pending", 2)
    const pending = { ...delivered.info, pending: true } as UserMessage
    const inbox = deferred<InboxFixture[]>()
    let historyReads = 0
    let inboxReads = 0
    const { loader, childStores } = createLoader(async () => response(++historyReads === 1 ? [history] : [history, delivered]), () => {
      inboxReads++
      return inbox.promise
    })
    const store = childStores.ensureChild(target.directory, { bootstrap: false })
    store.setState({ message: { [target.sessionID]: [pending] } })
    const opening = loader.ensure(target, { force: true, reason: "navigation" })
    await new Promise((resolve) => setImmediate(resolve))
    expect(messageIDs(childStores, target)).toEqual(["history", "pending"])
    inbox.resolve([])
    await opening
    expect(historyReads).toBe(2)
    expect(inboxReads).toBe(1)
    expect(store.getState().message[target.sessionID]).toEqual([history.info, delivered.info])
    loader.dispose()
    childStores.disposeAll()
  })
  test("shows the machine's latest turn while older history is still in flight", async () => {
    const target = { directory: "/nodes/aaaaaaaaaaaa/repo", sessionID: "machine-open" }
    const older = deferred<MessagePage>()
    const inbox = deferred<InboxFixture[]>()
    const requestedOlder = deferred<void>()
    const latest = Array.from({ length: 30 }, (_, i) => createRecord(target.sessionID, `latest_${i}`, i, i % 12 === 0 ? "user" : "assistant"))
    const first = createRecord(target.sessionID, "first")
    const limits: (number | undefined)[] = []
    const { loader, childStores } = createLoader(async ({ cursor, limit }) => {
      limits.push(limit)
      if (!cursor) return response(latest, "older")
      requestedOlder.resolve()
      return older.promise
    }, () => inbox.promise)
    const opening = loader.ensure(target, { reason: "navigation" })
    await requestedOlder.promise
    expect(limits).toEqual([30, 100])
    expect(messageIDs(childStores, target)).toEqual(latest.map((row) => row.info.id))
    expect(loader.getSnapshot(target).complete).toBe(false)
    older.resolve(response([first]))
    await loader.loadOlder(target)
    expect(messageIDs(childStores, target)).toEqual(["first", ...latest.map((row) => row.info.id)])
    expect(loader.getSnapshot(target).complete).toBe(true)
    loader.optimisticConfirm({ ...target, messageID: "cancelled", removed: true })
    inbox.resolve([{ id: "cancelled", sessionID: target.sessionID, type: "user", delivery: "queue", time: { created: 5 }, payload: { text: "no longer pending" } }])
    await opening
    expect(messageIDs(childStores, target)).not.toContain("cancelled")
    loader.dispose()
    childStores.disposeAll()
  })
  test("opening during a pressed row's background prepend still seeds its inbox", async () => {
    const target = { directory: "/nodes/aaaaaaaaaaaa/repo", sessionID: "press-open" }
    const requested = deferred<void>()
    const older = deferred<MessagePage>()
    const prompt = createRecord(target.sessionID)
    const { loader, childStores } = createLoader(async ({ cursor }) => {
      if (!cursor) return response([prompt], "older")
      requested.resolve()
      return older.promise
    }, async () => [{ id: "waiting", sessionID: target.sessionID, type: "user", delivery: "queue", time: { created: 3 }, payload: { text: "Waiting" } }])
    await loader.prefetch(target, { opening: true })
    await requested.promise
    const opened = loader.ensure(target, { reason: "navigation" })
    older.resolve(response([]))
    await opened
    expect(messageIDs(childStores, target)).toEqual([prompt.info.id, "waiting"])
    loader.dispose()
    childStores.disposeAll()
  })

  test("continues the opening window across a reconnect queued during the first prepend", async () => {
    const target = { directory: "/nodes/aaaaaaaaaaaa/repo", sessionID: "reconnect-prepend" }
    const first = createRecord(target.sessionID, "latest", 3)
    const middle = createRecord(target.sessionID, "middle", 2)
    const oldest = createRecord(target.sessionID, "oldest", 1)
    const started = deferred<void>()
    const held = deferred<MessagePage>()
    const finished = deferred<void>()
    const cursors: (string | undefined)[] = []
    const { loader, childStores } = createLoader(async ({ cursor }) => {
      cursors.push(cursor)
      if (!cursor) return response([first], "middle")
      if (cursor === "middle") { started.resolve(); return held.promise }
      finished.resolve()
      return response([oldest])
    })
    await loader.ensure(target, { reason: "navigation" })
    await started.promise
    const refresh = loader.refreshTail(target, 30)
    held.resolve(response([middle], "oldest"))
    await refresh
    await finished.promise
    await loader.loadOlder(target)
    expect(cursors.filter((cursor) => cursor === "oldest")).toHaveLength(1)
    expect(messageIDs(childStores, target)).toEqual(["oldest", "middle", "latest"])
    loader.dispose()
    childStores.disposeAll()
  })

  test("preserves server order through clock skew, older pages, refresh and optimistic sends", async () => {
    const target = { directory: "/clock-skew", sessionID: "session-clock-skew" }
    const older = createRecord(target.sessionID, "msg_ffffOlder", 50_000)
    const first = createRecord(target.sessionID, "msg_ffffFirst", 100)
    const skewed = createRecord(target.sessionID, "msg_ffffReply", 40_000, "assistant")
    const second = createRecord(target.sessionID, "msg_0000Second", 200)
    const tail = [...Array.from({ length: 8 }, (_, i) => createRecord(target.sessionID, `padding-${i}`, 60 + i)), first, skewed, second]
    const tailIDs = tail.map((record) => record.info.id)
    const { childStores, loader } = createLoader(async ({ cursor }) => cursor
      ? response([older])
      : response(tail, "older"))
    const ids = () => childStores.getChild(target.directory)?.getState().message[target.sessionID].map((message) => message.id)

    await loader.ensure(target)
    expect(ids()).toEqual(tailIDs)
    const optimistic = createRecord(target.sessionID, "msg_0000Optimistic", 300)
    loader.optimisticAdd({ ...target, message: optimistic.info, parts: optimistic.parts })
    await loader.loadOlder(target)
    expect(ids()).toEqual([older.info.id, ...tailIDs, optimistic.info.id])
    await loader.refreshTail(target, 20)
    expect(ids()).toEqual([older.info.id, ...tailIDs, optimistic.info.id])
    loader.dispose()
    childStores.disposeAll()
  })

  test("refresh joins confirmed history when a pending inbox item was delivered while away", async () => {
    const target = { directory: "/inbox-gap", sessionID: "session-inbox-gap" }
    const history = createRecord(target.sessionID, "history", 1)
    const pending = { ...createRecord(target.sessionID, "queued", 2), info: { id: "queued", sessionID: target.sessionID, role: "synthetic", text: "hello", pending: true, time: { created: 2 } } satisfies Message }
    const delivered = { ...pending, info: { ...pending.info, pending: undefined, time: { created: 4 } } }
    const fetched = createRecord(target.sessionID, "fetched", 5, "assistant")
    const live = createRecord(target.sessionID, "live", 6)
    const refresh = deferred<MessagePage>()
    let calls = 0
    const { childStores, loader } = createLoader(async ({ cursor }) => {
      calls += 1
      if (calls === 1) return response([history, pending])
      if (cursor) return response([history])
      return refresh.promise
    })
    await loader.ensure(target)
    const loading = loader.refreshTail(target, 2)
    const store = childStores.getChild(target.directory)!
    store.setState({ message: { [target.sessionID]: [...store.getState().message[target.sessionID], live.info] } })
    refresh.resolve(response([delivered, fetched], "history-cursor"))
    await loading
    expect(store.getState().message[target.sessionID].map((message) => message.id)).toEqual(["history", "queued", "fetched", "live"])
    loader.dispose()
    childStores.disposeAll()
  })

  for (const cursor of [undefined, "older"]) {
    test(`a ${cursor ? "partial" : "complete"} refresh confirms an inbox prompt without moving it past its live reply`, async () => {
      const target = { directory: "/first-delivery", sessionID: `session-first-delivery-${cursor ?? "complete"}` }
      const prompt = createRecord(target.sessionID, "prompt", 2)
      const queued = projectInboxMessage({ type: "user", payload: { text: "hello" } }, {
        sessionID: target.sessionID, messageID: prompt.info.id, created: 1,
      })!
      const reply = createRecord(target.sessionID, "reply", 3, "assistant")
      const older = cursor ? [createRecord(target.sessionID, "older-reply", 0, "assistant").info] : []
      const page = deferred<MessagePage>()
      const { childStores, loader } = createLoader(() => page.promise)
      try {
        const store = childStores.ensureChild(target.directory, { bootstrap: false })
        store.setState({ message: { [target.sessionID]: [...older, queued.info] } })
        const refreshing = loader.refreshTail(target, 100)
        store.setState({ message: { [target.sessionID]: [...older, queued.info, reply.info] }, part: { reply: reply.parts } })
        page.resolve(response([prompt], cursor))
        await refreshing

        expect(store.getState().message[target.sessionID]).toEqual([...older, prompt.info, reply.info])
      } finally {
        loader.dispose()
        childStores.disposeAll()
      }
    })
  }

  test("initial history goes above a prompt sent while it loaded, even when an event already placed a fetched row", async () => {
    const target = { directory: "/initial-optimistic", sessionID: "session-initial-optimistic" }
    const history = [createRecord(target.sessionID, "first", 1), createRecord(target.sessionID, "reply", 2, "assistant")]
    const pending = deferred<MessagePage>()
    const { childStores, loader } = createLoader(() => pending.promise)
    const loading = loader.ensure(target)
    const prompt = createRecord(target.sessionID, "prompt", 3)
    loader.optimisticAdd({ ...target, message: prompt.info, parts: prompt.parts })
    const store = childStores.getChild(target.directory)!
    // A delayed update for a row the history read also returns.
    store.setState({ message: { [target.sessionID]: [...store.getState().message[target.sessionID], history[1].info] } })
    pending.resolve(response(history))
    await loading
    expect(messageIDs(childStores, target)).toEqual(["first", "reply", "prompt"])
    loader.dispose()
    childStores.disposeAll()
  })

  test("loads copied history when a fork notice arrived before navigation", async () => {
    const target = { directory: "/fork-repo", sessionID: "session-fork" }
    const prompt = createRecord(target.sessionID, "prompt", 1)
    const answer = {
      info: {
        id: "answer", sessionID: target.sessionID, role: "assistant" as const,
        time: { created: 2, completed: 3 }, agent: "build", providerID: "test", modelID: "test",
        finish: "stop" as const,
      },
      parts: [{ id: "answer-text", messageID: "answer", sessionID: target.sessionID, type: "text" as const, text: "Copied answer" }],
    }
    const notice: Message = {
      id: "fork-notice", sessionID: target.sessionID, role: "synthetic",
      time: { created: 4 }, text: "This conversation is a fork.", description: "Fork notice", pending: true,
    }
    let calls = 0
    const { childStores, loader } = createLoader(async () => {
      calls += 1
      return response([prompt, answer])
    })
    const store = childStores.ensureChild(target.directory, { bootstrap: false })
    store.setState({ message: { [target.sessionID]: [notice] } })

    expect(loader.coversHistory(target)).toBe(false)
    await loader.ensure(target, { reason: "navigation" })

    expect(calls).toBe(1)
    expect(loader.coversHistory(target)).toBe(true)
    expect(store.getState().message[target.sessionID]).toEqual([prompt.info, answer.info, notice])
    expect(store.getState().part[answer.info.id]).toEqual(answer.parts)

    await loader.ensure(target, { reason: "reactive" })
    expect(calls).toBe(1)
    expect(loader.getSnapshot(target).status).toBe("ready")
    loader.dispose()
    childStores.disposeAll()
  })

  test("initial history completes parts received while the request was pending", async () => {
    const pending = deferred<MessagePage>()
    const { childStores, loader } = createLoader(() => pending.promise)
    const target = { directory: "/initial-parts", sessionID: "session-initial-parts" }
    const record = createRecord(target.sessionID, "reply", 100, "assistant")
    const loading = loader.ensure(target)
    const store = childStores.getChild(target.directory)!
    store.setState({
      message: { [target.sessionID]: [record.info] },
      part: { [record.info.id]: [{ id: record.parts[0].id, messageID: record.info.id, sessionID: target.sessionID, type: "text", text: "hel" }] },
    })
    pending.resolve(response([record]))
    await loading
    expect(store.getState().part[record.info.id]).toEqual(record.parts)
    loader.dispose()
    childStores.disposeAll()
  })

  test("an event-only transcript stays retryable after its history read fails", async () => {
    const target = { directory: "/fork-retry", sessionID: "session-fork" }
    const notice: Message = {
      id: "fork-notice", sessionID: target.sessionID, role: "synthetic",
      time: { created: 2 }, text: "This conversation is a fork.", description: "Fork notice",
    }
    let unavailable = true
    const prompt = createRecord(target.sessionID, "prompt", 1)
    const { childStores, loader } = createLoader(async () => unavailable
      ? failure(400, "history unavailable")
      : response([prompt]))
    const store = childStores.ensureChild(target.directory, { bootstrap: false })
    store.setState({ message: { [target.sessionID]: [notice] } })

    await loader.ensure(target, { reason: "navigation" })

    expect(loader.getSnapshot(target).status).toBe("error")
    expect(loader.coversHistory(target)).toBe(false)
    expect(store.getState().message[target.sessionID]).toEqual([notice])

    unavailable = false
    await loader.ensure(target, { reason: "navigation" })

    expect(loader.getSnapshot(target).status).toBe("ready")
    expect(loader.coversHistory(target)).toBe(true)
    expect(store.getState().message[target.sessionID]).toEqual([prompt.info, notice])
    loader.dispose()
    childStores.disposeAll()
  })

  test("coverage recorded by a previous run does not hide a transcript rebuilt from one live event", async () => {
    const target = { directory: "/stale-coverage", sessionID: "session-stale-coverage" }
    const history = [
      createRecord(target.sessionID, "prompt", 1),
      createRecord(target.sessionID, "answer", 2, "assistant"),
    ]
    let calls = 0
    const { childStores, loader } = createLoader(async () => {
      calls += 1
      return response(history)
    })
    // A previous run recorded coverage, but its messages did not survive the store reset.
    setSessionPrefetch({
      directory: target.directory,
      sessionID: target.sessionID,
      limit: history.length,
      complete: true,
      runtimeKey: "runtime-a",
    })
    const store = childStores.ensureChild(target.directory, { bootstrap: false })
    const liveStep: Message = {
      id: "live-step", sessionID: target.sessionID, role: "assistant",
      time: { created: 3 }, agent: "build", providerID: "test", modelID: "test",
    }
    store.setState({ message: { [target.sessionID]: [liveStep] } })

    expect(loader.coversHistory(target)).toBe(false)
    await loader.ensure(target, { reason: "navigation" })

    expect(calls).toBe(1)
    expect(store.getState().message[target.sessionID].map((message) => message.id)).toEqual([
      "prompt", "answer", "live-step",
    ])
    expect(loader.coversHistory(target)).toBe(true)
    clearSessionPrefetch(target.directory, [target.sessionID], "runtime-a")
    loader.dispose()
    childStores.disposeAll()
  })

  test("opens a confirmed new session without fetching history", async () => {
    let calls = 0
    const { childStores, loader } = createLoader(async () => {
      calls += 1
      return failure(404, "not found")
    })
    const target = { directory: "/created-repo", sessionID: "session-created" }

    loader.initializeCreatedSession(target)
    await loader.ensure(target, { reason: "navigation" })
    await loader.ensure(target, { reason: "reactive" })

    expect(calls).toBe(0)
    expect(loader.getSnapshot(target)).toMatchObject({ status: "ready", resolved: true, complete: true })
    expect(childStores.getChild(target.directory)?.getState().message[target.sessionID]).toEqual([])

    const record = createRecord(target.sessionID)
    loader.optimisticAdd({ ...target, message: record.info, parts: record.parts })
    await loader.ensure(target)
    expect(calls).toBe(0)
    expect(childStores.getChild(target.directory)?.getState().message[target.sessionID]).toEqual([record.info])

    // Explicit recovery still reaches the server and exposes a real failure.
    await loader.ensure(target, { force: true })
    expect(calls).toBe(1)
    expect(loader.getSnapshot(target).status).toBe("error")
    expect(childStores.getChild(target.directory)?.getState().message[target.sessionID]).toEqual([record.info])
    loader.dispose()
    childStores.disposeAll()
  })

  test("creation supersedes an early history failure without losing the first prompt", async () => {
    const pending = deferred<MessagePage>()
    const { childStores, loader } = createLoader(() => pending.promise)
    const target = { directory: "/created-race", sessionID: "session-created" }
    const earlyLoad = loader.ensure(target)

    loader.initializeCreatedSession(target)
    const record = createRecord(target.sessionID)
    loader.optimisticAdd({ ...target, message: record.info, parts: record.parts })
    pending.reject(Object.assign(new Error("session.messages failed (404): not found"), { status: 404 }))
    await earlyLoad

    expect(loader.getSnapshot(target).status).toBe("ready")
    expect(childStores.getChild(target.directory)?.getState().message[target.sessionID]).toEqual([record.info])
    expect(childStores.getChild(target.directory)?.getState().part[record.info.id]).toEqual(record.parts)
    loader.dispose()
    childStores.disposeAll()
  })

  test("creation preserves messages and history coverage received before its response", async () => {
    const record = createRecord("session-created")
    const { childStores, loader } = createLoader(async () => response([record], "older-cursor"))
    const target = { directory: "/created-events", sessionID: "session-created" }
    await loader.ensure(target)
    const before = childStores.getChild(target.directory)?.getState()
    const coverage = loader.getSnapshot(target)

    loader.initializeCreatedSession(target)

    expect(childStores.getChild(target.directory)?.getState()).toBe(before)
    expect(loader.getSnapshot(target)).toBe(coverage)
    loader.dispose()
    childStores.disposeAll()
  })

  test("deduplicates navigation and reactive loading for the same target", async () => {
    const pending = deferred<MessagePage>()
    let calls = 0
    const { childStores, loader } = createLoader(async () => {
      calls += 1
      return pending.promise
    })
    const target = { directory: "/repo", sessionID: "session-a" }

    const navigation = loader.ensure(target, { reason: "navigation" })
    const reactive = loader.ensure(target, { reason: "reactive" })
    expect(calls).toBe(1)

    pending.resolve(response([createRecord(target.sessionID)]))
    await Promise.all([navigation, reactive])

    expect(loader.getSnapshot(target).status).toBe("ready")
    expect(childStores.getChild(target.directory)?.getState().message[target.sessionID]?.length).toBe(1)
    loader.dispose()
    childStores.disposeAll()
  })

  test("leaves older history loading to explicit viewport demand", async () => {
    const calls: Array<{ limit?: number; cursor?: string }> = []
    const { childStores, loader } = createLoader(async ({ sessionID, limit, cursor }) => {
      calls.push({ limit, cursor })
      // Ten prompts satisfy the cold-navigation turn target without expansion.
      return cursor
        ? response([createRecord(sessionID, "msg_older", 1)])
        : response(Array.from({ length: 10 }, (_, index) => createRecord(sessionID, `msg_${index + 2}`, index + 2)), "older-cursor")
    })
    const target = { directory: "/repo", sessionID: "session-a" }

    await loader.ensure(target, { reason: "prefetch" })
    await Promise.resolve()

    expect(calls).toEqual([{ limit: 100, cursor: undefined }])
    expect(loader.getSnapshot(target).cursor).toBe("older-cursor")

    await loader.loadOlder(target)

    expect(calls).toEqual([
      { limit: 100, cursor: undefined },
      { limit: 100, cursor: "older-cursor" },
    ])
    expect(childStores.getChild(target.directory)?.getState().message[target.sessionID]?.map((message) => message.id))
      .toEqual(["msg_older", ...Array.from({ length: 10 }, (_, index) => `msg_${index + 2}`)])
    loader.dispose()
    childStores.disposeAll()
  })

  test("seeks a human prompt across scheduled pages in one prepend and leaves the next cursor intact", async () => {
    const target = { directory: "/repo", sessionID: "seek" }
    const { childStores, loader } = createLoader(async ({ sessionID, cursor }) => {
      const n = Number(cursor ?? 20)
      return response(Array.from({ length: 10 }, (_, i) => createRecord(sessionID, `${n}:${i}`, n * 10 + i)), String(n - 1))
    })
    await loader.ensure(target)
    const store = childStores.getChild(target.directory)!
    let published = 0
    const stop = store.subscribe((state, previous) => {
      if (state.message.seek !== previous.message.seek) published++
    })
    await loader.loadOlder(target, (message) => message.id === "2:1")
    stop()
    expect(published).toBe(1)
    expect(store.getState().message.seek?.length).toBe(190)
    expect(store.getState().message.seek?.[0].id).toBe("2:0")
    expect(loader.getSnapshot(target).cursor).toBe("1")
    loader.dispose()
    childStores.disposeAll()
  })

  test("a failed seek keeps aligned pages and retries from their cursor", async () => {
    const target = { directory: "/repo", sessionID: "seek-retry" }
    let offline = true
    const { childStores, loader } = createLoader(async ({ sessionID, cursor }) => {
      if (!cursor) return response(Array.from({ length: 10 }, (_, i) => createRecord(sessionID, `tail${i}`, i + 3)), "middle")
      if (cursor === "middle") return response([createRecord(sessionID, "wake", 2)], "oldest")
      if (offline) return failure(403, "access denied")
      return response([createRecord(sessionID, "human", 1)])
    })
    await loader.ensure(target, { reason: "prefetch" })
    const human = (message: Message) => message.id === "human"
    await loader.loadOlder(target, human)
    expect(loader.getSnapshot(target)).toMatchObject({ status: "error", cursor: "oldest", complete: false })
    offline = false
    await loader.loadOlder(target, human)
    expect(childStores.getChild(target.directory)?.getState().message[target.sessionID]?.slice(0, 3).map((message) => message.id))
      .toEqual(["human", "wake", "tail0"])
    loader.dispose()
    childStores.disposeAll()
  })

  test("records only completed replies from older pages and retains their provenance after a trim", async () => {
    const target = { directory: "/repo", sessionID: "session-a" }
    const answer = (id: string, created: number) => ({
      info: { id, sessionID: target.sessionID, role: "assistant" as const, time: { created, completed: created + 1 }, finish: "stop" as const, agent: "build", providerID: "test", modelID: "test" },
      parts: [{ id: `part_${id}`, messageID: id, sessionID: target.sessionID, type: "text" as const, text: id }],
    })
    const older = answer("old-answer", 2)
    const unfinished = answer("unfinished", 3)
    const olderPage = deferred<MessagePage>()
    const { childStores, loader } = createLoader(async ({ sessionID, cursor }) => cursor
      ? olderPage.promise
      : response([...Array.from({ length: 10 }, (_, i) => createRecord(sessionID, `prompt-${i}`, 10 + i)), answer("latest", 20)], "older-cursor"))

    await loader.ensure(target)
    expect([...loader.getSnapshot(target).olderCompletedReplyIds]).toEqual([])
    const loading = loader.loadOlder(target)
    const live = answer("live-answer", 30)
    const store = childStores.ensureChild(target.directory, { bootstrap: false })
    store.setState((state) => ({
      message: { ...state.message, [target.sessionID]: [...state.message[target.sessionID], live.info] },
      part: { ...state.part, [live.info.id]: live.parts },
    }))
    olderPage.resolve(response([createRecord(target.sessionID, "old-prompt", 1), older, { ...unfinished, info: { ...unfinished.info, time: { created: 3 } } }]))
    await loading
    expect([...loader.getSnapshot(target).olderCompletedReplyIds]).toEqual(["old-answer"])
    expect(store.getState().message[target.sessionID].at(-1)?.id).toBe("live-answer")
    loader.invalidateSession(target, [older.info])
    expect([...loader.getSnapshot(target).olderCompletedReplyIds]).toEqual(["old-answer"])
    loader.invalidateDirectory(target.directory)
    expect([...loader.getSnapshot(target).olderCompletedReplyIds]).toEqual([])
    loader.dispose()
    childStores.disposeAll()
  })

  test("keeps a post-rollover tail after legacy messages for shared runtime identities", async () => {
    const runtimes = ["web", "desktop", "vscode", "mobile"]
    for (const runtimeKey of runtimes) {
      const childStores = new ChildStoreManager()
      const sdk = {
        getSessionMessages: async (sessionID: string) => response([
          createRecord(sessionID, "msg_ffffffffffffLegacy", 100),
          createRecord(sessionID, "msg_000000000000Current", 200),
        ]),
      }
      const loader = new SessionMessageLoader(childStores, { sdk, runtimeKey })
      const target = { directory: `/repo-${runtimeKey}`, sessionID: "session-a" }

      await loader.ensure(target)

      expect(childStores.getChild(target.directory)?.getState().message[target.sessionID]?.map((message) => message.id))
        .toEqual(["msg_ffffffffffffLegacy", "msg_000000000000Current"])
      loader.dispose()
      childStores.disposeAll()
    }
  })

  test("loads every history page for an explicit complete-history request", async () => {
    const calls: Array<{ cursor?: string }> = []
    const { childStores, loader } = createLoader(async ({ sessionID, cursor }) => {
      calls.push({ cursor })
      if (!cursor) return response([createRecord(sessionID, "msg_latest")], "cursor-2")
      if (cursor === "cursor-2") return response([createRecord(sessionID, "msg_middle")], "cursor-1")
      return response([createRecord(sessionID, "msg_oldest")])
    })
    const target = { directory: "/repo", sessionID: "session-a" }

    await loader.loadComplete(target)

    expect(calls).toEqual([
      { cursor: undefined },
      { cursor: "cursor-2" },
      { cursor: "cursor-1" },
    ])
    expect(loader.getSnapshot(target).complete).toBe(true)
    expect(childStores.getChild(target.directory)?.getState().message[target.sessionID]).toHaveLength(3)
    loader.dispose()
    childStores.disposeAll()
  })

  test("rejects a complete-history request when its initial load fails", async () => {
    const { childStores, loader } = createLoader(async () => failure(400, "rejected"))
    const target = { directory: "/repo", sessionID: "session-a" }

    await expect(loader.loadComplete(target)).rejects.toThrow("session.messages failed (400): rejected")

    loader.dispose()
    childStores.disposeAll()
  })

  test("rejects a complete-history request when an older page fails", async () => {
    const { childStores, loader } = createLoader(async ({ sessionID, cursor }) => cursor
      ? failure(400, "older rejected")
      : response([createRecord(sessionID)], "older-cursor"))
    const target = { directory: "/repo", sessionID: "session-a" }

    await expect(loader.loadComplete(target)).rejects.toThrow("session.messages failed (400): older rejected")

    expect(loader.getSnapshot(target).cursor).toBe("older-cursor")
    loader.dispose()
    childStores.disposeAll()
  })

  test("fetches authoritative coverage when renderable messages have no loader metadata", async () => {
    let calls = 0
    const { childStores, loader } = createLoader(async ({ sessionID }) => {
      calls += 1
      return response([createRecord(sessionID)])
    })
    const target = { directory: "/repo", sessionID: "session-a" }
    childStores.ensureChild(target.directory, { bootstrap: false }).setState({
      message: { [target.sessionID]: [createRecord(target.sessionID, "cached").info] },
    })

    await loader.loadComplete(target)

    expect(calls).toBe(1)
    expect(loader.getSnapshot(target).complete).toBe(true)
    loader.dispose()
    childStores.disposeAll()
  })

  test("rejects repeated pagination cursors instead of looping forever", async () => {
    let calls = 0
    const { childStores, loader } = createLoader(async ({ sessionID, cursor }) => {
      calls += 1
      if (!cursor) return response([createRecord(sessionID, "latest")], "cursor-a")
      if (cursor === "cursor-a") return response([createRecord(sessionID, "middle")], "cursor-b")
      return response([createRecord(sessionID, "older")], "cursor-a")
    })
    const target = { directory: "/repo", sessionID: "session-a" }

    await expect(loader.loadComplete(target)).rejects.toThrow("Session history pagination made no progress")

    expect(calls).toBe(3)
    loader.dispose()
    childStores.disposeAll()
  })

  test("runs a requested tail refresh after an older in-flight load", async () => {
    const initial = deferred<MessagePage>()
    const refresh = deferred<MessagePage>()
    let calls = 0
    const limits: number[] = []
    const { childStores, loader } = createLoader(async ({ limit }) => {
      calls += 1
      limits.push(limit ?? 0)
      return calls === 1 ? initial.promise : refresh.promise
    })
    const target = { directory: "/repo", sessionID: "session-a" }

    const loading = loader.ensure(target, { reason: "navigation" })
    const refreshing = loader.refreshTail(target, 30)
    const duplicateRefresh = loader.refreshTail(target, 80)
    expect(calls).toBe(1)
    expect(duplicateRefresh).toBe(refreshing)

    initial.resolve(response([createRecord(target.sessionID, "msg_1")]))
    await loading
    await Promise.resolve()
    expect(calls).toBe(2)
    // A cold open asks for the whole cold window in its first page.
    expect(limits).toEqual([200, 80])

    refresh.resolve(response([createRecord(target.sessionID, "msg_2")]))
    await Promise.all([refreshing, duplicateRefresh])

    expect(childStores.getChild(target.directory)?.getState().message[target.sessionID]?.map((message) => message.id))
      .toEqual(["msg_1", "msg_2"])
    loader.dispose()
    childStores.disposeAll()
  })

  test("a tail refresh replaces the optimistic prompt's client clock with the server's", async () => {
    // The browser's clock runs ahead of the server's: the prompt was stamped
    // 10s, the server recorded it at 1s and its reply at 1.5s.
    const prompt = createRecord("session-skew", "msg_prompt", 10_000)
    const serverPrompt = createRecord("session-skew", "msg_prompt", 1_000)
    const reply = {
      info: { id: "msg_reply", sessionID: "session-skew", role: "assistant", time: { created: 1_500, completed: 2_000 } } as Message,
      parts: [{ id: "part_reply", messageID: "msg_reply", sessionID: "session-skew", type: "text", text: "answer" }] as Part[],
    }
    const { childStores, loader } = createLoader(async () => response([serverPrompt, reply]))
    const target = { directory: "/remote", sessionID: "session-skew" }
    loader.initializeCreatedSession(target)
    loader.optimisticAdd({ ...target, message: prompt.info, parts: prompt.parts })

    await loader.refreshTail(target, 30)

    const messages = childStores.getChild(target.directory)?.getState().message[target.sessionID]
    expect(messages?.map((message) => [message.id, message.time.created])).toEqual([["msg_prompt", 1_000], ["msg_reply", 1_500]])
    loader.dispose()
    childStores.disposeAll()
  })

  test("a tail refresh keeps a prompt a live event already replaced", async () => {
    const prompt = createRecord("session-live", "msg_prompt", 10_000)
    const { childStores, loader } = createLoader(async () => response([createRecord("session-live", "msg_prompt", 1_000)]))
    const target = { directory: "/remote", sessionID: "session-live" }
    loader.initializeCreatedSession(target)
    loader.optimisticAdd({ ...target, message: prompt.info, parts: prompt.parts })
    const store = childStores.getChild(target.directory)!
    const live = { ...prompt.info, time: { created: 1_200 } }
    store.setState({ message: { ...store.getState().message, [target.sessionID]: [live] } })

    await loader.refreshTail(target, 30)

    expect(store.getState().message[target.sessionID]).toEqual([live])
    loader.dispose()
    childStores.disposeAll()
  })

  for (const { name, moved, pending } of [
    { name: "a same-time delivery survives enqueue replay and gains its skills from history", moved: false },
    { name: "a moved prompt stays settled above a reply received during the history read", moved: true },
    { name: "history places a moved steer after replies that preceded its delivery", moved: true, pending: true },
  ]) test(name, async () => {
    const target = { directory: "/repo/app", sessionID: "ses_1" }
    const { sessionID } = target
    const delivered: UserMessage = { id: "msg_u", role: "user", sessionID, time: { created: 30 } }
    const local: UserMessage = pending ? { ...delivered, time: { created: 10 }, pending: true, steer: true } : { ...delivered }
    const prior = createRecord(sessionID, "msg_prior", 20, "assistant")
    const reply = createRecord(sessionID, "msg_a", 50, "assistant")
    const skills = [{ id: "demo", name: "Demo" }]
    const page = deferred<MessagePage>()
    const started = deferred<void>()
    const { childStores, loader } = createLoader(async () => { started.resolve(); return page.promise })
    const source = moved ? { ...target, directory: "/repo" } : target
    loader.optimisticAdd({ ...source, message: local, parts: [] })
    loader.initializeCreatedSession(target)
    const store = childStores.getChild(target.directory)!
    if (moved) {
      loader.invalidateSession(source)
      store.setState({ message: { [sessionID]: pending ? [local, prior.info, reply.info] : [local] } })
    } else {
      applyDirectoryEvent(store.getState(), { type: "message.patched", properties: { sessionID, messageID: local.id, patch: { time: { created: 30 } } } })
    }

    const replayEnqueue = () => {
      for (const event of translateWireEvent({
        id: "evt_enqueue", type: "session.inbox.enqueued", created: 20, location: { directory: target.directory },
        durable: { aggregateID: sessionID, seq: 1, version: 1 },
        data: { sessionID, inboxID: local.id, item: { type: "user", delivery: "queue", payload: { text: "hello", skills } } },
      })) applyDirectoryEvent(store.getState(), event)
    }

    const loading = loader.refreshTail(target, 30)
    await started.promise
    if (!pending) applyDirectoryEvent(store.getState(), { type: "message.updated", properties: { info: reply.info } })
    if (!moved) replayEnqueue()
    const duringRead = [...store.getState().message[sessionID]]
    const record = { info: pending ? delivered : { ...delivered, skills }, parts: [] }
    page.resolve(response(!moved || pending ? [record, reply] : [record]))
    await loading

    if (moved && !pending) replayEnqueue()
    const visible = store.getState().message[sessionID]
    loader.dispose()
    childStores.disposeAll()
    if (!moved) expect(duringRead).toEqual([delivered, reply.info])
    expect(visible).toEqual([...(pending ? [prior.info] : []), record.info, reply.info])
  })

  test("preserves complete history coverage across a tail refresh", async () => {
    let calls = 0
    const { childStores, loader } = createLoader(async ({ sessionID }) => {
      calls += 1
      return calls === 1
        ? response([createRecord(sessionID, "msg_1")])
        : response([createRecord(sessionID, "msg_1"), createRecord(sessionID, "msg_2", 2)], "stale-tail-cursor")
    })
    const target = { directory: "/repo", sessionID: "session-a" }

    await loader.ensure(target)
    expect(loader.getSnapshot(target).complete).toBe(true)
    expect(loader.getSnapshot(target).cursor).toBe(undefined)

    await loader.refreshTail(target, 2)

    expect(loader.getSnapshot(target).complete).toBe(true)
    expect(loader.getSnapshot(target).cursor).toBe(undefined)
    loader.dispose()
    childStores.disposeAll()
  })

  test("does not deduplicate identical session IDs across directories", async () => {
    const calls: string[] = []
    const { childStores, loader } = createLoader(async ({ directory, sessionID }) => {
      calls.push(directory ?? "")
      return response([createRecord(sessionID)])
    })

    await Promise.all([
      loader.ensure({ directory: "/repo-a", sessionID: "shared" }),
      loader.ensure({ directory: "/repo-b", sessionID: "shared" }),
    ])

    expect(calls.sort()).toEqual(["/repo-a", "/repo-b"])
    loader.dispose()
    childStores.disposeAll()
  })

  test("loads older history with the selected directory's cursor for duplicate session IDs", async () => {
    const providerDirectory = "/repo/provider"
    const selectedDirectory = "/repo/selected-worktree"
    const sessionID = "shared"
    const calls: Array<{ directory?: string; cursor?: string }> = []
    const { childStores, loader } = createLoader(async ({ directory, cursor }) => {
      calls.push({ directory, cursor })
      return cursor
        ? response([createRecord(sessionID, `older-${directory}`)])
        : response([createRecord(sessionID, `latest-${directory}`)], `${directory}-cursor`)
    })

    await Promise.all([
      loader.ensure({ directory: providerDirectory, sessionID }),
      loader.ensure({ directory: selectedDirectory, sessionID }),
    ])

    // Cold navigation extends each directory's window through its own cursor.
    expect(calls.filter((call) => call.cursor)).toEqual([
      { directory: providerDirectory, cursor: `${providerDirectory}-cursor` },
      { directory: selectedDirectory, cursor: `${selectedDirectory}-cursor` },
    ])
    expect(loader.getSnapshot({ directory: selectedDirectory, sessionID }).complete).toBe(true)
    calls.length = 0
    await loader.loadOlder({ directory: selectedDirectory, sessionID })
    expect(calls).toEqual([])
    loader.dispose()
    childStores.disposeAll()
  })

  test("exposes a retryable error without clearing an existing snapshot", async () => {
    let fail = true
    const { childStores, loader } = createLoader(async ({ sessionID }) => {
      if (fail) return failure(400, "rejected")
      return response([createRecord(sessionID)])
    })
    const target = { directory: "/repo", sessionID: "session-a" }
    const store = childStores.ensureChild(target.directory, { bootstrap: false })
    store.setState({ message: { [target.sessionID]: [{ id: "cached", sessionID: target.sessionID, role: "user", time: { created: 0 } } as Message] } })

    await loader.ensure(target, { force: true })
    expect(loader.getSnapshot(target).status).toBe("error")
    expect((loader.getSnapshot(target).error as Error & { status?: number }).status).toBe(400)
    expect(store.getState().message[target.sessionID]?.[0]?.id).toBe("cached")

    fail = false
    await loader.ensure(target, { force: true })
    expect(loader.getSnapshot(target).status).toBe("ready")
    loader.dispose()
    childStores.disposeAll()
  })

  test("propagates a zero response status on SDK errors", async () => {
    const { childStores, loader } = createLoader(async () => failure(0, "network rejected"))
    const target = { directory: "/repo", sessionID: "session-a" }

    await loader.ensure(target, { force: true })

    expect((loader.getSnapshot(target).error as Error & { status?: number }).status).toBe(0)
    loader.dispose()
    childStores.disposeAll()
  })

  test("prevents an evicted in-flight request from repopulating the store", async () => {
    const pending = deferred<MessagePage>()
    const { childStores, loader } = createLoader(async () => pending.promise)
    const target = { directory: "/repo", sessionID: "session-a" }

    const loading = loader.ensure(target)
    loader.invalidateSession(target)
    pending.resolve(response([createRecord(target.sessionID)]))
    await loading

    expect(childStores.getChild(target.directory)?.getState().message[target.sessionID]).toBe(undefined)
    expect(loader.getSnapshot(target).status).toBe("idle")
    loader.dispose()
    childStores.disposeAll()
  })

  test("treats an empty successful response as resolved authoritative state", async () => {
    const { childStores, loader } = createLoader(async () => response([]))
    const target = { directory: "/repo", sessionID: "empty" }

    await loader.ensure(target)

    expect(loader.getSnapshot(target).resolved).toBe(true)
    expect(loader.getSnapshot(target).complete).toBe(true)
    expect(childStores.getChild(target.directory)?.getState().message[target.sessionID]).toEqual([])
    loader.dispose()
    childStores.disposeAll()
  })

  test("retries a transient page failure instead of treating it as an empty snapshot", async () => {
    let calls = 0
    const { childStores, loader } = createLoader(async ({ sessionID }) => {
      calls += 1
      return calls === 1 ? failure(503, "unavailable") : response([createRecord(sessionID)])
    })
    const target = { directory: "/repo", sessionID: "session-a" }

    await loader.ensure(target)

    expect(calls).toBe(2)
    expect(loader.getSnapshot(target).status).toBe("ready")
    expect(childStores.getChild(target.directory)?.getState().message[target.sessionID]?.length).toBe(1)
    loader.dispose()
    childStores.disposeAll()
  })

  test("reports retries and every downloaded initial expansion record", async () => {
    const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window")
    const diagnosticWindow = {
      location: { search: "" },
      localStorage: {
        getItem: (key: string) => key === "openchamber_session_load_perf" ? "1" : null,
      },
    } as unknown as Window
    Object.defineProperty(globalThis, "window", { configurable: true, value: diagnosticWindow })

    const target = { directory: "/repo", sessionID: "session-a" }
    let calls = 0
    const { childStores, loader } = createLoader(async () => {
      calls += 1
      if (calls === 1) return failure(503, "unavailable")
      if (calls === 2) {
        const assistant = createRecord(target.sessionID, "msg_assistant")
        assistant.info = { ...assistant.info, role: "assistant" } as Message
        return response([assistant], "older")
      }
      return response([createRecord(target.sessionID, "msg_user")])
    })

    try {
      await loader.ensure(target)

      const events = diagnosticWindow.__openchamberSessionLoadPerformance?.events ?? []
      const initialEvent = events.find((event) => event.operation === "session-messages.initial")
      const pageEvents = events.filter((event) => event.operation === "session-messages.page")
      expect(calls).toBe(3)
      // The first page holds no prompt: one maximal page reads back to it.
      expect(pageEvents.map((event) => event.requestLimit)).toEqual([200, 200])
      expect(pageEvents.map((event) => event.cursorPresent)).toEqual([false, true])
      expect(pageEvents.map((event) => event.recordCount)).toEqual([1, 1])
      expect(initialEvent?.outcome).toBe("complete")
      expect(initialEvent?.retryCount).toBe(1)
      expect(initialEvent?.recordCount).toBe(2)
      expect("runtimeKey" in initialEvent!).toBe(false)
      expect("directory" in initialEvent!).toBe(false)
      expect("sessionID" in initialEvent!).toBe(false)
    } finally {
      loader.dispose()
      childStores.disposeAll()
      if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow)
      else Reflect.deleteProperty(globalThis, "window")
    }
  })
})

/**
 * A session's history on a fake server: records oldest first, served newest
 * first in cursor pages the way OpenCode does. Every request is recorded.
 */
const createHistoryServer = (sessionID: string) => {
  const records: ReturnType<typeof createRecord>[] = []
  const requests: Array<{ limit: number; cursor?: string; records: number }> = []
  const append = (count: number, promptEvery: number) => {
    for (let index = 0; index < count; index += 1) {
      const position = records.length
      const record = createRecord(sessionID, `msg_${String(position).padStart(5, "0")}`, position + 1)
      if (position % promptEvery !== 0) record.info = { ...record.info, role: "assistant", time: { created: position + 1, completed: position + 1 } } as Message
      records.push(record)
    }
  }
  // Numeric cursors are this fixture's own; a cut window's cursor is OpenCode's
  // shape (`olderMessagesCursor`), naming the oldest record the client keeps.
  const cursorEnd = (cursor: string): number => {
    if (/^\d+$/.test(cursor)) return Number(cursor)
    const id = String(JSON.parse(atob(cursor.replace(/-/g, "+").replace(/_/g, "/"))).id)
    return records.findIndex((record) => record.info.id === id)
  }
  const getPage = async ({ limit, cursor }: PageRequest): Promise<MessagePage> => {
    if (limit === undefined || limit > 200) return failure(400, "limit out of range")
    const end = cursor === undefined ? records.length : cursorEnd(cursor)
    const start = Math.max(0, end - limit)
    const items = records.slice(start, end)
    requests.push({ limit, cursor, records: items.length })
    return response(items, start > 0 ? String(start) : undefined)
  }
  return { records, requests, append, getPage }
}

const messageIDs = (childStores: ChildStoreManager, target: { directory: string; sessionID: string }) => (
  childStores.getChild(target.directory)?.getState().message[target.sessionID]?.map((message) => message.id) ?? []
)

describe("cached transcripts after a stream gap", () => {
  test("open renders the cache at once and refreshes its tail in the background", async () => {
    const target = { directory: "/repo", sessionID: "session-gap" }
    const server = createHistoryServer(target.sessionID)
    server.append(20, 4)
    let failing = false
    const { childStores, loader } = createLoader((input) => failing ? Promise.resolve(failure(400, "rejected")) : server.getPage(input))
    await loader.ensure(target, { reason: "navigation" })
    expect(server.requests.length).toBe(1)

    // No gap: reopening is served from the cache.
    loader.markHistoryStale(directory => directory !== target.directory)
    await loader.ensure(target, { reason: "navigation" })
    expect(loader.revalidateIfStale(target)).toBe(false)
    expect(server.requests.length).toBe(1)

    // Another client continued the session while the stream was down.
    server.append(5, 4)
    loader.markHistoryStale(directory => directory === target.directory)
    const before = messageIDs(childStores, target)
    const opened = loader.ensure(target, { reason: "navigation" })
    // The cached transcript is still what is on screen while the tail loads.
    expect(messageIDs(childStores, target)).toEqual(before)
    await opened
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(server.requests.slice(1).map((request) => request.limit)).toEqual([30])
    expect(messageIDs(childStores, target)).toEqual(server.records.map((record) => record.info.id))
    expect(loader.getSnapshot(target)).toMatchObject({ status: "ready", complete: true })

    // Confirmed: the next open needs no request.
    await loader.ensure(target, { reason: "navigation" })
    expect(server.requests.length).toBe(2)

    // A failed refresh keeps the cached records and the mark.
    loader.markHistoryStale()
    failing = true
    const cached = childStores.getChild(target.directory)?.getState().message[target.sessionID]
    expect(loader.revalidateIfStale(target)).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(loader.getSnapshot(target).status).toBe("error")
    expect(childStores.getChild(target.directory)?.getState().message[target.sessionID]).toBe(cached)
    failing = false
    expect(loader.revalidateIfStale(target)).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(loader.getSnapshot(target).status).toBe("ready")
    expect(loader.revalidateIfStale(target)).toBe(false)
    loader.dispose()
    childStores.disposeAll()
  })

  test("prefetch never revalidates a stale cache", async () => {
    const target = { directory: "/repo", sessionID: "session-prefetch" }
    const server = createHistoryServer(target.sessionID)
    server.append(8, 4)
    const { childStores, loader } = createLoader(server.getPage)
    await loader.ensure(target)
    loader.markHistoryStale()
    await loader.prefetch(target)
    expect(server.requests.length).toBe(1)
    loader.dispose()
    childStores.disposeAll()
  })

  test("a tail that does not reach the cache reads back until it joins, leaving no hole", async () => {
    const target = { directory: "/repo", sessionID: "session-join" }
    const server = createHistoryServer(target.sessionID)
    server.append(12, 6)
    const { childStores, loader } = createLoader(server.getPage)
    await loader.ensure(target)
    // 45 records with one long-running turn: the 30-record tail misses the cache.
    server.append(45, 100)
    loader.markHistoryStale()
    loader.revalidateIfStale(target)
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(server.requests.slice(1).map((request) => request.cursor === undefined)).toEqual([true, false])
    expect(messageIDs(childStores, target)).toEqual(server.records.map((record) => record.info.id))
    expect(loader.getSnapshot(target).complete).toBe(true)
    loader.dispose()
    childStores.disposeAll()
  })

  test("a record that arrived live after the gap does not count as joining the cache", async () => {
    const target = { directory: "/repo", sessionID: "session-live-after-gap" }
    const server = createHistoryServer(target.sessionID)
    server.append(50, 50)
    const { childStores, loader } = createLoader(server.getPage)
    await loader.ensure(target)
    // The stream drops; another client adds 50 records nobody sees.
    loader.markHistoryStale()
    server.append(50, 100)
    // The stream is back and delivers the next record live.
    server.append(1, 100)
    const live = server.records[server.records.length - 1]
    const store = childStores.getChild(target.directory)
    const current = store?.getState()
    if (!store || !current) throw new Error("store missing")
    store.setState({
      message: { ...current.message, [target.sessionID]: [...(current.message[target.sessionID] ?? []), live.info] },
      part: { ...current.part, [live.info.id]: live.parts },
    })

    expect(loader.revalidateIfStale(target)).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 0))

    // Before: the 30-record tail held the live record, merged as joined, and
    // left the 20 records behind it missing while the cache read as confirmed.
    expect(messageIDs(childStores, target)).toEqual(server.records.map((record) => record.info.id))
    expect(loader.getSnapshot(target)).toMatchObject({ status: "ready", complete: true })
    expect(loader.revalidateIfStale(target)).toBe(false)
    loader.dispose()
    childStores.disposeAll()
  })

  test("a gap longer than the window replaces the cache with a fresh window", async () => {
    const target = { directory: "/repo", sessionID: "session-replace" }
    const server = createHistoryServer(target.sessionID)
    server.append(40, 4)
    const { childStores, loader } = createLoader(server.getPage)
    await loader.ensure(target)
    server.append(400, 10)
    loader.markHistoryStale()
    loader.revalidateIfStale(target)
    await new Promise((resolve) => setTimeout(resolve, 0))

    const ids = messageIDs(childStores, target)
    const newest = server.records.slice(-ids.length).map((record) => record.info.id)
    expect(ids).toEqual(newest)
    expect(ids.includes(server.records[0].info.id)).toBe(false)
    const snapshot = loader.getSnapshot(target)
    expect(snapshot.complete).toBe(false)
    expect(snapshot.cursor).toBe(String(server.records.length - ids.length))
    loader.dispose()
    childStores.disposeAll()
  })

  // A prompt sent from this client long before the gap: OpenCode answered the
  // send, and 400 records later the window no longer reaches it.
  const sendThenOutgrowWindow = async (inbox: () => Promise<readonly InboxFixture[]>) => {
    const target = { directory: "/repo", sessionID: "session-sent" }
    const server = createHistoryServer(target.sessionID)
    server.append(40, 4)
    const { childStores, loader } = createLoader(server.getPage, inbox)
    await loader.ensure(target)
    const prompt = createRecord(target.sessionID, "msg_prompt", 50)
    loader.optimisticAdd({ ...target, message: prompt.info, parts: prompt.parts })
    loader.optimisticAdmit({ ...target, messageID: "msg_prompt" })
    server.append(400, 10)
    loader.markHistoryStale()
    await loader.refreshTail(target, 30)
    const ids = messageIDs(childStores, target)
    loader.dispose()
    childStores.disposeAll()
    return { ids, window: server.records.slice(-(ids.length - 1)).map((record) => record.info.id) }
  }

  test("a delivered prompt does not return below a replacing window that no longer reaches it", async () => {
    const { ids } = await sendThenOutgrowWindow(async () => [])
    expect(ids).not.toContain("msg_prompt")
  })

  test("a prompt still queued in the inbox stays below a replacing window", async () => {
    const { ids, window } = await sendThenOutgrowWindow(async () => [{
      id: "msg_prompt", sessionID: "session-sent", time: { created: 50 }, delivery: "queue", type: "user", payload: { text: "hello" },
    }])
    expect(ids).toEqual([...window, "msg_prompt"])
  })

  test("a failed inbox read keeps the prompt, since it proves no delivery", async () => {
    const { ids, window } = await sendThenOutgrowWindow(() => Promise.reject(new Error("inbox unavailable")))
    expect(ids).toEqual([...window, "msg_prompt"])
  })

  test("loading older history keeps the shadow of a visible prompt whose echo was lost, so the tail still reconciles it", async () => {
    const target = { directory: "/repo", sessionID: "session-lost-echo" }
    const server = createHistoryServer(target.sessionID)
    server.append(400, 10)
    const { childStores, loader } = createLoader(server.getPage, async () => [])
    await loader.ensure(target)
    const prompt = createRecord(target.sessionID, "msg_prompt", 10_000)
    loader.optimisticAdd({ ...target, message: prompt.info, parts: prompt.parts })
    loader.optimisticAdmit({ ...target, messageID: "msg_prompt" })
    server.records.push(createRecord(target.sessionID, "msg_prompt", 1_000))

    await loader.loadOlder(target)
    await loader.refreshTail(target, 30)

    const messages = childStores.getChild(target.directory)?.getState().message[target.sessionID] ?? []
    expect(messages.at(-1)).toMatchObject({ id: "msg_prompt", time: { created: 1_000 } })
    loader.dispose()
    childStores.disposeAll()
  })

  test("a replacing window decides by the read, not by clocks, and older history restores the skewed reply", async () => {
    const target = { directory: "/repo", sessionID: "session-replace-skew" }
    const server = createHistoryServer(target.sessionID)
    server.append(40, 4)
    // The cached tail is a reply stamped by a clock far ahead.
    const skewed = server.records[39]
    skewed.info = { ...skewed.info, time: { created: 1_000_000_000, completed: 1_000_000_000 } } as Message
    let injectLive = false
    const live = createRecord(target.sessionID, "msg_live", 5)
    const { childStores, loader } = createLoader(async (request) => {
      const page = await server.getPage(request)
      if (injectLive && request.cursor === undefined) {
        // A row whose clock runs behind arrives live while the window is read.
        injectLive = false
        server.records.push(live)
        const store = childStores.getChild(target.directory)!
        const current = store.getState()
        store.setState({
          message: { ...current.message, [target.sessionID]: [...current.message[target.sessionID], live.info] },
          part: { ...current.part, [live.info.id]: live.parts },
        })
      }
      return page
    })
    await loader.ensure(target)
    server.append(400, 10)
    loader.markHistoryStale()
    injectLive = true
    await loader.refreshTail(target, 30)

    const ids = messageIDs(childStores, target)
    expect(ids.includes(skewed.info.id)).toBe(false)
    expect(ids.at(-1)).toBe(live.info.id)
    expect(ids.slice(0, -1)).toEqual(server.records.slice(-ids.length, -1).map((record) => record.info.id))
    expect(childStores.getChild(target.directory)?.getState().part[live.info.id]).toEqual(live.parts)

    for (let reads = 0; !loader.getSnapshot(target).complete && reads < 20; reads += 1) await loader.loadOlder(target)
    expect(messageIDs(childStores, target)).toEqual(server.records.map((record) => record.info.id))
    loader.dispose()
    childStores.disposeAll()
  })

  test("an older page goes above the window even when an event placed one of its rows at the tail", async () => {
    const target = { directory: "/repo", sessionID: "session-older-anchor" }
    const server = createHistoryServer(target.sessionID)
    server.append(400, 10)
    const { childStores, loader } = createLoader(server.getPage)
    await loader.ensure(target, { reason: "navigation" })
    const window = messageIDs(childStores, target)
    // An update for a row behind the window arrives by event before its page is loaded.
    const unloaded = server.records[server.records.length - window.length - 1]
    const store = childStores.getChild(target.directory)!
    const current = store.getState()
    store.setState({ message: { ...current.message, [target.sessionID]: [...current.message[target.sessionID], unloaded.info] } })

    await loader.loadOlder(target)
    const ids = messageIDs(childStores, target)
    expect(ids.slice(-window.length)).toEqual(window)
    expect(ids.filter((id) => id === unloaded.info.id)).toHaveLength(1)
    expect(ids).toEqual(server.records.slice(-ids.length).map((record) => record.info.id))
    loader.dispose()
    childStores.disposeAll()
  })
})

describe("replacing windows and pending inbox items", () => {
  test("a queued prompt delivered while the window is read stays with its reply", async () => {
    const target = { directory: "/repo", sessionID: "session-replace-delivered" }
    const server = createHistoryServer(target.sessionID)
    server.append(40, 4)
    let deliver = false
    const { childStores, loader } = createLoader(async (request) => {
      const page = await server.getPage(request)
      if (deliver && request.cursor === undefined) {
        // OpenCode delivers the prompt after this page was read and starts its reply.
        deliver = false
        const store = childStores.getChild(target.directory)!
        const current = store.getState()
        const messages = current.message[target.sessionID].filter((message) => message.id !== "queued")
        const queued = current.message[target.sessionID].find((message) => message.id === "queued")!
        store.setState({ message: { ...current.message, [target.sessionID]: [...messages, { ...queued, time: { created: 2_000 } }, createRecord(target.sessionID, "reply", 2_001, "assistant").info] } })
      }
      return page
    })
    await loader.ensure(target)
    const store = childStores.getChild(target.directory)!
    const queued = createRecord(target.sessionID, "queued", 1_000)
    store.setState({
      message: { ...store.getState().message, [target.sessionID]: [...store.getState().message[target.sessionID], queued.info] },
      part: { ...store.getState().part, [queued.info.id]: queued.parts },
    })
    server.append(400, 10)
    loader.markHistoryStale()
    deliver = true
    await loader.refreshTail(target, 30)

    const ids = messageIDs(childStores, target)
    expect(ids.slice(-2)).toEqual(["queued", "reply"])
    expect(ids.slice(0, -2)).toEqual(server.records.slice(-(ids.length - 2)).map((record) => record.info.id))
    expect(store.getState().part.queued).toEqual(queued.parts)
    loader.dispose()
    childStores.disposeAll()
  })

  test("an inbox item that history confirmed follows a replacing window like other history", async () => {
    const target = { directory: "/repo", sessionID: "session-replace-seeded" }
    const server = createHistoryServer(target.sessionID)
    server.append(40, 4)
    let inbox: InboxFixture[] = [{
      id: "inbox_seeded",
      sessionID: target.sessionID,
      time: { created: 41 },
      type: "user",
      payload: { text: "steered", files: [], agents: [] },
      delivery: "steer",
    }]
    const { childStores, loader } = createLoader(server.getPage, async () => inbox)
    await loader.ensure(target, { reason: "navigation" })
    expect(messageIDs(childStores, target).at(-1)).toBe("inbox_seeded")

    // Delivered: it leaves the inbox and a history read returns it.
    inbox = []
    server.records.push(createRecord(target.sessionID, "inbox_seeded", 41))
    await loader.refreshTail(target, 30)
    server.append(400, 10)
    loader.markHistoryStale()
    await loader.refreshTail(target, 30)

    const ids = messageIDs(childStores, target)
    expect(ids).not.toContain("inbox_seeded")
    expect(ids).toEqual(server.records.slice(-ids.length).map((record) => record.info.id))
    loader.dispose()
    childStores.disposeAll()
  })
})

describe("cold history window", () => {
  const coldOpen = async (count: number, promptEvery: number) => {
    const target = { directory: "/repo", sessionID: `session-${count}-${promptEvery}` }
    const server = createHistoryServer(target.sessionID)
    server.append(count, promptEvery)
    const { childStores, loader } = createLoader(server.getPage)
    await loader.ensure(target, { reason: "navigation" })
    const held = messageIDs(childStores, target)
    const turns = childStores.getChild(target.directory)?.getState().message[target.sessionID]
      ?.filter((message) => message.role === "user").length ?? 0
    loader.dispose()
    childStores.disposeAll()
    return { requests: server.requests, held: held.length, turns }
  }

  // Before: 100-record pages one at a time, then a 100-record first page.
  test("sizes the extension from turn density instead of reading 100 records at a time", async () => {
    // Before: [100, 100, 100], then [100, 200]. Eight prompts in the first
    // page size the extension; the window keeps back to the tenth prompt.
    const sparse = await coldOpen(600, 25)
    expect(sparse.requests.map((request) => request.limit)).toEqual([200, 100])
    expect(sparse.held).toBe(250)
    expect(sparse.turns).toBe(10)
  })

  test("a first page that reaches a prompt shows while the rest of the window loads", async () => {
    const target = { directory: "/repo", sessionID: "session-early" }
    const server = createHistoryServer(target.sessionID)
    server.append(600, 25)
    let answerOlder = () => {}
    const olderWaits = new Promise<void>((resolve) => { answerOlder = resolve })
    let shownFirst: string[] = []
    const { childStores, loader } = createLoader(async (options) => {
      if (options.cursor) {
        shownFirst = loader.coversHistory(target) ? messageIDs(childStores, target) : []
        await olderWaits
      }
      return server.getPage(options)
    })
    const load = loader.ensure(target, { reason: "navigation" })
    answerOlder()
    await load
    const held = messageIDs(childStores, target)
    expect(shownFirst).toHaveLength(200)
    expect(held).toHaveLength(250)
    expect(held.slice(-200)).toEqual(shownFirst)
    loader.dispose()
    childStores.disposeAll()
  })

  test("ten turns within 200 records open after one request", async () => {
    // Before: [100, 50]. The page is cut back to the tenth prompt.
    const medium = await coldOpen(600, 12)
    expect(medium.requests.map((request) => request.limit)).toEqual([200])
    expect(medium.held).toBe(120)
    expect(medium.turns).toBe(10)
  })

  test("a pressed row loads the window in one request, a hovered one keeps the small first page", async () => {
    const prefetch = async (opening: boolean) => {
      const target = { directory: "/repo", sessionID: `session-press-${opening}` }
      const server = createHistoryServer(target.sessionID)
      server.append(600, 12)
      const { childStores, loader } = createLoader(server.getPage)
      await loader.prefetch(target, { opening })
      const held = messageIDs(childStores, target).length
      loader.dispose()
      childStores.disposeAll()
      return { limits: server.requests.map((request) => request.limit), held }
    }
    expect(await prefetch(true)).toEqual({ limits: [200], held: 120 })
    expect(await prefetch(false)).toEqual({ limits: [100, 50], held: 150 })
  })

  test("a dense session keeps the newest 100 records of its one page", async () => {
    const dense = await coldOpen(600, 5)
    expect(dense.requests.map((request) => request.limit)).toEqual([200])
    expect(dense.held).toBe(100)
    expect(dense.turns).toBe(20)
  })

  test("a last turn with no prompt in the first page reads one maximal page", async () => {
    // Before: [100, 100, 100], then [100, 200], to reach the prompt 250 records back.
    const long = await coldOpen(600, 350)
    expect(long.requests.map((request) => request.limit)).toEqual([200, 200])
    expect(long.turns).toBeGreaterThanOrEqual(1)
  })

  test("never asks for more than OpenCode's page limit", async () => {
    const target = { directory: "/repo", sessionID: "session-large" }
    const server = createHistoryServer(target.sessionID)
    server.append(400, 2)
    const { childStores, loader } = createLoader(server.getPage)
    const store = childStores.ensureChild(target.directory, { bootstrap: false })
    store.setState({ message: { [target.sessionID]: server.records.slice(0, 250).map((record) => record.info) } })
    await loader.ensure(target, { force: true })
    expect(server.requests.every((request) => request.limit <= 200)).toBe(true)
    expect(loader.getSnapshot(target).status).toBe("ready")
    loader.dispose()
    childStores.disposeAll()
  })
})

describe("session load performance diagnostics", () => {
  test("rejects unknown raw labels and preserves approved input counts", () => {
    const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window")
    const diagnosticWindow = {
      localStorage: {
        getItem: (key: string) => key === "openchamber_session_load_perf" ? "1" : null,
      },
    } as unknown as Window
    Object.defineProperty(globalThis, "window", { configurable: true, value: diagnosticWindow })

    try {
      const finishUnknown = startSessionLoadPerformanceEvent({
        operation: "secret-operation",
        caller: "secret-caller",
        recordCount: 999,
      })
      finishUnknown("complete")
      const finishVisible = startSessionLoadPerformanceEvent({
        operation: "session-messages.visible",
        caller: "selected-session",
        recordCount: 30,
      })
      finishVisible("complete")

      expect(diagnosticWindow.__openchamberSessionLoadPerformance?.events).toHaveLength(1)
      const event = diagnosticWindow.__openchamberSessionLoadPerformance?.events[0]
      expect(event?.operation).toBe("session-messages.visible")
      expect(event?.caller).toBe("selected-session")
      expect(event?.recordCount).toBe(30)
      expect(JSON.stringify(diagnosticWindow.__openchamberSessionLoadPerformance)).not.toContain("secret")
    } finally {
      if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow)
      else Reflect.deleteProperty(globalThis, "window")
    }
  })

  test("does not schedule visibility work while diagnostics are disabled", () => {
    let requestedFrames = 0
    let visibleMarks = 0
    const tracker = createFirstVisibleSessionPerformanceTracker({
      enabled: () => false,
      requestFrame: () => {
        requestedFrames += 1
        return 1
      },
      cancelFrame: () => undefined,
      markVisible: () => {
        visibleMarks += 1
      },
    })

    tracker.schedule("session-a", 10)

    expect(requestedFrames).toBe(0)
    expect(visibleMarks).toBe(0)
  })

  test("reschedules an identity when its pending visibility frame was canceled", () => {
    let nextFrame = 0
    const frames = new Map<number, FrameRequestCallback>()
    const marks: string[] = []
    const tracker = createFirstVisibleSessionPerformanceTracker({
      enabled: () => true,
      requestFrame: (callback) => {
        nextFrame += 1
        frames.set(nextFrame, callback)
        return nextFrame
      },
      cancelFrame: (frame) => {
        frames.delete(frame)
      },
      markVisible: () => marks.push("visible"),
      startEvent: () => () => undefined,
    })

    const cancelFirstA = tracker.schedule("session-a", 10)
    cancelFirstA()
    const cancelB = tracker.schedule("session-b", 10)
    cancelB()
    tracker.schedule("session-a", 10)
    frames.get(3)?.(0)

    expect(marks).toEqual(["visible"])
  })

  test("does not remeasure a completed identity after another session", () => {
    let nextFrame = 0
    const frames = new Map<number, FrameRequestCallback>()
    const marks: string[] = []
    const tracker = createFirstVisibleSessionPerformanceTracker({
      enabled: () => true,
      requestFrame: (callback) => {
        nextFrame += 1
        frames.set(nextFrame, callback)
        return nextFrame
      },
      cancelFrame: (frame) => {
        frames.delete(frame)
      },
      markVisible: () => marks.push("visible"),
      startEvent: () => () => undefined,
    })

    tracker.schedule("session-a", 10)
    frames.get(1)?.(0)
    tracker.schedule("session-b", 10)
    frames.get(2)?.(0)
    tracker.schedule("session-a", 10)

    expect(nextFrame).toBe(2)
    expect(marks).toEqual(["visible", "visible"])
  })
})

describe("SessionMessageLoader before OpenCode is ready", () => {
  const createStartingLoader = (getPage: (sessionID: string) => Promise<MessagePage>) => {
    const childStores = new ChildStoreManager()
    const connection = deferred<void>()
    const startup = { starting: true }
    const signal = {
      isStarting: () => startup.starting,
      waitForConnection: () => connection.promise,
    }
    const sdk = { getSessionMessages: (sessionID: string) => getPage(sessionID) }
    const loader = new SessionMessageLoader(childStores, { sdk, runtimeKey: "runtime-a" }, signal)
    const connect = () => {
      startup.starting = false
      connection.resolve()
    }
    return { childStores, loader, connect, connection }
  }

  test("a read that failed while OpenCode was starting stays loading and reads again once it connects", async () => {
    let calls = 0
    const { childStores, loader, connect } = createStartingLoader(async (sessionID) => {
      calls += 1
      if (calls === 1) return failure(400, "opencode is not ready")
      return response([createRecord(sessionID)])
    })
    const target = { directory: "/repo", sessionID: "session-a" }

    const navigation = loader.ensure(target, { reason: "navigation" })
    await new Promise((resolve) => setTimeout(resolve, 0))
    // The failure is not shown and is not an empty transcript.
    expect(calls).toBe(1)
    expect(loader.getSnapshot(target)).toMatchObject({ status: "loading", resolved: false, error: null })
    expect(childStores.getChild(target.directory)?.getState().message[target.sessionID]).toBeUndefined()

    // The chat's reactive load joins the held one instead of reading again.
    const reactive = loader.ensure(target, { reason: "reactive" })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(calls).toBe(1)

    connect()
    await Promise.all([navigation, reactive])
    expect(calls).toBe(2)
    expect(loader.getSnapshot(target)).toMatchObject({ status: "ready", resolved: true })
    expect(childStores.getChild(target.directory)?.getState().message[target.sessionID]?.map((message) => message.id)).toEqual(["msg_1"])
    loader.dispose()
    childStores.disposeAll()
  })

  test("OpenCode not starting at all ends the held load in an error, not an empty session", async () => {
    let calls = 0
    const { childStores, loader, connection } = createStartingLoader(async () => {
      calls += 1
      return failure(400, "opencode is not ready")
    })
    const target = { directory: "/repo", sessionID: "session-a" }

    const load = loader.ensure(target, { reason: "navigation" })
    connection.reject(new Error("OpenCode did not start in time."))
    await load
    expect(calls).toBe(1)
    expect(loader.getSnapshot(target)).toMatchObject({ status: "error", resolved: false })
    expect(childStores.getChild(target.directory)?.getState().message[target.sessionID]).toBeUndefined()
    loader.dispose()
    childStores.disposeAll()
  })

  test("a prefetch fails without waiting, unless the session is opened while it runs", async () => {
    let calls = 0
    const page = deferred<MessagePage>()
    const { childStores, loader, connect } = createStartingLoader(async (sessionID) => {
      calls += 1
      if (calls === 1) return failure(400, "opencode is not ready")
      if (calls === 2) return page.promise
      return response([createRecord(sessionID)])
    })
    const hovered = { directory: "/repo", sessionID: "session-hovered" }
    await loader.prefetch(hovered)
    expect(loader.getSnapshot(hovered).status).toBe("error")

    const opened = { directory: "/repo", sessionID: "session-opened" }
    const prefetch = loader.prefetch(opened)
    const navigation = loader.ensure(opened, { reason: "navigation" })
    page.reject(Object.assign(new Error("opencode is not ready"), { status: 400 }))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(loader.getSnapshot(opened).status).toBe("loading")

    connect()
    await Promise.all([prefetch, navigation])
    expect(calls).toBe(3)
    expect(loader.getSnapshot(opened)).toMatchObject({ status: "ready", resolved: true })
    loader.dispose()
    childStores.disposeAll()
  })

  describe("trimHistory", () => {
    // `turns` prompt/reply pairs, oldest first, with ids that sort like their time.
    const conversation = (sessionID: string, turns: number) => Array.from({ length: turns }, (_, turn) => {
      const id = String(turn).padStart(4, "0")
      const prompt = createRecord(sessionID, `msg_${id}_u`, turn * 2 + 1)
      return [prompt, createRecord(sessionID, `msg_${id}_a`, turn * 2 + 2, "assistant")]
    }).flat()

    // A session record set in one test is persisted per directory, so a test
    // that sets one opens its own directory.
    const openWith = async (turns: number, directory = "/repo") => {
      const cursors: Array<string | undefined> = []
      const { childStores, loader } = createLoader(async ({ sessionID, cursor }) => {
        cursors.push(cursor)
        return response(cursor ? [] : conversation(sessionID, turns))
      })
      const target = { directory, sessionID: "session-a" }
      await loader.ensure(target, { reason: "navigation" })
      const ids = () => childStores.getChild(target.directory)?.getState().message[target.sessionID]?.map((message) => message.id) ?? []
      const parts = () => childStores.getChild(target.directory)?.getState().part ?? {}
      return { childStores, loader, target, cursors, ids, parts }
    }

    test("cuts a transcript past the cold window back to its last ten turns", async () => {
      const { childStores, loader, target, cursors, ids, parts } = await openWith(25)
      expect(ids()).toHaveLength(50)

      expect(loader.trimHistory(target)).toBe(true)

      expect(ids()).toHaveLength(20)
      expect(ids()[0]).toBe("msg_0015_u")
      expect(parts()["msg_0014_a"]).toBeUndefined()
      expect(parts()["msg_0015_u"]).toBeDefined()
      expect(loader.getSnapshot(target)).toMatchObject({
        status: "ready",
        complete: false,
        limit: 20,
        cursor: olderMessagesCursor("msg_0015_u"),
      })

      // Older history reads again from below the oldest kept prompt.
      await loader.loadOlder(target)
      expect(cursors.at(-1)).toBe(olderMessagesCursor("msg_0015_u"))
      loader.dispose()
      childStores.disposeAll()
    })

    test("a limited refresh leaves a trimmed, delivered prompt out of the tail", async () => {
      const target = { directory: "/trim-delivered", sessionID: "session-trim-delivered" }
      const server = createHistoryServer(target.sessionID)
      const { childStores, loader } = createLoader(server.getPage, async () => [])
      try {
        await loader.ensure(target)
        server.append(112, 2)
        const first = server.records[0]
        loader.optimisticAdd({ ...target, message: { ...first.info, time: { created: 0 } }, parts: first.parts })
        const store = childStores.getChild(target.directory)!
        store.setState({
          message: { [target.sessionID]: server.records.map(({ info }) => info) },
          part: Object.fromEntries(server.records.map(({ info, parts }) => [info.id, parts])),
        })

        expect(loader.trimHistory(target)).toBe(true)
        expect(messageIDs(childStores, target)).not.toContain("msg_00000")
        await loader.refreshTail(target, 100)

        expect(loader.getSnapshot(target).status).toBe("ready")
        expect(messageIDs(childStores, target).at(-1)).toBe("msg_00111")
        expect(store.getState().part.msg_00000).toBeUndefined()
      } finally {
        loader.dispose()
        childStores.disposeAll()
      }
    })

    for (const enqueued of [false, true]) {
      test(`a trim and a refresh keep a prompt ${enqueued ? "still in the inbox" : "not yet acknowledged"}`, async () => {
        const target = { directory: "/trim-pending", sessionID: `session-trim-pending-${enqueued}` }
        const server = createHistoryServer(target.sessionID)
        const prompt = createRecord(target.sessionID, "msg_waiting", 0)
        const pending: InboxFixture = {
          id: prompt.info.id, sessionID: target.sessionID, type: "user", delivery: "queue",
          time: { created: 1 }, payload: { text: "hello" },
        }
        const { childStores, loader } = createLoader(server.getPage, async () => failure(503, "inbox unavailable"))
        try {
          await loader.ensure(target)
          loader.optimisticAdd({ ...target, message: prompt.info, parts: prompt.parts })
          const queued = enqueued ? projectInboxMessage(pending, { sessionID: target.sessionID, messageID: pending.id, created: pending.time.created }) : null
          server.append(112, 2)
          const store = childStores.getChild(target.directory)!
          store.setState({
            message: { [target.sessionID]: [queued?.info ?? prompt.info, ...server.records.map(({ info }) => info)] },
            part: { ...store.getState().part, msg_waiting: queued?.parts ?? prompt.parts },
          })

          expect(loader.trimHistory(target)).toBe(true)
          expect(messageIDs(childStores, target)).toEqual(["msg_waiting", ...server.records.slice(-20).map(({ info }) => info.id)])
          await loader.refreshTail(target, 100)

          expect(loader.getSnapshot(target).status).toBe("ready")
          expect(messageIDs(childStores, target).filter((id) => id === "msg_waiting")).toEqual(["msg_waiting"])
          expect(store.getState().part.msg_waiting).toEqual(queued?.parts ?? prompt.parts)
        } finally {
          loader.dispose()
          childStores.disposeAll()
        }
      })
    }

    test("leaves a transcript within the cold window alone", async () => {
      const { childStores, loader, target, ids } = await openWith(10)

      expect(loader.trimHistory(target)).toBe(false)

      expect(ids()).toHaveLength(20)
      expect(loader.getSnapshot(target).complete).toBe(true)
      loader.dispose()
      childStores.disposeAll()
    })

    test("cuts nothing while a history reader or a browsing timeline holds the transcript", async () => {
      const { childStores, loader, target, ids } = await openWith(25)

      const releaseReader = loader.retainSessionHistory(target)
      expect(loader.trimHistory(target)).toBe(false)
      releaseReader()
      const releaseBrowser = loader.retainSessionHistory(target, "browsing")
      expect(loader.trimHistory(target)).toBe(false)
      expect(ids()).toHaveLength(50)
      releaseBrowser()

      expect(loader.trimHistory(target)).toBe(true)
      loader.dispose()
      childStores.disposeAll()
    })

    test("cuts nothing while a revert hides the tail", async () => {
      const { childStores, loader, target, ids } = await openWith(25, "/repo-reverted")
      const session: Session = {
        id: target.sessionID, projectID: "project", directory: target.directory, title: "Session", cost: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 2 },
        revert: { messageID: "msg_0005_u" },
      }
      childStores.getChild(target.directory)?.setState({ session: [session] })

      expect(loader.trimHistory(target)).toBe(false)
      expect(ids()).toHaveLength(50)
      loader.dispose()
      childStores.disposeAll()
    })

    test("keeps the context carriers sent with the oldest kept prompt", async () => {
      const records = conversation("session-a", 25)
      const prompt = records.findIndex((record) => record.info.id === "msg_0015_u")
      records.splice(prompt, 0, createRecord("session-a", "msg_0015_c", 30.5, "synthetic"))
      const { childStores, loader } = createLoader(async ({ cursor }) => response(cursor ? [] : records))
      const target = { directory: "/repo", sessionID: "session-a" }
      await loader.ensure(target, { reason: "navigation" })

      expect(loader.trimHistory(target)).toBe(true)

      const kept = childStores.getChild(target.directory)?.getState().message[target.sessionID] ?? []
      expect(kept.slice(0, 2).map((message) => message.id)).toEqual(["msg_0015_c", "msg_0015_u"])
      expect(loader.getSnapshot(target).cursor).toBe(olderMessagesCursor("msg_0015_c"))
      loader.dispose()
      childStores.disposeAll()
    })

    // A prompt sent from this client, answered live, then ten turns later cut by the trim.
    const sendThenTrim = async (inbox: readonly InboxFixture[]) => {
      const records = conversation("session-a", 15)
      let served = records.slice(0, 4)
      const { childStores, loader } = createLoader(
        async ({ cursor }) => cursor ? response(records.slice(6, 10)) : response(served, served.length > 4 ? "older" : undefined),
        async () => inbox,
      )
      const target = { directory: `/repo-sent-${inbox.length}`, sessionID: "session-a" }
      await loader.ensure(target, { reason: "navigation" })
      const prompt = records[4]
      loader.optimisticAdd({ ...target, message: prompt.info, parts: prompt.parts })
      loader.optimisticAdmit({ ...target, messageID: prompt.info.id })
      const store = childStores.getChild(target.directory)!
      const live = records.slice(4).map((record) => ({ ...record, info: { ...record.info } }))
      store.setState({
        message: {
          ...store.getState().message,
          [target.sessionID]: [...records.slice(0, 4).map((record) => record.info), ...live.map((record) => record.info)],
        },
        part: { ...store.getState().part, ...Object.fromEntries(live.map((record) => [record.info.id, record.parts])) },
      })
      const ids = () => store.getState().message[target.sessionID].map((message) => message.id)
      expect(loader.trimHistory(target)).toBe(true)
      expect(ids()).not.toContain(prompt.info.id)
      served = records.slice(-10)
      const done = () => { loader.dispose(); childStores.disposeAll() }
      return { loader, target, records, prompt: prompt.info.id, ids, done }
    }

    test("a trimmed prompt that was delivered does not return with the next tail refresh", async () => {
      const { loader, target, records, ids, done } = await sendThenTrim([])
      await loader.refreshTail(target, 30)
      expect(ids()).toEqual(records.slice(10).map((record) => record.info.id))
      done()
    })

    test("a trimmed prompt that was delivered does not return below an older page that stops short of it", async () => {
      const { loader, target, records, ids, done } = await sendThenTrim([])
      await loader.loadOlder(target)
      expect(ids()).toEqual(records.slice(6).map((record) => record.info.id))
      done()
    })

    test("a trimmed prompt still queued in the inbox comes back", async () => {
      const { loader, target, prompt, ids, done } = await sendThenTrim([{
        id: "msg_0002_u", sessionID: "session-a", time: { created: 5 }, delivery: "queue", type: "user", payload: { text: "hello" },
      }])
      await loader.refreshTail(target, 30)
      expect(ids()).toContain(prompt)
      done()
    })

    test("cuts nothing after a stream gap the transcript was not confirmed since", async () => {
      const { childStores, loader, target, ids } = await openWith(25)

      loader.markHistoryStale()

      expect(loader.trimHistory(target)).toBe(false)
      expect(ids()).toHaveLength(50)
      loader.dispose()
      childStores.disposeAll()
    })
  })

  test("a read that fails after OpenCode connected is an error at once", async () => {
    let calls = 0
    const { childStores, loader, connect } = createStartingLoader(async () => {
      calls += 1
      return failure(400, "rejected")
    })
    const target = { directory: "/repo", sessionID: "session-a" }

    connect()
    await loader.ensure(target, { reason: "navigation" })
    expect(calls).toBe(1)
    expect(loader.getSnapshot(target).status).toBe("error")
    loader.dispose()
    childStores.disposeAll()
  })

  test("repaints pending inbox items a cold load would otherwise hide", async () => {
    const record = createRecord("session-inbox", "msg_history", 1)
    const inbox: InboxFixture[] = [
      {
        id: "inbox_user",
        sessionID: "session-inbox",
        time: { created: 2 },
        type: "user",
        payload: { text: "new password", files: [], agents: [] },
        delivery: "steer",
      },
      {
        id: "inbox_synthetic",
        sessionID: "session-inbox",
        time: { created: 3 },
        type: "synthetic",
        payload: { text: "plan mode is off" },
        delivery: "steer",
      },
    ]
    const { childStores, loader } = createLoader(async () => response([record]), async () => inbox)
    const target = { directory: "/inbox-repo", sessionID: "session-inbox" }

    await loader.ensure(target, { reason: "navigation" })

    const state = childStores.getChild(target.directory)?.getState()
    expect(state?.message[target.sessionID]?.map((message) => message.id)).toEqual([
      "msg_history",
      "inbox_user",
      "inbox_synthetic",
    ])
    const userParts = state?.part.inbox_user ?? []
    expect(userParts).toHaveLength(1)
    expect(userParts[0]).toMatchObject({ type: "text", text: "new password" })
    loader.dispose()
    childStores.disposeAll()
  })

  test("keeps the loaded transcript when the inbox read fails", async () => {
    const record = createRecord("session-inbox-error", "msg_history", 1)
    const { childStores, loader } = createLoader(
      async () => response([record]),
      async () => {
        throw new Error("inbox unavailable")
      },
    )
    const target = { directory: "/inbox-error", sessionID: "session-inbox-error" }

    await loader.ensure(target, { reason: "navigation" })

    expect(loader.getSnapshot(target).status).toBe("ready")
    expect(childStores.getChild(target.directory)?.getState().message[target.sessionID]).toEqual([record.info])
    loader.dispose()
    childStores.disposeAll()
  })

  test("does not read the inbox for a prefetch", async () => {
    const record = createRecord("session-inbox-prefetch", "msg_history", 1)
    let inboxReads = 0
    const { childStores, loader } = createLoader(
      async () => response([record]),
      async () => {
        inboxReads += 1
        return []
      },
    )
    const target = { directory: "/inbox-prefetch", sessionID: "session-inbox-prefetch" }

    await loader.ensure(target, { reason: "prefetch" })

    expect(inboxReads).toBe(0)
    loader.dispose()
    childStores.disposeAll()
  })

  test("seeds the inbox on the first real open after a prefetch", async () => {
    const record = createRecord("session-prefetch-open", "msg_history", 1)
    let inboxReads = 0
    const { childStores, loader } = createLoader(
      async () => response([record]),
      async () => {
        inboxReads += 1
        return [
          {
            id: "inbox_prefetched",
            sessionID: "session-prefetch-open",
            time: { created: 2 },
            type: "user",
            payload: { text: "steered", files: [], agents: [] },
            delivery: "steer",
          },
        ]
      },
    )
    const target = { directory: "/inbox-prefetch-open", sessionID: "session-prefetch-open" }

    await loader.ensure(target, { reason: "prefetch" })
    expect(inboxReads).toBe(0)
    await loader.ensure(target, { reason: "navigation" })
    await new Promise((resolve) => setTimeout(resolve, 10))

    expect(inboxReads).toBe(1)
    expect(childStores.getChild(target.directory)?.getState().message[target.sessionID]?.map((message) => message.id)).toEqual([
      "msg_history",
      "inbox_prefetched",
    ])
    loader.dispose()
    childStores.disposeAll()
  })

  test("a prefetch holding a pending record reads history without the inbox, and the real open reconciles it", async () => {
    const target = { directory: "/inbox-prefetch-pending", sessionID: "session-prefetch-pending" }
    const record = createRecord(target.sessionID, "msg_history", 1)
    const steer: InboxFixture = {
      id: "msg_steer",
      sessionID: target.sessionID,
      time: { created: 2 },
      type: "user",
      payload: { text: "steered", files: [], agents: [] },
      delivery: "steer",
    }
    const pendingRow = projectInboxMessage(steer, { sessionID: target.sessionID, messageID: steer.id, created: 2 })!
    let inboxReads = 0
    let pageReads = 0
    const { childStores, loader } = createLoader(
      async () => {
        pageReads += 1
        return response([record])
      },
      async () => {
        inboxReads += 1
        return [steer]
      },
    )
    // A live enqueue reached the store before any history was loaded.
    const store = childStores.ensureChild(target.directory, { bootstrap: false })
    store.setState({
      message: { ...store.getState().message, [target.sessionID]: [pendingRow.info] },
      part: { ...store.getState().part, [steer.id]: pendingRow.parts ?? [] },
    })

    await loader.ensure(target, { reason: "prefetch" })
    expect(pageReads).toBe(1)
    expect(inboxReads).toBe(0)

    await loader.ensure(target, { reason: "navigation" })
    expect(inboxReads).toBeGreaterThan(0)
    const held = store.getState().message[target.sessionID] ?? []
    expect(held.map((message) => message.id)).toEqual(["msg_history", "msg_steer"])
    expect(isWaitingSteer(held[1]!)).toBe(true)
    loader.dispose()
    childStores.disposeAll()
  })

  for (const { inbox, kept } of [
    { inbox: "empty", kept: false },
    { inbox: "failed", kept: true },
  ] as const) test(`the real open after a prefetch settles a held steer the inbox no longer has (${inbox} inbox read)`, async () => {
    const target = { directory: `/inbox-prefetch-cancelled-${inbox}`, sessionID: "session-prefetch-cancelled" }
    const record = createRecord(target.sessionID, "msg_history", 1)
    const steer: InboxFixture = {
      id: "msg_steer",
      sessionID: target.sessionID,
      time: { created: 2 },
      type: "user",
      payload: { text: "steered", files: [], agents: [] },
      delivery: "steer",
    }
    const pendingRow = projectInboxMessage(steer, { sessionID: target.sessionID, messageID: steer.id, created: 2 })!
    let inboxReads = 0
    const { childStores, loader } = createLoader(
      async () => response([record]),
      async () => {
        inboxReads += 1
        if (inbox === "failed") throw new Error("inbox unavailable")
        return []
      },
    )
    // The steer was cancelled in OpenCode and the cancel event was missed.
    const store = childStores.ensureChild(target.directory, { bootstrap: false })
    store.setState({
      message: { ...store.getState().message, [target.sessionID]: [pendingRow.info] },
      part: { ...store.getState().part, [steer.id]: pendingRow.parts ?? [] },
    })

    await loader.ensure(target, { reason: "prefetch" })
    expect(inboxReads).toBe(0)
    expect(store.getState().message[target.sessionID]?.map((message) => message.id)).toEqual(["msg_history", "msg_steer"])

    await loader.ensure(target, { reason: "navigation" })
    expect(inboxReads).toBeGreaterThan(0)
    expect(store.getState().message[target.sessionID]?.map((message) => message.id))
      .toEqual(kept ? ["msg_history", "msg_steer"] : ["msg_history"])
    loader.dispose()
    childStores.disposeAll()
  })

  test("a reload repaints a steer as waiting and an ordinary queued send as plain pending", async () => {
    const target = { directory: "/inbox-reload", sessionID: "session-inbox-reload" }
    const record = createRecord(target.sessionID, "msg_history", 1)
    const item = (id: string, delivery: "steer" | "queue", created: number): InboxFixture => ({
      id,
      sessionID: target.sessionID,
      time: { created },
      type: "user",
      payload: { text: id, files: [], agents: [] },
      delivery,
    })
    const { childStores, loader } = createLoader(
      async () => response([record]),
      async () => [item("msg_steer", "steer", 2), item("msg_send", "queue", 3)],
    )
    await loader.ensure(target, { reason: "navigation" })
    const held = childStores.getChild(target.directory)?.getState().message[target.sessionID] ?? []
    const byID = new Map(held.map((message) => [message.id, message]))
    expect(isWaitingSteer(byID.get("msg_steer")!)).toBe(true)
    expect(byID.get("msg_send")).toMatchObject({ pending: true })
    expect(isWaitingSteer(byID.get("msg_send")!)).toBe(false)
    loader.dispose()
    childStores.disposeAll()
  })

  test("does not repaint an inbox item a live event already added", async () => {
    const record = createRecord("session-inbox-dedupe", "msg_history", 1)
    const pending: InboxFixture = {
      id: "inbox_live",
      sessionID: "session-inbox-dedupe",
      time: { created: 5 },
      type: "user",
      payload: { text: "steered", files: [], agents: [] },
      delivery: "steer",
    }
    const { childStores, loader } = createLoader(async () => response([record]), async () => [pending])
    const target = { directory: "/inbox-dedupe", sessionID: "session-inbox-dedupe" }

    loader.optimisticAdd({
      ...target,
      message: { id: pending.id, sessionID: target.sessionID, role: "user", time: { created: 5 } } satisfies UserMessage,
      parts: [],
    })
    await loader.ensure(target, { reason: "navigation" })

    const ids = childStores.getChild(target.directory)?.getState().message[target.sessionID]?.map((message) => message.id) ?? []
    expect(ids.filter((id) => id === pending.id)).toHaveLength(1)
    loader.dispose()
    childStores.disposeAll()
  })

  test("shows an inbox item enqueued during a stream gap", async () => {
    const record = createRecord("session-inbox-refresh", "msg_history", 1)
    let inbox: InboxFixture[] = []
    const { childStores, loader } = createLoader(async () => response([record]), async () => inbox)
    const target = { directory: "/inbox-refresh", sessionID: "session-inbox-refresh" }

    await loader.ensure(target, { reason: "navigation" })
    inbox = [{
      id: "inbox_refresh", sessionID: target.sessionID, time: { created: 2 }, type: "user",
      payload: { text: "steered", files: [], agents: [] }, delivery: "steer",
    }]
    loader.markHistoryStale()
    await loader.refreshTail(target, 100)

    expect(childStores.getChild(target.directory)?.getState().message[target.sessionID]?.map((message) => message.id)).toEqual(["msg_history", "inbox_refresh"])
    loader.dispose()
    childStores.disposeAll()
  })

  test("seeds the inbox when a real open promotes an in-flight prefetch", async () => {
    const record = createRecord("session-promote", "msg_history", 1)
    const page = deferred<MessagePage>()
    let inboxReads = 0
    const { childStores, loader } = createLoader(
      () => page.promise,
      async () => {
        inboxReads += 1
        return [
          {
            id: "inbox_promoted",
            sessionID: "session-promote",
            time: { created: 2 },
            type: "user",
            payload: { text: "steered", files: [], agents: [] },
            delivery: "steer",
          },
        ]
      },
    )
    const target = { directory: "/promote", sessionID: "session-promote" }

    const prefetch = loader.ensure(target, { reason: "prefetch" })
    const open = loader.ensure(target, { reason: "navigation" })
    page.resolve(response([record]))
    await Promise.all([prefetch, open])

    expect(inboxReads).toBe(1)
    const ids = childStores.getChild(target.directory)?.getState().message[target.sessionID]?.map((message) => message.id) ?? []
    expect(ids).toContain("inbox_promoted")
    loader.dispose()
    childStores.disposeAll()
  })

  test("upgrades an un-echoed non-pending optimistic message to pending when the inbox still holds it, without re-marking a delivered one", async () => {
    const record = createRecord("session-inbox-upgrade", "msg_history", 1)
    const pending: InboxFixture = {
      id: "msg_upgrade",
      sessionID: "session-inbox-upgrade",
      time: { created: 5 },
      type: "user",
      payload: { text: "raced", files: [], agents: [] },
      delivery: "steer",
    }
    const { childStores, loader } = createLoader(async () => response([record]), async () => [pending])
    const target = { directory: "/inbox-upgrade", sessionID: "session-inbox-upgrade" }

    loader.optimisticAdd({
      ...target,
      message: { id: pending.id, sessionID: target.sessionID, role: "user", time: { created: 5 } } satisfies UserMessage,
      parts: [],
    })
    await loader.ensure(target, { reason: "navigation" })

    const upgraded = childStores.getChild(target.directory)?.getState().message[target.sessionID]?.find((m) => m.id === pending.id)
    expect(upgraded).toMatchObject({ id: pending.id, role: "user", pending: true })

    // If a live delivery event clears pending before a stale inbox read completes, seeding does not re-mark it pending.
    const store = childStores.getChild(target.directory)!
    const delivered: UserMessage = { id: pending.id, sessionID: target.sessionID, role: "user", time: { created: 10 } }
    store.setState({
      message: {
        ...store.getState().message,
        [target.sessionID]: [record.info, delivered],
      },
    })
    loader.markHistoryStale()
    await loader.refreshTail(target, 30)

    const afterRefresh = store.getState().message[target.sessionID]?.find((m) => m.id === pending.id)
    expect(afterRefresh).toEqual(delivered)
    loader.dispose()
    childStores.disposeAll()
  })

  test("drops a pending user message whose cancel was missed on reconnect while keeping an in-flight un-admitted steered send", async () => {
    const history = createRecord("session-cancel-reconnect", "msg_history", 1)
    const cancelledPending: UserMessage = {
      id: "msg_cancelled",
      sessionID: "session-cancel-reconnect",
      role: "user",
      time: { created: 2 },
      pending: true,
    }
    const inflightSteer: UserMessage = {
      id: "msg_inflight",
      sessionID: "session-cancel-reconnect",
      role: "user",
      time: { created: 3 },
      pending: true,
    }
    let inbox: InboxFixture[] = []
    let failInbox = false
    const { childStores, loader } = createLoader(
      async () => response([history]),
      async () => {
        if (failInbox) throw new Error("inbox offline")
        return inbox
      },
    )
    const target = { directory: "/cancel-reconnect", sessionID: "session-cancel-reconnect" }

    await loader.ensure(target, { reason: "navigation" })
    const store = childStores.getChild(target.directory)!
    store.setState({
      message: {
        ...store.getState().message,
        [target.sessionID]: [history.info, cancelledPending],
      },
      part: {
        ...store.getState().part,
        [cancelledPending.id]: [{ id: "prt_cancelled", sessionID: target.sessionID, messageID: cancelledPending.id, type: "text", text: "cancelled" }],
      },
    })
    loader.optimisticAdd({
      ...target,
      message: inflightSteer,
      parts: [{ id: "prt_inflight", sessionID: target.sessionID, messageID: inflightSteer.id, type: "text", text: "still sending" }],
    })

    // A failed inbox read proves nothing and keeps both pending prompts.
    failInbox = true
    loader.markHistoryStale()
    await loader.refreshTail(target, 30)
    expect(messageIDs(childStores, target)).toEqual(["msg_history", "msg_cancelled", "msg_inflight"])

    // An authoritative empty inbox read drops the cancelled pending message and its parts, while keeping the un-admitted optimistic steer.
    failInbox = false
    inbox = []
    loader.markHistoryStale()
    await loader.refreshTail(target, 30)
    expect(messageIDs(childStores, target)).toEqual(["msg_history", "msg_inflight"])
    expect(store.getState().part[cancelledPending.id]).toBeUndefined()
    expect(store.getState().message[target.sessionID]?.find((m) => m.id === inflightSteer.id)).toMatchObject({ pending: true })

    // Initial/forced load also reconciles a missed cancel for a pre-existing live pending message.
    store.setState({
      message: {
        ...store.getState().message,
        [target.sessionID]: [history.info, cancelledPending, inflightSteer],
      },
    })
    await loader.ensure(target, { force: true, reason: "navigation" })
    expect(messageIDs(childStores, target)).toEqual(["msg_history", "msg_inflight"])

    loader.dispose()
    childStores.disposeAll()
  })

  test("a tail refresh on an unopened session extends back to a user prompt, including when ensure or loadComplete joins it", async () => {
    const target = { directory: "/repo-unopened-tail", sessionID: "session-unopened-tail" }
    const server = createHistoryServer(target.sessionID)
    server.records.push(createRecord(target.sessionID, "msg_old_prompt", 1, "user"))
    for (let index = 1; index <= 250; index += 1) {
      server.records.push(createRecord(target.sessionID, `msg_early_${index}`, index + 1, "assistant"))
    }
    server.records.push(createRecord(target.sessionID, "msg_prompt", 300, "user"))
    for (let index = 1; index <= 60; index += 1) {
      server.records.push(createRecord(target.sessionID, `msg_step_${index}`, 300 + index, "assistant"))
    }
    const { childStores, loader } = createLoader(server.getPage)

    // ensure() joining an in-flight tail refresh resolves with a prompt-anchored window.
    const refresh = loader.refreshTail(target, 30)
    const opened = loader.ensure(target, { reason: "navigation" })
    await Promise.all([refresh, opened])
    expect(loader.getSnapshot(target)).toMatchObject({ status: "ready", resolved: true, complete: false })
    expect(messageIDs(childStores, target)).toContain("msg_prompt")

    // loadComplete() joining an in-flight tail refresh on an unopened session walks all the way back cleanly.
    const completeTarget = { directory: "/repo-unopened-tail", sessionID: "session-unopened-complete" }
    const completeServer = createHistoryServer(completeTarget.sessionID)
    completeServer.records.push(createRecord(completeTarget.sessionID, "msg_first_prompt", 1, "user"))
    for (let index = 1; index <= 250; index += 1) {
      completeServer.records.push(createRecord(completeTarget.sessionID, `msg_c_${index}`, index + 1, "assistant"))
    }
    const completeLoader = createLoader(completeServer.getPage)
    const tail = completeLoader.loader.refreshTail(completeTarget, 30)
    const full = completeLoader.loader.loadComplete(completeTarget)
    await Promise.all([tail, full])
    expect(completeLoader.loader.getSnapshot(completeTarget)).toMatchObject({ status: "ready", resolved: true, complete: true })
    expect(messageIDs(completeLoader.childStores, completeTarget)).toHaveLength(251)

    // Reconnect refreshTail on an unresolved session with cached turns preserves the cached window boundary.
    const cachedTarget = { directory: "/repo-unopened-tail", sessionID: "session-cached-reconnect" }
    const cachedServer = createHistoryServer(cachedTarget.sessionID)
    cachedServer.append(80, 4) // 20 user prompts, 4 messages each
    const cachedLoader = createLoader(cachedServer.getPage)
    const store = cachedLoader.childStores.ensureChild(cachedTarget.directory, { bootstrap: false })
    const cachedRecords = cachedServer.records.slice(-40).map((record) => ({ info: { ...record.info }, parts: [...record.parts] }))
    markCachedTranscript(cachedRecords)
    store.setState({
      message: { [cachedTarget.sessionID]: cachedRecords.map((record) => record.info) },
      part: Object.fromEntries(cachedRecords.map((record) => [record.info.id, record.parts])),
    })
    await cachedLoader.loader.refreshTail(cachedTarget, 30)
    expect(cachedLoader.loader.getSnapshot(cachedTarget)).toMatchObject({ status: "ready", resolved: true, complete: false })
    expect(messageIDs(cachedLoader.childStores, cachedTarget)).toEqual(cachedServer.records.slice(-40).map((record) => record.info.id))

    // A live assistant message arriving during an unresolved refreshTail stays after the fetched history.
    const liveTarget = { directory: "/repo-unopened-tail", sessionID: "session-cached-live" }
    const liveServer = createHistoryServer(liveTarget.sessionID)
    liveServer.append(40, 4)
    const pendingPage = deferred<MessagePage>()
    const liveLoader = createLoader(() => pendingPage.promise)
    const liveStore = liveLoader.childStores.ensureChild(liveTarget.directory, { bootstrap: false })
    const liveCached = liveServer.records.map((record) => ({ info: { ...record.info }, parts: [...record.parts] }))
    markCachedTranscript(liveCached)
    liveStore.setState({
      message: { [liveTarget.sessionID]: liveCached.map((record) => record.info) },
      part: Object.fromEntries(liveCached.map((record) => [record.info.id, record.parts])),
    })
    const refreshing = liveLoader.loader.refreshTail(liveTarget, 30)
    const liveReply = createRecord(liveTarget.sessionID, "msg_live_after_cache", 999, "assistant")
    liveStore.setState({
      message: { [liveTarget.sessionID]: [...liveStore.getState().message[liveTarget.sessionID], liveReply.info] },
      part: { ...liveStore.getState().part, [liveReply.info.id]: liveReply.parts },
    })
    pendingPage.resolve(response(liveServer.records))
    await refreshing
    expect(messageIDs(liveLoader.childStores, liveTarget)).toEqual([
      ...liveServer.records.map((record) => record.info.id),
      "msg_live_after_cache",
    ])

    liveLoader.loader.dispose()
    liveLoader.childStores.disposeAll()
    cachedLoader.loader.dispose()
    cachedLoader.childStores.disposeAll()
    completeLoader.loader.dispose()
    completeLoader.childStores.disposeAll()
    loader.dispose()
    childStores.disposeAll()
  })
})
