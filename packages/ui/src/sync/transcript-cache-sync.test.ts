import { describe, expect, test } from "bun:test"
import type { Message, Part } from "@/lib/opencode/model"
import { materializeFetchedSessionPage } from "./materialization"
import { createOptimisticItem } from "./optimistic"
import { olderMessagesCursor } from "@/lib/opencode/messageCursor"
import { fitPageToCachedWindow, isCachedTranscriptRecord, markCachedTranscript } from "./transcript-cache"
import { OpencodeApiError, opencodeClient } from "@/lib/opencode/client"
import { getRuntimeKey } from "@/lib/runtime-switch"
import { buildCachedTranscript, settleSessionRead } from "./transcript-cache-sync"

const user = (id: string, created: number): Message => ({ id, sessionID: "ses_1", role: "user", time: { created } })
const answer = (id: string, created: number, completed?: number): Message => ({
  id, sessionID: "ses_1", role: "assistant", time: { created, completed }, agent: "build", providerID: "p", modelID: "m",
})
const text = (messageID: string, value: string): Part => ({ id: `${messageID}:text:0`, sessionID: "ses_1", messageID, type: "text", text: value, time: { start: 1, end: 2 } })

describe("a transcript painted from the cache", () => {
  test("the first page replaces it: records the server no longer has go, a record an event brought stays", () => {
    const cachedPrompt = user("msg_1", 1)
    const cachedAnswer = answer("msg_2", 2, 3)
    const reverted = answer("msg_3", 4, 5)
    const cached = [cachedPrompt, cachedAnswer, reverted].map((info) => ({ info, parts: [text(info.id, `cached ${info.id}`)] }))
    markCachedTranscript(cached)
    const live = answer("msg_9", 9)
    const state = {
      message: { ses_1: [...cached.map(({ info }) => info), live] },
      part: Object.fromEntries(cached.map(({ info, parts }) => [info.id, parts])),
    }
    const serverAnswer = answer("msg_2", 2, 3)
    const result = materializeFetchedSessionPage(state, "ses_1", {
      session: [user("msg_1", 1), serverAnswer],
      partsByMessageID: new Map([["msg_1", [text("msg_1", "server msg_1")]], ["msg_2", [text("msg_2", "server msg_2")]]]),
    }, new Map(), "initial")

    expect(result.messages.map((message) => message.id)).toEqual(["msg_1", "msg_2", "msg_9"])
    expect(result.messages[1]).toEqual(serverAnswer)
    expect(isCachedTranscriptRecord(result.messages[1])).toBe(false)
    expect(result.part.msg_3).toBeUndefined()
    expect(result.part.msg_2?.[0]).toMatchObject({ text: "server msg_2" })
  })

  test("a cached part that rode along with a live update of its sibling does not outlive the page", () => {
    const info = answer("msg_2", 2, 3)
    const stale = text("msg_2", "cached tool output")
    markCachedTranscript([{ info, parts: [stale] }])
    const live: Part = { id: "msg_2:text:1", sessionID: "ses_1", messageID: "msg_2", type: "text", text: "live", time: { start: 1, end: 2 } }
    const state = { message: { ses_1: [info] }, part: { msg_2: [stale, live] } }
    const result = materializeFetchedSessionPage(state, "ses_1", {
      session: [answer("msg_2", 2, 3)],
      partsByMessageID: new Map([["msg_2", [text("msg_2", "server")]]]),
    }, new Map(), "initial")
    expect(result.part.msg_2?.map((part) => part.type === "text" && part.text)).not.toContain("cached tool output")
  })

  test("a cached part equal to the server's keeps its object; the message becomes the server's, so its row shows it confirmed", () => {
    const info = answer("msg_2", 2, 3)
    const parts = [text("msg_2", "same")]
    markCachedTranscript([{ info, parts }])
    const state = { message: { ses_1: [info] }, part: { msg_2: parts } }
    const result = materializeFetchedSessionPage(state, "ses_1", {
      session: [answer("msg_2", 2, 3)],
      partsByMessageID: new Map([["msg_2", [text("msg_2", "same")]]]),
    }, new Map(), "initial")
    expect(result.messages[0]).not.toBe(info)
    expect(isCachedTranscriptRecord(result.messages[0])).toBe(false)
    expect(result.part.msg_2).toBe(parts)
    expect(parts.some((part) => isCachedTranscriptRecord(part))).toBe(false)
  })

  test("an older page leaves a confirmed window alone", () => {
    const held = [user("msg_5", 5), answer("msg_6", 6, 7)]
    const state = { message: { ses_1: held }, part: {} }
    const result = materializeFetchedSessionPage(state, "ses_1", { session: [user("msg_1", 1)], partsByMessageID: new Map() }, new Map(), "prepend")
    expect(result.messages.map((message) => message.id)).toEqual(["msg_1", "msg_5", "msg_6"])
  })
})

