import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test"
import type { OpenCodeClient, OpenCodeEvent } from "@opencode/client"
import type { SyncEvent } from "@/lib/opencode/events"
import type { JsonValue } from "@/lib/opencode/model"
import { adoptRelayTunnel, deactivateRelayTunnel } from "@/lib/relay/runtime-tunnel"
import type { RelayTunnelClient, RelayTunnelWebSocket } from "@/lib/relay/tunnel-client"
import { clearRuntimeUrlAuthToken, refreshRuntimeUrlAuthToken, setRuntimeUrlAuthToken } from "@/lib/runtime-auth"
import { useAuthSessionStore } from "@/lib/runtime-auth-expiry"
import { classifyStreamPayload, createEventPipeline } from "./event-pipeline"
import { ChildStoreManager } from "./child-store"
import { subscribeDirectorySessionMessages } from "./session-message-subscribers"
import { isSessionTextShown, setActiveSession, setExternallyViewedSession } from "./viewed-sessions"
import type { UpstreamStream } from "./upstream-stream"

const failAfter = (ms: number) => new Promise<never>((_, reject) => {
  setTimeout(() => reject(new Error("Timed out waiting for event pipeline flush")), ms)
})

const base = { id: "evt_1", created: 1000, location: { directory: "/repo" } }
const durable = { aggregateID: "ses_1", seq: 1, version: 1 as const }

function textEnded(text: string): OpenCodeEvent {
  return { ...base, type: "session.text.ended", durable, data: { sessionID: "ses_1", assistantMessageID: "msg_1", ordinal: 0, text } }
}

function textDelta(delta: string): OpenCodeEvent {
  return { ...base, type: "session.text.delta", data: { sessionID: "ses_1", assistantMessageID: "msg_1", ordinal: 0, delta } }
}

function statusEvent(type: "busy" | "retry"): OpenCodeEvent {
  return {
    ...base,
    type: "session.status",
    data: {
      sessionID: "ses_1",
      status: type === "busy" ? { type } : { type, attempt: 1, message: "retrying", next: 1 },
    },
  }
}

/** A raw stream payload: wire events, or OpenChamber's own bridge events. */
type StreamPayload = OpenCodeEvent | { type: string; properties: Record<string, JsonValue> }

/** `keepalives` counts SSE comments sent before the events. They are activity without an event. */
function createSdk(events: StreamPayload[], streamFinished: () => void, keepalives = 0): OpenCodeClient {
  const subscribe = ({ signal, onActivity }: { signal?: AbortSignal; onActivity?: () => void }) => ({
    async *[Symbol.asyncIterator]() {
      for (let sent = 0; sent < keepalives; sent += 1) {
        onActivity?.()
      }
      for (const payload of events) {
        yield payload as OpenCodeEvent
      }
      streamFinished()
      await new Promise<void>((resolve) => {
        if (!signal || signal.aborted) {
          resolve()
          return
        }
        signal.addEventListener("abort", () => resolve(), { once: true })
      })
    },
  })
  // SAFETY: the pipeline only touches `event.subscribe` on the client.
  return { event: { subscribe } } as unknown as OpenCodeClient
}

const messageStore = new ChildStoreManager().ensureChild("/repo", { bootstrap: false })
let stopReading = () => {}
const SURFACES: Array<[string, () => void, () => void]> = [
  ["main chat", () => setActiveSession("/repo", "ses_1"), () => setActiveSession("", "")],
  ["side chat", () => setExternallyViewedSession("/repo", "ses_1", true), () => setExternallyViewedSession("/repo", "ses_1", false)],
  ["another panel", () => { stopReading = subscribeDirectorySessionMessages(messageStore, "ses_1", () => undefined) }, () => stopReading()],
]

const describeEvent = (event: SyncEvent): string => {
  if (event.type === "message.part.delta") return `delta:${event.properties.delta}`
  if (event.type === "message.part.updated" && event.properties.part.type === "text") return `updated:${event.properties.part.text}`
  return event.type
}

async function collect(events: StreamPayload[], expected: number): Promise<{ directory: string; events: SyncEvent[] }> {
  let resolveStreamFinished!: () => void
  const streamFinished = new Promise<void>((resolve) => {
    resolveStreamFinished = resolve
  })
  let resolveDelivered!: () => void
  const deliveredAll = new Promise<void>((resolve) => {
    resolveDelivered = resolve
  })
  const delivered: SyncEvent[] = []
  let deliveredDirectory = ""
  const pipeline = createEventPipeline({
    sdk: createSdk(events, resolveStreamFinished),
    onEvents: (directory, batch) => {
      deliveredDirectory = directory
      delivered.push(...batch)
      if (delivered.length >= expected) resolveDelivered()
    },
    transport: "sse",
    heartbeatTimeoutMs: 1_000,
  })
  try {
    await streamFinished
    await Promise.race([deliveredAll, failAfter(500)])
  } finally {
    pipeline.cleanup()
  }
  return { directory: deliveredDirectory, events: delivered }
}

