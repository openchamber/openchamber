import { afterEach, describe, expect, test } from "bun:test"
import { opencodeClient } from "@/lib/opencode/client"
import type { Session } from "@/lib/opencode/model"
import { isDirectoryOffline } from "@/lib/locations/liveness"
import { applyNodeMarks, parseNodeMarks, useNodesStore } from "@/lib/locations/nodes-store"
import { getRuntimeKey } from "@/lib/runtime-switch"
import { useMessageQueueStore } from "@/stores/messageQueueStore"
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import { readUpstreamStream } from "./upstream-stream"
import { followUpstreamStream } from "./upstream-stream-follow"
import { resetGlobalBlockingRequests, useGlobalBlockingRequestsStore } from "./global-blocking-requests"
import { seedGlobalSessionStatusFromHost } from "./host-session-status-seed"

describe("readUpstreamStream", () => {
  test("reads a machine's stream announcement and refuses a malformed one", () => {
    expect(readUpstreamStream({ type: "openchamber:node-stream", properties: { nodeId: "0f0f0f0f0f0f", state: "disconnected" } }))
      .toEqual({ kind: "node", nodeId: "0f0f0f0f0f0f", status: "disconnected" })
    expect(readUpstreamStream({ type: "openchamber:node-stream", properties: { nodeId: "0f0f0f0f0f0f", state: "sleeping" } })).toBeNull()
    expect(readUpstreamStream({ type: "openchamber:node-stream", properties: { nodeId: "not-a-node", state: "connected" } })).toBeNull()
    expect(readUpstreamStream({ type: "openchamber:space-stream", properties: { spaceId: "a1b2c3d4e5f6", status: "connected", wasReady: true } }))
      .toEqual({ kind: "space", spaceId: "a1b2c3d4e5f6", status: "connected", wasReady: true })
  })
})

describe("following a machine's stream", () => {
  const MACHINE = "f0f00f5875a1"
  const machineDirectory = `/nodes/${MACHINE}/home/me/app`
  const globalSessions = useGlobalSessionsStore.getState()
  const queue = useMessageQueueStore.getState()
  const readStatus = opencodeClient.getHostSessionStatusSnapshot

  afterEach(() => {
    useGlobalSessionsStore.setState(globalSessions, true)
    useMessageQueueStore.setState(queue, true)
    useNodesStore.getState().resetForRuntimeSwitch()
    opencodeClient.getHostSessionStatusSnapshot = readStatus
    resetGlobalBlockingRequests()
  })

  test("a dropped stream marks the machine offline, and its return reloads its folders and queue", () => {
    const refreshedDirectories: string[][] = []
    const refreshedQueues: string[] = []
    useGlobalSessionsStore.setState({
      sessionsByDirectory: new Map([[machineDirectory, []], ["/Users/me/app", []]]),
      refreshSessionHead: async () => true,
      refreshSessionsForDirectories: async (directories) => {
        refreshedDirectories.push([...directories])
        return { activeSessions: [], archivedSessions: [] }
      },
    })
    useMessageQueueStore.setState({ refreshUpstreamQueue: async (owner) => { refreshedQueues.push(owner) } })
    opencodeClient.getHostSessionStatusSnapshot = async () => null
    applyNodeMarks(parseNodeMarks([{
      id: MACHINE, name: "island", state: "complete", conflicts: 0, reach: "online", route: "relay", slots: null,
      projects: [{ directory: machineDirectory, path: "/home/me/app", hubProjectDirectory: null }],
    }]))

    followUpstreamStream({ kind: "node", nodeId: MACHINE, status: "disconnected" }, getRuntimeKey())
    expect(isDirectoryOffline(machineDirectory)).toBe(true)
    expect(refreshedDirectories).toEqual([])
    const first = readUpstreamStream({ type: "openchamber:node-stream", properties: { nodeId: MACHINE, state: "connected", wasReady: false } })
    if (!first) throw new Error("Missing first connection")
    followUpstreamStream(first, getRuntimeKey())
    expect(refreshedDirectories).toEqual([])
    expect(refreshedQueues).toEqual([])

    followUpstreamStream({ kind: "node", nodeId: MACHINE, status: "connected" }, getRuntimeKey())
    expect(isDirectoryOffline(machineDirectory)).toBe(false)
    expect(refreshedDirectories).toEqual([[machineDirectory]])
    expect(refreshedQueues).toEqual([`node:${MACHINE}`])
  })

  test("a request from a session created during a drop appears after the machine list commits", async () => {
    const session: Session = {
      id: "new", directory: machineDirectory, projectID: "project", title: "New",
      time: { created: 1, updated: 1 }, cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    }
    let finishRefresh!: (success: boolean) => void
    const refresh = new Promise<boolean>((resolve) => { finishRefresh = resolve })
    const snapshot = {
      sessions: {}, serverTime: 0,
      pending: { new: { permissions: [], forms: [{ id: "q", sessionID: "new", title: "Pick" }], pages: [] } },
    }
    opencodeClient.getHostSessionStatusSnapshot = async () => snapshot
    useGlobalSessionsStore.setState({ sessionsByDirectory: new Map(), refreshSessionHead: () => refresh })
    useMessageQueueStore.setState({ refreshUpstreamQueue: async () => undefined })

    followUpstreamStream({ kind: "node", nodeId: MACHINE, status: "connected" }, getRuntimeKey())
    await seedGlobalSessionStatusFromHost()
    expect(useGlobalBlockingRequestsStore.getState().bySession.has("new")).toBe(false)

    useGlobalSessionsStore.setState({ entityById: new Map([[session.id, session]]) })
    finishRefresh(true)
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(useGlobalBlockingRequestsStore.getState().bySession.get("new")?.forms.map(({ id }) => id)).toEqual(["q"])
  })
})