describe("a first page landing on a cached window", () => {
  const page = () => ({
    session: [user("msg_1", 1), answer("msg_2", 2, 3), user("msg_3", 4), answer("msg_4", 5, 6)],
    partsByMessageID: new Map([["msg_2", [text("msg_2", "old")]], ["msg_4", [text("msg_4", "new")]]]),
    cursor: undefined,
    complete: true,
  })

  test("starts where the cached window starts, so no rows appear above the reader and older history stays one page away", () => {
    const cached = [user("msg_3", 4), answer("msg_4", 5, 6)]
    markCachedTranscript(cached.map((info) => ({ info, parts: [] })))
    const fitted = fitPageToCachedWindow({ message: { ses_1: cached }, session: [] }, "ses_1", page())
    expect(fitted.session.map((message) => message.id)).toEqual(["msg_3", "msg_4"])
    expect([...fitted.partsByMessageID.keys()]).toEqual(["msg_4"])
    expect(fitted.complete).toBe(false)
    expect(fitted.cursor).toBe(olderMessagesCursor("msg_3"))
  })

  test("leaves the page whole when nothing on screen came from the cache, or the cached start is not in it", () => {
    expect(fitPageToCachedWindow({ message: { ses_1: [user("msg_3", 4)] }, session: [] }, "ses_1", page()).session).toHaveLength(4)
    const gone = user("msg_9", 9)
    markCachedTranscript([{ info: gone, parts: [] }])
    expect(fitPageToCachedWindow({ message: { ses_1: [gone] }, session: [] }, "ses_1", page()).session).toHaveLength(4)
  })

  test("leaves the page whole while a revert is staged, so its boundary stays in the window", () => {
    const cached = [user("msg_3", 4), answer("msg_4", 5, 6)]
    markCachedTranscript(cached.map((info) => ({ info, parts: [] })))
    const state = { message: { ses_1: cached }, session: [{ id: "ses_1", revert: { messageID: "msg_1" } }] }
    expect(fitPageToCachedWindow(state, "ses_1", page()).session).toHaveLength(4)
  })
})

describe("what gets cached", () => {
  const settled = [user("msg_1", 1), answer("msg_2", 2, 3)]
  const parts = { msg_2: [text("msg_2", "done")] }

  test("a session at rest is cached with its parts", () => {
    const records = buildCachedTranscript({ message: { ses_1: settled }, part: parts, session_status: {} }, "ses_1")
    expect(records).toEqual([{ info: settled[0], parts: [] }, { info: settled[1], parts: parts.msg_2 }])
  })

  test("a running turn, a busy status or an unanswered prompt is not cached", () => {
    const running = [...settled, user("msg_3", 4), answer("msg_4", 5)]
    expect(buildCachedTranscript({ message: { ses_1: running }, part: {}, session_status: {} }, "ses_1")).toBe("unsettled")
    expect(buildCachedTranscript({ message: { ses_1: settled }, part: {}, session_status: { ses_1: { type: "busy" } } }, "ses_1")).toBe("unsettled")
    expect(buildCachedTranscript({ message: { ses_1: [...settled, user("msg_3", 4)] }, part: {}, session_status: {} }, "ses_1")).toBe("unsettled")
  })

  test("a reply from the previous turn does not make an unechoed prompt cacheable", () => {
    const { message: local } = createOptimisticItem(user("msg_local", 3), [])
    const state = { message: { ses_1: [settled[0], local, settled[1]] }, part: parts, session_status: {} }
    expect(buildCachedTranscript(state, "ses_1")).toBe("unsettled")
  })

  const turns = (count: number, steps: number) => Array.from({ length: count }, (_, turn) => [
    user(`msg_u${turn}`, turn * 100),
    ...Array.from({ length: steps }, (_, step) => answer(`msg_a${turn}_${step}`, turn * 100 + step + 1, turn * 100 + step + 1)),
  ]).flat()
  const firstCachedID = (messages: Message[]) => {
    const records = buildCachedTranscript({ message: { ses_1: messages }, part: {}, session_status: {} }, "ses_1")
    return Array.isArray(records) ? records[0]?.info.id : records
  }

  test("the copy covers the window the first page loads, so the page adds no rows above it", () => {
    expect(firstCachedID(turns(80, 1))).toBe("msg_u30")
    expect(firstCachedID(turns(15, 1))).toBe("msg_u0")
  })

  test("ten turns that outgrow a page are kept whole", () => {
    expect(firstCachedID(turns(20, 19))).toBe("msg_u10")
  })
})