describe("createEventPipeline", () => {
  for (const shown of [true, false]) test(`publishes a delta burst on one paint only when it is on screen: ${shown}`, async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "window")
    const paints = new Map<number, FrameRequestCallback>()
    Object.defineProperty(globalThis, "window", { configurable: true, value: Object.assign(new EventTarget(), {
      location: new URL("http://runtime.test"),
      requestAnimationFrame: (run: FrameRequestCallback) => { paints.set(1, run); return 1 },
      cancelAnimationFrame: (id: number) => paints.delete(id),
    }) })
    const received: string[] = []
    let queued!: () => void
    const ready = new Promise<void>(resolve => { queued = resolve })
    const pipeline = createEventPipeline({
      sdk: createSdk([textDelta("a"), textDelta("b")], queued),
      isTextShown: () => shown,
      onEvents: (_dir, events) => { received.push(...events.map(describeEvent)) },
      transport: "sse",
    })
    try {
      await ready
      expect(received).toEqual([])
      expect(paints.size).toBe(shown ? 1 : 0)
      paints.get(1)?.(16)
      expect(received).toEqual(shown ? ["delta:ab"] : [])
    } finally {
      pipeline.cleanup()
      if (original) Object.defineProperty(globalThis, "window", original)
      else Reflect.deleteProperty(globalThis, "window")
    }
  })
  for (const [surface, show, hide] of SURFACES) test(`text already waiting is published by the first frame after its session opens: ${surface}`, async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "window")
    const paints: FrameRequestCallback[] = []
    Object.defineProperty(globalThis, "window", { configurable: true, value: Object.assign(new EventTarget(), {
      location: new URL("http://runtime.test"),
      requestAnimationFrame: (run: FrameRequestCallback) => paints.push(run),
      cancelAnimationFrame: (id: number) => { paints[id - 1] = () => undefined },
    }) })
    const received: string[] = []
    let queued!: () => void
    const ready = new Promise<void>(resolve => { queued = resolve })
    const pipeline = createEventPipeline({
      sdk: createSdk([textDelta("a"), textDelta("b"), statusEvent("busy")], queued),
      isTextShown: (directory, sessionID) => isSessionTextShown(messageStore, directory, sessionID),
      onEvents: (_dir, events) => { received.push(...events.map(describeEvent)) },
      transport: "sse",
    })
    try {
      await ready
      expect(paints).toHaveLength(0)
      show()
      for (const paint of paints.splice(0)) paint(16)
      expect(received).toEqual(["delta:ab", "session.status"])
    } finally {
      hide()
      pipeline.cleanup()
      if (original) Object.defineProperty(globalThis, "window", original)
      else Reflect.deleteProperty(globalThis, "window")
    }
  })

  test("the next piece of a waiting part brings it to the frame once its session is shown", async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "window")
    const paints: FrameRequestCallback[] = []
    Object.defineProperty(globalThis, "window", { configurable: true, value: Object.assign(new EventTarget(), {
      location: new URL("http://runtime.test"),
      requestAnimationFrame: (run: FrameRequestCallback) => paints.push(run),
      cancelAnimationFrame: () => undefined,
    }) })
    const received: string[] = []
    let asked = 0
    let queued!: () => void
    const ready = new Promise<void>(resolve => { queued = resolve })
    const pipeline = createEventPipeline({
      sdk: createSdk([textDelta("a"), textDelta("b")], queued),
      isTextShown: () => (asked += 1) > 1,
      onEvents: (_dir, events) => { received.push(...events.map(describeEvent)) },
      transport: "sse",
    })
    try {
      await ready
      expect(paints).toHaveLength(1)
      paints[0](16)
      expect(received).toEqual(["delta:ab"])
    } finally {
      pipeline.cleanup()
      if (original) Object.defineProperty(globalThis, "window", original)
      else Reflect.deleteProperty(globalThis, "window")
    }
  })

  test("translates wire events, routes them by location, and delivers one ordered batch", async () => {
    const { directory, events } = await collect([textEnded("a"), textDelta("b"), textEnded("ab")], 3)
    expect(directory).toBe("/repo")
    expect(events.map(describeEvent)).toEqual(["updated:a", "delta:b", "updated:ab"])
  })

  test("merges consecutive deltas for one part", async () => {
    const { events } = await collect([textEnded(""), textDelta("b"), textDelta("c")], 2)
    expect(events.map(describeEvent)).toEqual(["updated:", "delta:bc"])
  })

  test("does not merge deltas across an intervening part snapshot", async () => {
    // The "ab" snapshot is a coalescing barrier: the trailing "c" delta must
    // stay a separate event after it, not merge into the "b" delta queued
    // before the snapshot (which the snapshot would then overwrite).
    const { events } = await collect([textEnded("a"), textDelta("b"), textEnded("ab"), textDelta("c")], 4)
    expect(events.map(describeEvent)).toEqual(["updated:a", "delta:b", "updated:ab", "delta:c"])
  })

  test("does not coalesce session status across an idle barrier", async () => {
    const { events } = await collect(
      [statusEvent("busy"), { ...base, type: "session.idle", data: { sessionID: "ses_1" } }, statusEvent("retry")],
      3,
    )
    expect(events.map((event) => event.type)).toEqual(["session.status", "session.idle", "session.status"])
    const last = events[2]
    expect(last.type === "session.status" && last.properties.status.type).toBe("retry")
  })

  test("keeps a staged revert's marker ahead of a commit delivered in the same flush", async () => {
    const { events } = await collect(
      [
        { ...base, type: "session.revert.staged", durable, data: { sessionID: "ses_1", revert: { messageID: "msg_u2" } } },
        { ...base, type: "session.revert.committed", durable, data: { sessionID: "ses_1", to: "msg_u2" } },
      ],
      3,
    )
    expect(events).toEqual([
      { type: "session.patched", properties: { sessionID: "ses_1", patch: { revert: { messageID: "msg_u2" } } } },
      { type: "session.revert.committed", properties: { sessionID: "ses_1", to: "msg_u2" } },
      { type: "session.patched", properties: { sessionID: "ses_1", patch: { revert: null } } },
    ])
  })

  test("folds successive session patches into one", async () => {
    const { events } = await collect(
      [
        { ...base, type: "session.renamed", durable, data: { sessionID: "ses_1", title: "New" } },
        { ...base, type: "session.usage.updated", data: { sessionID: "ses_1", cost: 1, tokens: { input: 1, output: 1, reasoning: 0, cache: { read: 0, write: 0 } } } },
      ],
      1,
    )
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: "session.patched", properties: { patch: { title: "New", cost: 1, time: { updated: 1000 } } } })
  })

  test("bridges openchamber session status events into session.status", async () => {
    const { directory, events } = await collect(
      [{ type: "openchamber:session-status", properties: { sessionID: "ses_1", status: "idle" } }],
      1,
    )
    expect(directory).toBe("global")
    expect(events[0]).toEqual({ type: "session.status", properties: { sessionID: "ses_1", status: { type: "idle" } } })
  })

  // Regression (#5259): the host's start reaches a client whose clock is off.
  test("bridges the host's turn start onto this device's clock", async () => {
    const hostNow = Date.now() + 3_600_000
    const before = Date.now()
    const { events } = await collect(
      [{ type: "openchamber:session-status", properties: { sessionID: "ses_1", status: "busy", timestamp: hostNow, turnStartedAt: hostNow - 1_200_000 } as never }],
      1,
    )
    const event = events[0]
    if (event.type !== "session.status") throw new Error("expected a status event")
    expect(event.properties.turnStart?.source).toBe("host")
    expect(event.properties.turnStart?.at).toBeGreaterThanOrEqual(before - 1_200_000)
    expect(event.properties.turnStart?.at).toBeLessThanOrEqual(Date.now() - 1_200_000)
  })

  test("keeps the start of a turn that began in the same flush as its next step", async () => {
    const { events } = await collect(
      [
        { ...base, type: "session.execution.started", data: { sessionID: "ses_1" } } as OpenCodeEvent,
        statusEvent("busy"),
      ],
      1,
    )
    expect(events).toHaveLength(1)
    const event = events[0]
    expect(event.type === "session.status" && event.properties.turnStart?.source).toBe("live")
  })

  test("bridges openchamber archive announcements into session patches", async () => {
    const { events } = await collect(
      [{ type: "openchamber:session-archived", properties: { sessionID: "ses_1", archivedAt: 42 } as never }],
      1,
    )
    expect(events[0]).toEqual({ type: "session.patched", properties: { sessionID: "ses_1", patch: { time: { archived: 42 } } } })
  })

  test("bridges openchamber metadata announcements into session patches", async () => {
    const { events } = await collect(
      [{ type: "openchamber:session-metadata", properties: { sessionID: "ses_1", metadata: { pinned: true } } as never }],
      1,
    )
    expect(events[0]).toEqual({ type: "session.patched", properties: { sessionID: "ses_1", patch: { metadata: { pinned: true } } } })
  })

  test("passes OpenChamber notification frames through typed", async () => {
    const { events } = await collect(
      [
        { type: "openchamber:notification", properties: { kind: "agent-complete", sessionId: "ses_1", title: "Done" } },
        { type: "openchamber:notification", properties: { kind: "pull-request", title: "Merged", itemUrl: "https://github.com/acme/app/pull/7", directory: "/work/app" } },
      ],
      2,
    )
    expect(events[0]).toEqual({ type: "openchamber.notification", properties: { kind: "agent-complete", sessionId: "ses_1", title: "Done" } })
    expect(events[1]).toEqual({ type: "openchamber.notification", properties: { kind: "pull-request", title: "Merged", itemUrl: "https://github.com/acme/app/pull/7", directory: "/work/app" } })
  })

  test("passes the server's waiting-page announcements through typed", async () => {
    const { events } = await collect(
      [
        { type: "openchamber:page-waiting", properties: { sessionID: "ses_1", directory: "/repo", page: { id: "call_1", title: "Pick a layout" } } as never },
        { type: "openchamber:page-settled", properties: { sessionID: "ses_1", pageID: "call_1" } },
      ],
      2,
    )
    expect(events[0]).toEqual({ type: "openchamber.page-waiting", properties: { sessionID: "ses_1", directory: "/repo", page: { id: "call_1", title: "Pick a layout" } } })
    expect(events[1]).toEqual({ type: "openchamber.page-settled", properties: { sessionID: "ses_1", pageID: "call_1" } })
  })

  test("passes the server's recap wait announcements through typed", async () => {
    const { events } = await collect(
      [
        { type: "openchamber:session-assist", properties: { sessionID: "ses_1", directory: "/chat", pending: true } },
        { type: "openchamber:session-assist", properties: { sessionID: "ses_1", directory: null, pending: false } },
      ],
      2,
    )
    expect(events[0]).toEqual({ type: "openchamber.session-assist", properties: { sessionID: "ses_1", directory: "/chat", pending: true } })
    expect(events[1]).toEqual({ type: "openchamber.session-assist", properties: { sessionID: "ses_1", directory: null, pending: false } })
  })

  test("passes the server's workflow run changes through typed, and drops a malformed one", async () => {
    const run = {
      id: "wf_one", parentSessionId: "ses_1", directory: "/repo", name: "audit-routes", description: "Audit every route",
      state: "running", attempt: 1, createdAt: 1, currentPhase: "Audit", phases: ["Audit"],
      agents: [{ key: "k-1", label: "audit a", phase: "Audit", state: "running", sessionId: "ses_agent" }], logs: [],
    }
    const { events } = await collect(
      [
        { type: "openchamber:workflow-run", properties: { run: { ...run, state: "exploded" } } },
        { type: "openchamber:workflow-run", properties: { run } },
        { type: "openchamber:workflow-run-removed", properties: { runId: "wf_one", parentSessionId: "ses_1" } },
      ],
      2,
    )
    // A summary from an older server reads with no steps or questions.
    expect(events[0]).toEqual({ type: "openchamber.workflow-run", properties: { run: { ...run, steps: [], questions: [] } } })
    expect(events[1]).toEqual({ type: "openchamber.workflow-run-removed", properties: { runId: "wf_one", parentSessionId: "ses_1" } })
  })

  test("ignores payloads that are neither wire events nor bridge events", async () => {
    const { events } = await collect([{ type: "something.else", properties: {} }, textEnded("x")], 1)
    expect(events.map(describeEvent)).toEqual(["updated:x"])
  })

  test("hands a space-stream announcement to its owner and delivers no event for it", async () => {
    let resolveStreamFinished!: () => void
    const streamFinished = new Promise<void>((resolve) => { resolveStreamFinished = resolve })
    const delivered: SyncEvent[] = []
    const announced: UpstreamStream[] = []
    const pipeline = createEventPipeline({
      sdk: createSdk([
        { type: "openchamber:space-stream", properties: { spaceId: "a1b2c3d4e5f6", status: "connected", wasReady: false, timestamp: 1 } as never },
        { type: "openchamber:space-stream", properties: { spaceId: "not-an-id", status: "connected", wasReady: false } as never },
        textEnded("a"),
      ], resolveStreamFinished),
      onEvents: (_directory, batch) => { delivered.push(...batch) },
      onUpstreamStream: (stream) => { announced.push(stream) },
      transport: "sse",
      heartbeatTimeoutMs: 1_000,
    })
    try {
      await streamFinished
      await new Promise((resolve) => setTimeout(resolve, 50))
    } finally {
      pipeline.cleanup()
    }
    expect(announced).toEqual([{ kind: "space", spaceId: "a1b2c3d4e5f6", status: "connected", wasReady: false }])
    expect(delivered.map(describeEvent)).toEqual(["updated:a"])
  })

  test("hands a creation step of a space to its owner, folder and failure included, and delivers no event for it", async () => {
    let resolveStreamFinished!: () => void
    const streamFinished = new Promise<void>((resolve) => { resolveStreamFinished = resolve })
    const delivered: SyncEvent[] = []
    const steps: Array<{ spaceId: string; step: string; directory?: string; failure: { code: string; message: string } | null }> = []
    const pipeline = createEventPipeline({
      sdk: createSdk([
        { type: "openchamber:space-progress", properties: { spaceId: "a1b2c3d4e5f6", step: "creating", directory: "/spaces/a1b2c3d4e5f6/mono/packages/app", failure: null, timestamp: 1 } as never },
        { type: "openchamber:space-progress", properties: { spaceId: "a1b2c3d4e5f6", step: "failed", failure: { code: "docker_daemon_unreachable", message: "down", details: null }, timestamp: 2 } as never },
        { type: "openchamber:space-progress", properties: { spaceId: "a1b2c3d4e5f6", step: "dancing", failure: null } as never },
        textEnded("a"),
      ], resolveStreamFinished),
      onEvents: (_directory, batch) => { delivered.push(...batch) },
      onSpaceProgress: (progress) => { steps.push(progress) },
      transport: "sse",
      heartbeatTimeoutMs: 1_000,
    })
    try {
      await streamFinished
      await new Promise((resolve) => setTimeout(resolve, 50))
    } finally {
      pipeline.cleanup()
    }
    expect(steps).toEqual([
      { spaceId: "a1b2c3d4e5f6", step: "creating", directory: "/spaces/a1b2c3d4e5f6/mono/packages/app", failure: null },
      { spaceId: "a1b2c3d4e5f6", step: "failed", failure: { code: "docker_daemon_unreachable", message: "down" } },
    ])
    expect(delivered.map(describeEvent)).toEqual(["updated:a"])
  })

  test("hands a move of a space's setup commands to its owner and delivers no event for it", async () => {
    let resolveStreamFinished!: () => void
    const streamFinished = new Promise<void>((resolve) => { resolveStreamFinished = resolve })
    const delivered: SyncEvent[] = []
    const moved: string[] = []
    const pipeline = createEventPipeline({
      sdk: createSdk([
        { type: "openchamber:space-setup", properties: { spaceId: "a1b2c3d4e5f6", timestamp: 1 } as never },
        { type: "openchamber:space-setup", properties: { spaceId: "../etc" } as never },
        textEnded("a"),
      ], resolveStreamFinished),
      onEvents: (_directory, batch) => { delivered.push(...batch) },
      onSpaceSetup: (spaceId) => { moved.push(spaceId) },
      transport: "sse",
      heartbeatTimeoutMs: 1_000,
    })
    try {
      await streamFinished
      await new Promise((resolve) => setTimeout(resolve, 50))
    } finally {
      pipeline.cleanup()
    }
    expect(moved).toEqual(["a1b2c3d4e5f6"])
    expect(delivered.map(describeEvent)).toEqual(["updated:a"])
  })

  test("reports keepalives that carry no event as stream activity", async () => {
    let resolveStreamFinished!: () => void
    const streamFinished = new Promise<void>((resolve) => { resolveStreamFinished = resolve })
    const delivered: SyncEvent[] = []
    let activity = 0
    const pipeline = createEventPipeline({
      sdk: createSdk([textEnded("a")], resolveStreamFinished, 2),
      onEvents: (_directory, batch) => { delivered.push(...batch) },
      onStreamActivity: () => { activity += 1 },
      transport: "sse",
      heartbeatTimeoutMs: 1_000,
    })
    try {
      await streamFinished
      await new Promise((resolve) => setTimeout(resolve, 50))
    } finally {
      pipeline.cleanup()
    }
    // Two keepalives and one event; only the event is delivered.
    expect(activity).toBe(3)
    expect(delivered.map(describeEvent)).toEqual(["updated:a"])
  })

  test("reports no stream activity for an attempt that has received nothing", async () => {
    let resolveStreamFinished!: () => void
    const streamFinished = new Promise<void>((resolve) => { resolveStreamFinished = resolve })
    let activity = 0
    const pipeline = createEventPipeline({
      sdk: createSdk([], resolveStreamFinished),
      onEvents: () => undefined,
      onStreamActivity: () => { activity += 1 },
      transport: "sse",
      heartbeatTimeoutMs: 1_000,
    })
    try {
      await streamFinished
      await new Promise((resolve) => setTimeout(resolve, 50))
    } finally {
      pipeline.cleanup()
    }
    expect(activity).toBe(0)
  })

  describe("while the OpenChamber session is expired", () => {
    afterEach(() => {
      useAuthSessionStore.getState().markAuthenticated()
    })

    /**
     * Every attempt is refused, and the first refusal confirms the expiry. The failure carries no
     * HTTP status, as a refused SSE request or WebSocket upgrade does in a browser, so the
     * pipeline's normal retry backoff applies.
     */
    const createUnauthorizedSdk = (onAttempt: () => void): OpenCodeClient => {
      const client: Pick<OpenCodeClient, "event"> = {
        event: {
          subscribe: () => ({
            [Symbol.asyncIterator]: () => ({
              next: async () => {
                onAttempt()
                useAuthSessionStore.getState().markExpired()
                throw new Error("UI authentication required")
              },
            }),
          }),
        },
      }
      // SAFETY: the pipeline only touches `event.subscribe` on the client.
      return client as OpenCodeClient
    }

    test("stops reconnecting until the user logs in, then reconnects at once", async () => {
      let attempts = 0
      const pipeline = createEventPipeline({
        sdk: createUnauthorizedSdk(() => { attempts += 1 }),
        onEvents: () => undefined,
        transport: "sse",
        heartbeatTimeoutMs: 60_000,
      })
      try {
        // The retry backoff starts at 250 ms and doubles; three more attempts would fit here.
        await new Promise((resolve) => setTimeout(resolve, 2_000))
        expect(attempts).toBe(1)

        useAuthSessionStore.getState().markAuthenticated()
        for (let i = 0; i < 20 && attempts < 2; i += 1) await new Promise((resolve) => setTimeout(resolve, 5))
        expect(attempts).toBe(2)
      } finally {
        pipeline.cleanup()
      }
    })

    test("a pipeline cleaned up while waiting for the login never reconnects", async () => {
      let attempts = 0
      const pipeline = createEventPipeline({
        sdk: createUnauthorizedSdk(() => { attempts += 1 }),
        onEvents: () => undefined,
        transport: "sse",
        heartbeatTimeoutMs: 60_000,
      })
      await new Promise((resolve) => setTimeout(resolve, 400))
      pipeline.cleanup()
      useAuthSessionStore.getState().markAuthenticated()
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(attempts).toBe(1)
    })
  })
})

