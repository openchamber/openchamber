import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test"
import { create } from "zustand"
import { setNativeAppActive } from "@/lib/appActivity"
import { opencodeClient } from "@/lib/opencode/client"
import type { Message, Part, Session, SessionStatus } from "@/lib/opencode/model"
import type { DirectoryStore } from "./child-store"
import { recordDirectoryRecoveryEvent } from "./directory-recovery-snapshots"
import { applyGlobalSessionStatusEvent, replaceGlobalSessionStatusById, useGlobalSessionStatusStore } from "./global-session-status"
import { fetchRecentSendConfirmationRecords, reconcileConfirmedSendStatus } from "./send-confirmation"
import { INITIAL_STATE } from "./types"

type ScheduledTask = {
  at: number
  run: () => void
  cancelled: boolean
}

function createFakeClock() {
  let now = 0
  const tasks: ScheduledTask[] = []

  const schedule = (ms: number, run: () => void): (() => void) => {
    const task: ScheduledTask = { at: now + ms, run, cancelled: false }
    tasks.push(task)
    return () => {
      task.cancelled = true
    }
  }

  const flushMicrotasks = async () => {
    for (let i = 0; i < 8; i += 1) await Promise.resolve()
  }

  const advance = async (ms: number) => {
    const target = now + ms
    await flushMicrotasks()
    while (true) {
      let nextIndex = -1
      for (let i = 0; i < tasks.length; i += 1) {
        const candidate = tasks[i]
        if (candidate.cancelled || candidate.at > target) continue
        if (nextIndex === -1 || candidate.at < tasks[nextIndex].at) nextIndex = i
      }
      if (nextIndex === -1) break
      const [task] = tasks.splice(nextIndex, 1)
      if (task.cancelled) continue
      now = task.at
      task.run()
      await flushMicrotasks()
    }
    now = target
  }

  return {
    now: () => now,
    schedule,
    flushMicrotasks,
    advance,
  }
}

const userRecord = (sessionID: string, id: string, text = "hello") => ({
  info: { id, role: "user" as const, sessionID, time: { created: 1 } },
  parts: [{ id: `part-${id}`, sessionID, messageID: id, type: "text" as const, text }],
}) satisfies { info: Message; parts: Part[] }