describe("a session read that fails", () => {
  const target = { directory: "/repo", sessionID: "ses_1" }
  const notFound = () => new OpencodeApiError("session.messages", "Session not found", { status: 404, tag: "NotFoundError" })
  const cachedRow = () => {
    const info = answer("msg_1", 1, 2)
    markCachedTranscript([{ info, parts: [] }])
    return info
  }
  const settle = (reads: Array<{ status: string; error: Error | null }>, messages: Message[] = [], directory = target.directory) => {
    let index = 0
    let notify = () => {}
    const dropped: string[] = []
    const scheduled: number[] = []
    const retries: Array<() => void> = []
    let forced = 0
    settleSessionRead({
      loader: {
        getSnapshot: () => reads[Math.min(index, reads.length - 1)],
        subscribe: (_target, listener) => {
          notify = listener
          return () => { notify = () => {} }
        },
        ensure: async () => {
          forced += 1
          index += 1
        },
      },
      store: { getState: () => ({ message: { ses_1: messages } }) },
      target: { ...target, directory },
      runtimeKey: getRuntimeKey(),
      onMissing: ({ sessionId }) => dropped.push(sessionId),
      schedule: (ms, run) => {
        scheduled.push(ms)
        retries.push(run)
      },
    })
    return { dropped, scheduled, retries, forced: () => forced, advance: () => { index += 1; notify() } }
  }

  test("drops the session when the server says it does not exist", () => {
    expect(settle([{ status: "error", error: notFound() }]).dropped).toEqual(["ses_1"])
  })

  test("only a session missing at the machine root confirms deletion", async () => {
    const original = opencodeClient.getSession
    const reads: (string | null | undefined)[] = []
    try {
      let failure: Error = new Error("offline")
      opencodeClient.getSession = async (_id, directory) => { reads.push(directory); throw failure }
      const missing = () => settle([{ status: "error", error: notFound() }], [cachedRow()], "/nodes/aaaaaaaaaaaa/old")
      const offline = missing()
      await Promise.resolve()
      expect(offline.dropped).toEqual([])
      expect(offline.scheduled).toEqual([1000])
      failure = notFound()
      const gone = missing()
      await Promise.resolve()
      expect(gone.dropped).toEqual(["ses_1"])
      expect(reads).toEqual(["/nodes/aaaaaaaaaaaa", "/nodes/aaaaaaaaaaaa"])
    } finally {
      opencodeClient.getSession = original
    }
  })

  test("keeps the session for a missing folder, a server failure, a timeout or a read that went through", () => {
    for (const error of [new OpencodeApiError("session.messages", "gone", { status: 404, tag: "LocationNotFoundError" }), new OpencodeApiError("session.messages", "boom", { status: 500 }), new Error("timeout"), null]) {
      expect(settle([{ status: error ? "error" : "ready", error }]).dropped).toEqual([])
    }
  })

  test("waits for a background re-read of a session already on screen and drops it when that read finds it gone", () => {
    const run = settle([{ status: "loading", error: null }, { status: "error", error: notFound() }])
    expect(run.dropped).toEqual([])
    run.advance()
    expect(run.dropped).toEqual(["ses_1"])
  })

  test("a failed read under the cached copy tries again by itself, waiting longer each time", async () => {
    const failed = { status: "error", error: new OpencodeApiError("session.messages", "boom", { status: 500 }) }
    const run = settle([failed, failed, { status: "ready", error: null }], [cachedRow()])
    expect(run.scheduled).toEqual([1_000])
    run.retries[0]()
    await Promise.resolve()
    await Promise.resolve()
    expect(run.forced()).toBe(1)
    expect(run.scheduled).toEqual([1_000, 2_000])
    run.retries[1]()
    await Promise.resolve()
    await Promise.resolve()
    expect(run.scheduled).toEqual([1_000, 2_000])
  })

  test("two opens of one failed session keep one retry, so reads never pile up between attempts", async () => {
    const failed = { status: "error", error: new OpencodeApiError("session.messages", "boom", { status: 500 }) }
    const first = settle([failed, failed], [cachedRow()])
    const second = settle([failed, failed], [cachedRow()])
    first.retries[0]()
    await Promise.resolve()
    expect(first.forced()).toBe(0)
    second.retries[0]()
    await Promise.resolve()
    expect(second.forced()).toBe(1)
  })

  test("a failed read with nothing cached on screen leaves the error card to the user", () => {
    const run = settle([{ status: "error", error: new OpencodeApiError("session.messages", "boom", { status: 500 }) }])
    expect(run.scheduled).toEqual([])
  })
})