type ExecutionType = "session.execution.started" | "session.execution.succeeded" | "session.execution.failed" | "session.deleted"

/** A turn start or end as OpenCode numbers it: `seq` counts every durable event of the session. */
function execution(type: ExecutionType, seq: number, sessionID = "ses_1"): OpenCodeEvent {
  const data = type === "session.execution.failed"
    ? { sessionID, error: { type: "provider.no-route", message: `failed at ${seq}` } }
    : { sessionID }
  // SAFETY: `data` matches the shape OpenCode publishes for each of these types.
  return { id: `evt_${sessionID}_${seq}`, created: 1000 + seq, location: { directory: "/repo" }, type, durable: { aggregateID: sessionID, seq, version: 1 }, data } as OpenCodeEvent
}

/** `sessionID` other than `ses_1` gives a step numbered in `ses_1`'s sequence but naming another session. */
function stepStarted(seq: number, sessionID = "ses_1"): OpenCodeEvent {
  return {
    ...base,
    id: `evt_step_${seq}`,
    type: "session.step.started",
    durable: { aggregateID: "ses_1", seq, version: 1 },
    data: { sessionID, assistantMessageID: `msg_${seq}`, agent: "build", model: { providerID: "p", id: "m" }, started: 1000 + seq },
  }
}

/** What the session's turns look like downstream: a start, a failure with its text, or an end. */
const describeTurns = (events: SyncEvent[]): string[] => events.flatMap((event) => {
  if (event.type === "session.status") return [`${event.properties.sessionID} busy`]
  if (event.type === "session.error") return [`${event.properties.sessionID} ${event.properties.error.message}`]
  if (event.type === "session.idle") return [`${event.properties.sessionID} idle`]
  return []
})