describe("fetchRecentSendConfirmationRecords", () => {
  const originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, "window")
  const originalDocumentDescriptor = Object.getOwnPropertyDescriptor(globalThis, "document")
  let fakeWindow: EventTarget
  let fakeDocument: EventTarget & { visibilityState: "visible" | "hidden" }

  const setVisibility = (state: "visible" | "hidden") => {
    fakeDocument.visibilityState = state
    fakeDocument.dispatchEvent(new Event("visibilitychange"))
  }

  beforeEach(() => {
    fakeWindow = new EventTarget()
    fakeDocument = Object.assign(new EventTarget(), { visibilityState: "visible" as const })
    Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value: fakeWindow })
    Object.defineProperty(globalThis, "document", { configurable: true, writable: true, value: fakeDocument })
  })

  afterEach(() => {
    setNativeAppActive(null)
    if (originalWindowDescriptor) Object.defineProperty(globalThis, "window", originalWindowDescriptor)
    else Reflect.deleteProperty(globalThis, "window")
    if (originalDocumentDescriptor) Object.defineProperty(globalThis, "document", originalDocumentDescriptor)
    else Reflect.deleteProperty(globalThis, "document")
  })

  test("pauses while hidden even when isConnected is stale true, then waits for reconnect after visibilitychange and confirms", async () => {
    const clock = createFakeClock()
    let connected = true
    const listeners = new Set<(value: boolean) => void>()
    const setConnected = (value: boolean) => {
      connected = value
      for (const listener of [...listeners]) listener(value)
    }

    let messageReads = 0
    let records: Array<{ info: Message; parts: Part[] }> = []

    setVisibility("hidden")
    let settled = false
    const confirmation = fetchRecentSendConfirmationRecords(
      "ses-bg-admitted",
      "msg-1",
      "/repo",
      () => true,
      {
        isConnected: () => connected,
        subscribeConnected: (listener) => {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
        getSessionMessages: async () => {
          messageReads += 1
          return records
        },
        getSessionMessage: async () => {
          throw Object.assign(new Error("not found"), { status: 404 })
        },
        schedule: clock.schedule,
      },
    ).finally(() => { settled = true })

    await clock.advance(60_000)
    expect(settled).toBe(false)
    expect(messageReads).toBe(0)

    records = [userRecord("ses-bg-admitted", "msg-1", "sent right before background")]
    setConnected(false)
    setVisibility("visible")
    await clock.advance(500)
    expect(settled).toBe(false)
    expect(messageReads).toBe(0)

    setConnected(true)
    const result = await confirmation
    expect(messageReads).toBe(1)
    expect(result?.kind).toBe("tail")
    expect(result?.resumedFromBackground).toBe(true)
    expect(result?.kind === "tail" ? result.records[0]?.info.id : null).toBe("msg-1")
  })

  test("resumes on openchamber:system-resume even when visibilityState lags as hidden and grants the post-resume reconnect window", async () => {
    const clock = createFakeClock()
    let connected = false
    const listeners = new Set<(value: boolean) => void>()
    const setConnected = (value: boolean) => {
      connected = value
      for (const listener of [...listeners]) listener(value)
    }

    let messageReads = 0
    const admitted = userRecord("ses-native", "msg-native", "sent on ios")
    setVisibility("hidden")

    let settled = false
    const confirmation = fetchRecentSendConfirmationRecords(
      "ses-native",
      "msg-native",
      "/repo",
      () => true,
      {
        isConnected: () => connected,
        subscribeConnected: (listener) => {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
        getSessionMessages: async () => {
          messageReads += 1
          return [admitted]
        },
        getSessionMessage: async () => {
          throw Object.assign(new Error("not found"), { status: 404 })
        },
        schedule: clock.schedule,
      },
    ).finally(() => { settled = true })

    await clock.advance(120_000)
    expect(settled).toBe(false)
    expect(messageReads).toBe(0)

    // Keep visibilityState stuck at hidden to mirror WKWebView lag behind Capacitor appStateChange,
    // and verify the post-resume reconnect budget covers LAN-to-Relay failover (4.5s < 6s).
    fakeWindow.dispatchEvent(new Event("openchamber:system-resume"))
    await clock.advance(4500)
    expect(settled).toBe(false)
    expect(messageReads).toBe(0)

    setConnected(true)
    const result = await confirmation
    expect(messageReads).toBe(1)
    expect(result?.kind).toBe("tail")
    expect(result?.resumedFromBackground).toBe(true)
    expect(result?.kind === "tail" ? result.records[0]?.info.id : null).toBe("msg-native")
  })

  test("waits while hidden when a message never reached the server, then exhausts 3 bounded visible reads and returns null", async () => {
    const clock = createFakeClock()
    let messageReads = 0
    setVisibility("hidden")

    let settled = false
    const confirmation = fetchRecentSendConfirmationRecords(
      "ses-missing",
      "msg-missing",
      "/repo",
      () => true,
      {
        isConnected: () => true,
        getSessionMessages: async () => {
          messageReads += 1
          return []
        },
        getSessionMessage: async () => {
          throw Object.assign(new Error("not found"), { status: 404 })
        },
        schedule: clock.schedule,
      },
    ).finally(() => { settled = true })

    await clock.advance(60_000)
    expect(settled).toBe(false)
    expect(messageReads).toBe(0)

    setVisibility("visible")
    await clock.flushMicrotasks()
    expect(messageReads).toBe(1)

    await clock.advance(250)
    expect(messageReads).toBe(2)

    await clock.advance(500)
    const result = await confirmation
    expect(messageReads).toBe(3)
    expect(result).toBeNull()
  })

  test("pauses without burning visible attempts when the page hides mid-read", async () => {
    const clock = createFakeClock()
    let messageReads = 0
    const rejecters: Array<(error: Error) => void> = []
    const admitted = userRecord("ses-mid-hide", "msg-mid", "hidden mid read")

    let settled = false
    const confirmation = fetchRecentSendConfirmationRecords(
      "ses-mid-hide",
      "msg-mid",
      "/repo",
      () => true,
      {
        isConnected: () => true,
        getSessionMessages: async () => {
          messageReads += 1
          if (messageReads === 1) {
            return new Promise<Array<{ info: Message; parts: Part[] }>>((_, reject) => {
              rejecters.push(reject)
            })
          }
          return [admitted]
        },
        getSessionMessage: async () => {
          throw Object.assign(new Error("not found"), { status: 404 })
        },
        schedule: clock.schedule,
      },
    ).finally(() => { settled = true })

    await clock.flushMicrotasks()
    expect(messageReads).toBe(1)

    setVisibility("hidden")
    rejecters[0]?.(new Error("aborted on suspend"))
    await clock.advance(60_000)
    expect(settled).toBe(false)
    expect(messageReads).toBe(1)

    setVisibility("visible")
    const result = await confirmation
    expect(messageReads).toBe(2)
    expect(result?.kind).toBe("tail")
    expect(result?.kind === "tail" ? result.records[0]?.info.id : null).toBe("msg-mid")
  })

  test("foreground ambiguous abort stays bounded to the 3s reconnect timeout plus 3 retry attempts", async () => {
    const clock = createFakeClock()
    let messageReads = 0

    let settled = false
    const confirmation = fetchRecentSendConfirmationRecords(
      "ses-fg-bounded",
      "msg-fg",
      "/repo",
      () => true,
      {
        isConnected: () => false,
        getSessionMessages: async () => {
          messageReads += 1
          return []
        },
        getSessionMessage: async () => {
          throw Object.assign(new Error("not found"), { status: 404 })
        },
        schedule: clock.schedule,
      },
    ).finally(() => { settled = true })

    await clock.advance(2900)
    expect(settled).toBe(false)
    expect(messageReads).toBe(0)

    await clock.advance(100)
    expect(messageReads).toBe(1)

    await clock.advance(250)
    expect(messageReads).toBe(2)

    await clock.advance(500)
    const result = await confirmation
    expect(settled).toBe(true)
    expect(messageReads).toBe(3)
    expect(clock.now()).toBe(3750)
    expect(result).toBeNull()
  })

  test("resets the visible reconnect budget after hiding partway through a reconnect wait", async () => {
    const clock = createFakeClock()
    let connected = false
    const listeners = new Set<(value: boolean) => void>()
    const setConnected = (value: boolean) => {
      connected = value
      for (const listener of [...listeners]) listener(value)
    }

    let messageReads = 0
    const admitted = userRecord("ses-rehide", "msg-rehide", "rehidden")

    const confirmation = fetchRecentSendConfirmationRecords(
      "ses-rehide",
      "msg-rehide",
      "/repo",
      () => true,
      {
        isConnected: () => connected,
        subscribeConnected: (listener) => {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
        getSessionMessages: async () => {
          messageReads += 1
          return [admitted]
        },
        getSessionMessage: async () => {
          throw Object.assign(new Error("not found"), { status: 404 })
        },
        schedule: clock.schedule,
      },
    )

    // Spend 2.5s of the initial 3s visible reconnect window, then hide for 60s.
    await clock.advance(2500)
    expect(messageReads).toBe(0)

    setVisibility("hidden")
    await clock.advance(60_000)
    expect(messageReads).toBe(0)

    // Returning to foreground grants a fresh post-resume reconnect budget rather than only 500ms.
    setVisibility("visible")
    await clock.advance(2000)
    expect(messageReads).toBe(0)

    setConnected(true)
    const result = await confirmation
    expect(messageReads).toBe(1)
    expect(result?.kind).toBe("tail")
    expect(result?.kind === "tail" ? result.records[0]?.info.id : null).toBe("msg-rehide")
  })

  test("cancels backgrounded confirmation and aborts in-flight reads immediately when the runtime changes", async () => {
    const clock = createFakeClock()
    let currentRuntime = true
    let aborted = false

    const confirmation = fetchRecentSendConfirmationRecords(
      "ses-switch",
      "msg-switch",
      "/repo",
      () => currentRuntime,
      {
        isConnected: () => true,
        getSessionMessages: (_sessionId, _limit, _directory, signal) =>
          new Promise<Array<{ info: Message; parts: Part[] }>>((_, reject) => {
            signal?.addEventListener("abort", () => {
              aborted = true
              reject(new DOMException("aborted", "AbortError"))
            })
          }),
        getSessionMessage: async () => {
          throw Object.assign(new Error("not found"), { status: 404 })
        },
        schedule: clock.schedule,
      },
    )

    await clock.flushMicrotasks()
    expect(aborted).toBe(false)

    currentRuntime = false
    fakeWindow.dispatchEvent(new Event("openchamber:runtime-endpoint-changed"))

    const result = await confirmation
    expect(aborted).toBe(true)
    expect(result).toBeNull()
  })

  test("reports older-than-tail when an admitted prompt moved past the 30-record tail while backgrounded", async () => {
    const clock = createFakeClock()
    let singleReads = 0
    const newerRecords = Array.from({ length: 30 }, (_, index) => ({
      info: {
        id: `msg-newer-${index}`,
        role: "assistant" as const,
        sessionID: "ses-deep",
        time: { created: 100 + index },
        agent: "build",
        providerID: "test",
        modelID: "test",
      },
      parts: [],
    }))
    const admitted = userRecord("ses-deep", "msg-deep", "long turn while backgrounded")
    setVisibility("hidden")

    const confirmation = fetchRecentSendConfirmationRecords(
      "ses-deep",
      "msg-deep",
      "/repo",
      () => true,
      {
        isConnected: () => true,
        getSessionMessages: async () => newerRecords,
        getSessionMessage: async () => {
          singleReads += 1
          return admitted
        },
        schedule: clock.schedule,
      },
    )

    await clock.advance(60_000)
    expect(singleReads).toBe(0)

    setVisibility("visible")
    const result = await confirmation
    expect(singleReads).toBe(1)
    expect(result).toEqual({ kind: "older-than-tail", resumedFromBackground: true })
  })

  test("native background holds the read while the page still reports visible, and the native return alone settles it", async () => {
    const clock = createFakeClock()
    let messageReads = 0
    setNativeAppActive(false)

    const confirmation = fetchRecentSendConfirmationRecords("ses-native-bg", "msg-1", "/repo", () => true, {
      isConnected: () => true,
      getSessionMessages: async () => {
        messageReads += 1
        return [userRecord("ses-native-bg", "msg-1")]
      },
      getSessionMessage: async () => { throw new Error("unexpected lookup") },
      schedule: clock.schedule,
    })

    // iOS announces the return before the app is active; that is not yet a foreground app.
    fakeWindow.dispatchEvent(new Event("openchamber:system-resume"))
    await clock.advance(60_000)
    expect(messageReads).toBe(0)

    setNativeAppActive(true)
    const result = await confirmation
    expect(messageReads).toBe(1)
    expect(result?.kind).toBe("tail")
    expect(result?.resumedFromBackground).toBe(true)
  })

  test("a native return before the POST rejected confirms without another event while the page still reports hidden", async () => {
    const clock = createFakeClock()
    let connected = false
    let messageReads = 0
    setNativeAppActive(false)
    setVisibility("hidden")
    setNativeAppActive(true)

    const confirmation = fetchRecentSendConfirmationRecords("ses-native-early", "msg-1", "/repo", () => true, {
      isConnected: () => connected,
      getSessionMessages: async () => {
        messageReads += 1
        return [userRecord("ses-native-early", "msg-1")]
      },
      getSessionMessage: async () => { throw new Error("unexpected lookup") },
      schedule: clock.schedule,
    }, true)

    // The return already happened, so the longer reconnect window applies from the start.
    await clock.advance(4500)
    expect(messageReads).toBe(0)
    connected = true
    await clock.advance(100)
    const result = await confirmation
    expect(messageReads).toBe(1)
    expect(result?.kind).toBe("tail")
    expect(result?.resumedFromBackground).toBe(true)
  })

  for (const [name, pageSize, lookupsBeforeReturn] of [
    ["an empty page", 0, 0],
    ["a full page, without starting the exact lookup", 30, 0],
    ["a 404 from the exact lookup", 30, 1],
  ] as const) test(`the last attempt retries after the return when the app left during ${name}`, async () => {
    const clock = createFakeClock()
    const newer = Array.from({ length: pageSize }, (_, index) => userRecord("ses-miss", `msg-newer-${index}`))
    let messageReads = 0
    let lookups = 0
    let admitted = false
    let settled = false
    const confirmation = fetchRecentSendConfirmationRecords("ses-miss", "msg-1", "/repo", () => true, {
      isConnected: () => true,
      getSessionMessages: async () => {
        messageReads += 1
        if (admitted) return [userRecord("ses-miss", "msg-1")]
        if (messageReads < 3) return []
        if (lookupsBeforeReturn === 0) setVisibility("hidden")
        return newer
      },
      getSessionMessage: async () => {
        lookups += 1
        setVisibility("hidden")
        throw Object.assign(new Error("not found"), { status: 404 })
      },
      schedule: clock.schedule,
    }).finally(() => { settled = true })

    await clock.advance(60_000)
    expect(messageReads).toBe(3)
    expect(lookups).toBe(lookupsBeforeReturn)
    expect(settled).toBe(false)

    admitted = true
    setVisibility("visible")
    await clock.advance(1000)
    const result = await confirmation
    expect(messageReads).toBe(4)
    expect(result?.kind).toBe("tail")
  })
})

describe("reconcileConfirmedSendStatus", () => {
  const directory = "/repo"
  const busy: SessionStatus = { type: "busy" }
  const session = (id: string): Session => ({
    id, projectID: "project", directory, title: id, time: { created: 1, updated: 1 }, cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  })

  const setup = () => {
    const store = create<DirectoryStore>()((set) => ({
      ...INITIAL_STATE,
      session: [session("ses-sent"), session("ses-other")],
      session_status: { "ses-sent": busy },
      patch: (partial) => set(partial),
      replace: (next) => set(next),
    }))
    replaceGlobalSessionStatusById(new Map([["ses-sent", { status: busy, directory }]]))
    let resolve: (statuses: Record<string, SessionStatus> | null) => void = () => {}
    const response = new Promise<Record<string, SessionStatus> | null>((settle) => { resolve = settle })
    spyOn(opencodeClient, "getActiveSessionStatuses").mockImplementation(() => response)
    const startTurn = (sessionID: string) => {
      const event = { type: "session.status" as const, properties: { sessionID, status: busy } }
      recordDirectoryRecoveryEvent(store, event)
      store.setState((state) => ({ session_status: { ...state.session_status, [sessionID]: busy } }))
      applyGlobalSessionStatusEvent(directory, event)
    }
    return { store, answer: { resolve }, startTurn }
  }

  afterEach(() => {
    spyOn(opencodeClient, "getActiveSessionStatuses").mockRestore()
    replaceGlobalSessionStatusById(new Map())
  })

  const shown = (store: ReturnType<typeof setup>["store"], id: string) => [
    store.getState().session_status[id]?.type,
    useGlobalSessionStatusStore.getState().activeSessionIds.has(id),
  ]

  test("settles the chat and the sidebar for a finished turn that missed its idle event", async () => {
    const { store, answer } = setup()
    const reconciled = reconcileConfirmedSendStatus(store, "ses-sent", directory, () => true)
    answer.resolve({})
    await reconciled
    expect(shown(store, "ses-sent")).toEqual(["idle", false])
  })

  test("keeps turns that started before an older idle snapshot returned", async () => {
    const { store, answer, startTurn } = setup()
    const reconciled = reconcileConfirmedSendStatus(store, "ses-sent", directory, () => true)
    startTurn("ses-sent")
    startTurn("ses-other")
    answer.resolve({})
    await reconciled
    expect(shown(store, "ses-sent")).toEqual(["busy", true])
    expect(shown(store, "ses-other")).toEqual(["busy", true])
  })

  test("a failed status read changes nothing", async () => {
    const { store, answer } = setup()
    const reconciled = reconcileConfirmedSendStatus(store, "ses-sent", directory, () => true)
    answer.resolve(null)
    await reconciled
    expect(shown(store, "ses-sent")).toEqual(["busy", true])
  })
})