describe("createEventPipeline turn boundaries", () => {
  test("a duplicated failure and a repeated start reach the store once", async () => {
    const { events } = await collect([
      execution("session.execution.started", 1),
      execution("session.execution.failed", 2),
      execution("session.execution.failed", 2),
      execution("session.execution.started", 1),
    ], 3)
    expect(describeTurns(events)).toEqual(["ses_1 busy", "ses_1 failed at 2"])
  })

  test("a failure that arrives after the next turn started leaves that turn running", async () => {
    const { events } = await collect([
      execution("session.execution.started", 1),
      stepStarted(2),
      execution("session.execution.started", 5),
      stepStarted(6),
      execution("session.execution.failed", 4),
    ], 3)
    expect(describeTurns(events)).toEqual(["ses_1 busy"])
    expect(events.some((event) => event.type === "session.patched" && event.properties.patch.outcome === "failed")).toBe(false)
  })

  test("a newer step protects a turn whose start this client never saw", async () => {
    const { events } = await collect([stepStarted(6), execution("session.execution.failed", 4), stepStarted(7)], 2)
    expect(events.map((event) => event.type)).toEqual(["message.updated", "message.updated"])
  })

  test("a session deleted and imported again under its id counts its turns anew", async () => {
    const { events } = await collect([
      execution("session.execution.started", 5),
      execution("session.deleted", 6),
      execution("session.execution.started", 1),
      execution("session.execution.failed", 2),
    ], 5)
    expect(describeTurns(events)).toEqual(["ses_1 busy", "ses_1 busy", "ses_1 failed at 2"])
  })

  test("an event numbered for another session does not move that session's count", async () => {
    const { events } = await collect([stepStarted(99, "ses_2"), execution("session.execution.started", 1), execution("session.execution.failed", 2)], 4)
    expect(describeTurns(events)).toEqual(["ses_1 busy", "ses_1 failed at 2"])
  })

  test("the current turn's failure still ends it, in every session on its own", async () => {
    const { events } = await collect([
      execution("session.execution.started", 1),
      execution("session.execution.failed", 2),
      execution("session.execution.started", 3),
      execution("session.execution.failed", 4),
      execution("session.execution.failed", 1, "ses_2"),
    ], 7)
    expect(describeTurns(events)).toEqual(["ses_1 busy", "ses_1 failed at 2", "ses_1 busy", "ses_1 failed at 4", "ses_2 failed at 1"])
  })
})

/** A relay tunnel socket the test drives by hand. */
function createFakeSocket(): RelayTunnelWebSocket {
  let readyState = 1
  return {
    get readyState() { return readyState },
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    send: () => undefined,
    close: () => { readyState = 3 },
  }
}

describe("createEventPipeline over the WebSocket transport", () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, "window", {
      value: Object.assign(new EventTarget(), { location: new URL("http://runtime.test") }),
      configurable: true,
      writable: true,
    })
    // A valid URL token lets the attempt open the socket without minting one.
    setRuntimeUrlAuthToken("fixture-url-token", Date.now() + 10 * 60_000)
  })

  afterEach(() => {
    deactivateRelayTunnel()
    clearRuntimeUrlAuthToken()
    Reflect.deleteProperty(globalThis, "window")
  })

  test("counts a heartbeat frame as stream activity without delivering an event", async () => {
    const paths: string[] = []
    const sockets: RelayTunnelWebSocket[] = []
    const tunnel: RelayTunnelClient = {
      async fetch() { throw new Error("the WebSocket transport must not fetch") },
      openWebSocket(pathWithQuery) {
        paths.push(pathWithQuery)
        const socket = createFakeSocket()
        sockets.push(socket)
        return socket
      },
      getStatus: () => ({ state: "connected" }),
      subscribeStatus: () => () => undefined,
      retry: () => undefined,
      close: () => undefined,
    }
    adoptRelayTunnel({ relayUrl: "wss://relay.test", serverId: "fixture", hostEncPubJwk: {} }, tunnel)
    const delivered: SyncEvent[] = []
    let activity = 0
    const pipeline = createEventPipeline({
      sdk: createSdk([], () => undefined),
      onEvents: (_directory, batch) => { delivered.push(...batch) },
      onStreamActivity: () => { activity += 1 },
      transport: "ws",
      heartbeatTimeoutMs: 1_000,
    })
    try {
      for (let i = 0; i < 20 && sockets.length === 0; i += 1) await new Promise((resolve) => setTimeout(resolve, 0))
      expect(sockets).toHaveLength(1)
      expect(paths[0]).toContain("/api/global/event/ws")
      const socket = sockets[0]
      socket.onmessage?.({ data: JSON.stringify({ type: "ready" }) })
      socket.onmessage?.({
        data: JSON.stringify({ type: "event", payload: { type: "openchamber:heartbeat", timestamp: 1 }, directory: "global" }),
      })
      await new Promise((resolve) => setTimeout(resolve, 50))
    } finally {
      pipeline.cleanup()
    }
    // The ready frame and the heartbeat frame both prove the socket is alive. Neither is an event.
    expect(activity).toBe(2)
    expect(delivered).toEqual([])
  })

  test("keeps a socket the server parked while OpenCode is away, and connects on its ready", async () => {
    const paths: string[] = []
    const sockets: RelayTunnelWebSocket[] = []
    let socketOpened!: () => void
    const firstSocket = new Promise<void>((resolve) => { socketOpened = resolve })
    const tunnel: RelayTunnelClient = {
      async fetch() { throw new Error("the WebSocket transport must not fetch") },
      openWebSocket(pathWithQuery) {
        paths.push(pathWithQuery)
        const socket = createFakeSocket()
        sockets.push(socket)
        socketOpened()
        return socket
      },
      getStatus: () => ({ state: "connected" }),
      subscribeStatus: () => () => undefined,
      retry: () => undefined,
      close: () => undefined,
    }
    adoptRelayTunnel({ relayUrl: "wss://relay.test", serverId: "fixture", hostEncPubJwk: {} }, tunnel)
    Object.assign(window, { __OPENCHAMBER_SURFACE__: "mobile" })
    jest.useFakeTimers()
    const states: string[] = []
    const pipeline = createEventPipeline({
      sdk: createSdk([], () => undefined),
      onEvents: () => undefined,
      onDisconnect: (reason) => { states.push(`down:${reason}`) },
      onReconnect: () => { states.push("up") },
      transport: "ws",
      wsReadyTimeoutMs: 20,
      reconnectDelayMs: 1,
    })
    try {
      await firstSocket
      // A phone asks for its interval, which also tells the server it understands the parked state.
      expect(paths[0]).toContain("heartbeat=30000")
      sockets[0].onmessage?.({ data: JSON.stringify({ type: "upstream-unavailable" }) })
      // Well past the ready timeout: the parked socket stays open and nothing reconnects.
      jest.advanceTimersByTime(1_000)
      await Promise.resolve()
      expect(sockets).toHaveLength(1)
      expect(sockets[0].readyState).toBe(1)
      expect(states).toEqual(["down:ws_upstream_unavailable"])
      sockets[0].onmessage?.({ data: JSON.stringify({ type: "ready" }) })
      expect(states).toEqual(["down:ws_upstream_unavailable", "up"])
    } finally {
      pipeline.cleanup()
      jest.useRealTimers()
    }
  })

  test("retries a WebSocket route that worked before, and falls back to SSE on one that never did", async () => {
    const run = async (readyFirst: boolean) => {
      // A socket closed before ready drops the token, so each run starts with one.
      setRuntimeUrlAuthToken("fixture-url-token", Date.now() + 10 * 60_000)
      const paths: string[] = []
      const sockets: RelayTunnelWebSocket[] = []
      const tunnel: RelayTunnelClient = {
        async fetch() { throw new Error("the WebSocket transport must not fetch") },
        openWebSocket(pathWithQuery) {
          paths.push(pathWithQuery)
          const socket = createFakeSocket()
          sockets.push(socket)
          return socket
        },
        getStatus: () => ({ state: "connected" }),
        subscribeStatus: () => () => undefined,
        retry: () => undefined,
        close: () => undefined,
      }
      adoptRelayTunnel({ relayUrl: "wss://relay.test", serverId: "fixture", hostEncPubJwk: {} }, tunnel)
      let sseStreams = 0
      const pipeline = createEventPipeline({
        sdk: createSdk([], () => { sseStreams += 1 }),
        onEvents: () => undefined,
        transport: "auto",
        reconnectDelayMs: 1,
        heartbeatTimeoutMs: 60_000,
      })
      const nextSocket = async (count: number) => {
        for (let i = 0; i < 400 && sockets.length < count && sseStreams === 0; i += 1) await new Promise((resolve) => setTimeout(resolve, 5))
        return sockets[count - 1]
      }
      try {
        const first = await nextSocket(1)
        if (readyFirst) {
          first.onmessage?.({ data: JSON.stringify({ type: "ready", cursor: "c1" }) })
          // A socket that drops within two seconds of ready counts as unstable.
          await new Promise((resolve) => setTimeout(resolve, 2_100))
        }
        first.onclose?.({ code: 1006, reason: "" })
        const second = await nextSocket(2)
        second?.onclose?.({ code: 1006, reason: "" })
        // The SSE fallback starts at once; a WebSocket retry waits out its backoff.
        await new Promise((resolve) => setTimeout(resolve, 300))
      } finally {
        pipeline.cleanup()
      }
      return { paths, sseStreams }
    }

    const proven = await run(true)
    expect(proven.sseStreams).toBe(0)
    expect(proven.paths).toHaveLength(2)
    expect(proven.paths[1]).toContain("lastEventId=c1")

    const unproven = await run(false)
    expect(unproven.paths).toHaveLength(1)
    expect(unproven.sseStreams).toBe(1)
  })

  test("times out a stalled URL auth mint, recovers without mutating shared errors, and falls back only per WS rules", async () => {
    jest.useFakeTimers()
    try {
      clearRuntimeUrlAuthToken()
      let mintCalls = 0
      let abortedCalls = 0
      const sockets: RelayTunnelWebSocket[] = []
      let resolveFirstSocket!: () => void
      const firstSocketOpened = new Promise<void>((resolve) => { resolveFirstSocket = resolve })
      let resolveSecondSocket!: () => void
      const secondSocketOpened = new Promise<void>((resolve) => { resolveSecondSocket = resolve })
      let resolveSecondMint!: () => void
      const secondMintStarted = new Promise<void>((resolve) => { resolveSecondMint = resolve })
      let sseStreams = 0
      const tunnel: RelayTunnelClient = {
        fetch: (_input, init) => {
          mintCalls += 1
          if (mintCalls === 1) {
            return Promise.resolve(Response.json({ token: "initial-tok", expiresAt: Date.now() + 60_000, expiresIn: 60_000 }))
          }
          if (mintCalls === 2) {
            resolveSecondMint()
            return new Promise<Response>((_resolve, reject) => {
              init?.signal?.addEventListener("abort", () => {
                abortedCalls += 1
                reject(init.signal?.reason)
              }, { once: true })
            })
          }
          return Promise.resolve(Response.json({ token: "recovered-tok", expiresAt: Date.now() + 60_000, expiresIn: 60_000 }))
        },
        openWebSocket: () => {
          const socket = createFakeSocket()
          sockets.push(socket)
          if (sockets.length === 1) resolveFirstSocket()
          if (sockets.length === 2) resolveSecondSocket()
          return socket
        },
        getStatus: () => ({ state: "connected" }),
        subscribeStatus: () => () => undefined,
        retry: () => undefined,
        close: () => undefined,
      }
      adoptRelayTunnel({ relayUrl: "wss://relay.test", serverId: "fixture", hostEncPubJwk: {} }, tunnel)

      const disconnects: string[] = []
      let reconnects = 0
      const pipeline = createEventPipeline({
        sdk: createSdk([], () => { sseStreams += 1 }),
        onEvents: () => undefined,
        onReconnect: () => { reconnects += 1 },
        onDisconnect: (reason) => { disconnects.push(reason) },
        transport: "auto",
        reconnectDelayMs: 50,
        heartbeatTimeoutMs: 60_000,
      })

      try {
        // Initial WS connects and stays open >2s so WS is proven.
        await firstSocketOpened
        expect(sockets).toHaveLength(1)
        sockets[0].onmessage?.({ data: JSON.stringify({ type: "ready", cursor: "c1" }) })
        expect(reconnects).toBe(1)

        jest.advanceTimersByTime(55_000)
        // Drop established WS; token is now expired, so mint #2 starts after waitForRetry and stalls.
        sockets[0].onclose?.({ code: 1006, reason: "" })
        for (let i = 0; i < 10; i += 1) await Promise.resolve()
        jest.advanceTimersByTime(500)
        await secondMintStarted
        expect(mintCalls).toBe(2)

        // Concurrent caller shares the same mint #2 flight and must NOT see mutated WS_FALLBACK tags.
        const bystanderErrorPromise = refreshRuntimeUrlAuthToken().then(() => null, (error) => error)

        // Advance past the 8s mint deadline.
        jest.advanceTimersByTime(8_000)
        const bystanderError = await bystanderErrorPromise
        expect(bystanderError).toBeInstanceOf(Error)
        expect(bystanderError && "code" in bystanderError ? bystanderError.code : undefined).toBeUndefined()
        expect(bystanderError && "reason" in bystanderError ? bystanderError.reason : undefined).toBeUndefined()
        expect(abortedCalls).toBe(1)

        // Let the pipeline catch block register waitForRetry(backoff), then advance timers -> mint #3 -> WS #2.
        for (let i = 0; i < 20; i += 1) await Promise.resolve()
        jest.advanceTimersByTime(1_000)
        await secondSocketOpened

        expect(mintCalls).toBe(3)
        expect(sseStreams).toBe(0)
        expect(sockets).toHaveLength(2)
        sockets[1].onmessage?.({ data: JSON.stringify({ type: "ready", cursor: "c2" }) })
        expect(reconnects).toBe(2)
        expect(disconnects).toContain("ws_closed:code=1006")
      } finally {
        pipeline.cleanup()
      }
    } finally {
      jest.useRealTimers()
      deactivateRelayTunnel()
      clearRuntimeUrlAuthToken()
    }
  })

  test("canceling an unproven WS attempt while URL auth mint is stalled dispatches a fresh mint on reconnect and aborts on cleanup", async () => {
    jest.useFakeTimers()
    try {
      clearRuntimeUrlAuthToken()
      let mintCalls = 0
      let firstAborted = false
      let thirdAborted = false
      let sseStreams = 0
      let reconnects = 0
      const sockets: RelayTunnelWebSocket[] = []
      let resolveFirstMint!: () => void
      const firstMintStarted = new Promise<void>((resolve) => { resolveFirstMint = resolve })
      let resolveFirstSocket!: () => void
      const firstSocketOpened = new Promise<void>((resolve) => { resolveFirstSocket = resolve })
      let resolveThirdMint!: () => void
      const thirdMintStarted = new Promise<void>((resolve) => { resolveThirdMint = resolve })
      const tunnel: RelayTunnelClient = {
        fetch: (_input, init) => {
          mintCalls += 1
          if (mintCalls === 1) {
            resolveFirstMint()
            return new Promise<Response>((_resolve, reject) => {
              init?.signal?.addEventListener("abort", () => {
                firstAborted = true
                reject(init.signal?.reason)
              }, { once: true })
            })
          }
          if (mintCalls === 2) {
            return Promise.resolve(Response.json({ token: "post-resume-tok", expiresAt: Date.now() + 60_000, expiresIn: 60_000 }))
          }
          resolveThirdMint()
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              thirdAborted = true
              reject(init.signal?.reason)
            }, { once: true })
          })
        },
        openWebSocket: () => {
          const socket = createFakeSocket()
          sockets.push(socket)
          if (sockets.length === 1) resolveFirstSocket()
          return socket
        },
        getStatus: () => ({ state: "connected" }),
        subscribeStatus: () => () => undefined,
        retry: () => undefined,
        close: () => undefined,
      }
      adoptRelayTunnel({ relayUrl: "wss://relay.test", serverId: "fixture", hostEncPubJwk: {} }, tunnel)

      const pipeline = createEventPipeline({
        sdk: createSdk([], () => { sseStreams += 1 }),
        onEvents: () => undefined,
        onReconnect: () => { reconnects += 1 },
        transport: "auto",
        reconnectDelayMs: 50,
        heartbeatTimeoutMs: 60_000,
      })

      try {
        await firstMintStarted
        expect(mintCalls).toBe(1)

        // Reconnect while sole-waiter mint #1 is stalled must abort mint #1 immediately,
        // dispatch a fresh mint #2 without waiting 8s, and open WS with zero SSE fallback.
        pipeline.reconnect("manual_cancel")
        await firstSocketOpened
        expect(firstAborted).toBe(true)
        expect(mintCalls).toBe(2)
        expect(sseStreams).toBe(0)
        sockets[0].onmessage?.({ data: JSON.stringify({ type: "ready", cursor: "c1" }) })
        expect(reconnects).toBe(1)

        // Now expire token, trigger a stalled mint #3, and verify cleanup() aborts it immediately.
        jest.advanceTimersByTime(55_000)
        pipeline.reconnect("trigger_third_mint")
        await thirdMintStarted
        expect(mintCalls).toBe(3)
        pipeline.cleanup()
        expect(thirdAborted).toBe(true)
        expect(sseStreams).toBe(0)
      } finally {
        pipeline.cleanup()
      }
    } finally {
      jest.useRealTimers()
      deactivateRelayTunnel()
      clearRuntimeUrlAuthToken()
    }
  })

  test("falls back to SSE when an unproven WS attempt hits the URL auth mint timeout", async () => {
    jest.useFakeTimers()
    try {
      clearRuntimeUrlAuthToken()
      let markMintStarted!: () => void
      const mintStarted = new Promise<void>((resolve) => { markMintStarted = resolve })
      let sseStreams = 0
      const tunnel: RelayTunnelClient = {
        fetch: (_input, init) => {
          markMintStarted()
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true })
          })
        },
        openWebSocket: () => createFakeSocket(),
        getStatus: () => ({ state: "connected" }),
        subscribeStatus: () => () => undefined,
        retry: () => undefined,
        close: () => undefined,
      }
      adoptRelayTunnel({ relayUrl: "wss://relay.test", serverId: "fixture", hostEncPubJwk: {} }, tunnel)

      const pipeline = createEventPipeline({
        sdk: createSdk([], () => { sseStreams += 1 }),
        onEvents: () => undefined,
        transport: "auto",
        reconnectDelayMs: 50,
        heartbeatTimeoutMs: 60_000,
      })

      try {
        await mintStarted
        jest.advanceTimersByTime(8_000)
        for (let i = 0; i < 20 && sseStreams === 0; i += 1) await Promise.resolve()
        expect(sseStreams).toBe(1)
      } finally {
        pipeline.cleanup()
      }
    } finally {
      jest.useRealTimers()
      deactivateRelayTunnel()
      clearRuntimeUrlAuthToken()
    }
  })

  test("a failure replayed after the stream's upstream reconnect does not end the turn that started since", async () => {
    let resolveSocket!: (socket: RelayTunnelWebSocket) => void
    const opened = new Promise<RelayTunnelWebSocket>((resolve) => { resolveSocket = resolve })
    const tunnel: RelayTunnelClient = {
      async fetch() { throw new Error("the WebSocket transport must not fetch") },
      openWebSocket() {
        const socket = createFakeSocket()
        resolveSocket(socket)
        return socket
      },
      getStatus: () => ({ state: "connected" }),
      subscribeStatus: () => () => undefined,
      retry: () => undefined,
      close: () => undefined,
    }
    adoptRelayTunnel({ relayUrl: "wss://relay.test", serverId: "fixture", hostEncPubJwk: {} }, tunnel)
    const delivered: SyncEvent[] = []
    let resolveSentinel!: () => void
    const sentinelDelivered = new Promise<void>((resolve) => { resolveSentinel = resolve })
    const pipeline = createEventPipeline({
      sdk: createSdk([], () => undefined),
      onEvents: (_directory, batch) => {
        delivered.push(...batch)
        if (batch.some((event) => event.type === "message.updated")) resolveSentinel()
      },
      transport: "ws",
      heartbeatTimeoutMs: 60_000,
    })
    const send = (socket: RelayTunnelWebSocket, payload: OpenCodeEvent) => {
      socket.onmessage?.({ data: JSON.stringify({ type: "event", eventId: payload.id, payload }) })
    }
    try {
      const socket = await opened
      socket.onmessage?.({ data: JSON.stringify({ type: "ready", cursor: "c0" }) })
      send(socket, execution("session.execution.started", 1))
      send(socket, execution("session.execution.failed", 2))
      send(socket, execution("session.execution.started", 3))
      socket.onmessage?.({ data: JSON.stringify({ type: "ready", cursor: "c1" }) })
      send(socket, execution("session.execution.failed", 2))
      send(socket, stepStarted(4))
      await sentinelDelivered
    } finally {
      pipeline.cleanup()
    }
    expect(describeTurns(delivered)).toEqual(["ses_1 busy", "ses_1 failed at 2", "ses_1 busy"])
  })

  test("reports which ready frames stand for a complete replay", async () => {
    const sockets: RelayTunnelWebSocket[] = []
    const tunnel: RelayTunnelClient = {
      async fetch() { throw new Error("the WebSocket transport must not fetch") },
      openWebSocket() {
        const socket = createFakeSocket()
        sockets.push(socket)
        return socket
      },
      getStatus: () => ({ state: "connected" }),
      subscribeStatus: () => () => undefined,
      retry: () => undefined,
      close: () => undefined,
    }
    adoptRelayTunnel({ relayUrl: "wss://relay.test", serverId: "fixture", hostEncPubJwk: {} }, tunnel)
    const reconnects: Array<{ replayReset: boolean; replayed: boolean }> = []
    const pipeline = createEventPipeline({
      sdk: createSdk([], () => undefined),
      onEvents: () => undefined,
      onReconnect: (details) => { reconnects.push(details) },
      transport: "ws",
      heartbeatTimeoutMs: 1_000,
    })
    try {
      for (let i = 0; i < 20 && sockets.length === 0; i += 1) await new Promise((resolve) => setTimeout(resolve, 0))
      const socket = sockets[0]
      socket.onmessage?.({ data: JSON.stringify({ type: "ready" }) })
      socket.onmessage?.({ data: JSON.stringify({ type: "ready", replayed: true }) })
      socket.onmessage?.({ data: JSON.stringify({ type: "ready", replayReset: true }) })
    } finally {
      pipeline.cleanup()
    }
    expect(reconnects).toEqual([
      { replayReset: false, replayed: false },
      { replayReset: false, replayed: true },
      { replayReset: true, replayed: false },
    ])
  })
})

describe("classifyStreamPayload", () => {
  test("routes authoritative space task titles and refuses malformed title records", () => {
    const properties = { spaceId: "0123456789ab", taskTitle: { title: "Task", by: "user" } }
    expect(classifyStreamPayload({ type: "openchamber:space-task-title.updated", properties }, undefined))
      .toEqual({ kind: "space-task-title", properties })
    expect(classifyStreamPayload({ type: "openchamber:space-task-title.updated", properties: { ...properties, taskTitle: { title: "Task", by: "other" } } }, undefined))
      .toEqual({ kind: "events", events: [] })
  })
  test("classifies each payload kind by its type", () => {
    expect(classifyStreamPayload(textDelta("a"), undefined)).toMatchObject({ kind: "events", events: [{ directory: "/repo" }] })
    expect(classifyStreamPayload({ type: "openchamber:space-setup", properties: { spaceId: "0123456789ab" } }, undefined))
      .toEqual({ kind: "space-setup", spaceId: "0123456789ab" })
    expect(classifyStreamPayload({ type: "openchamber:space-setup", properties: { spaceId: "bad" } }, undefined))
      .toEqual({ kind: "events", events: [] })
    expect(classifyStreamPayload({ type: "openchamber:session-archived", properties: { sessionID: "ses_1", archivedAt: 5 } }, "/frame"))
      .toMatchObject({ kind: "events", events: [{ directory: "/frame", event: { type: "session.patched" } }] })
    expect(classifyStreamPayload({ nothing: true }, undefined)).toEqual({ kind: "events", events: [] })
    expect(classifyStreamPayload("text", undefined)).toEqual({ kind: "events", events: [] })
  })

  // Each delta used to be tried against nine OpenChamber schemas before the
  // wire schema; failed zod parses build issue objects, so this cost ~37us per
  // delta (750ms for 20k on an M-series laptop). Dispatching on `type` brings
  // it under 1us. The bound is loose enough for slow CI and far below the old cost.
  test("classifies a stream of text deltas without trying unrelated schemas", () => {
    const payloads = Array.from({ length: 20_000 }, (_, index) => textDelta(`chunk ${index}`))
    const started = performance.now()
    let events = 0
    for (const payload of payloads) {
      const classified = classifyStreamPayload(payload, undefined)
      if (classified.kind === "events") events += classified.events.length
    }
    const elapsed = performance.now() - started
    expect(events).toBe(20_000)
    expect(elapsed).toBeLessThan(300)
  })
})
