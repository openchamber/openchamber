import { afterEach, describe, expect, test } from "bun:test"
import { isDirectoryOffline } from "@/lib/locations/liveness"
import { applyNodeMarks, parseNodeMarks, useNodesStore } from "@/lib/locations/nodes-store"
import { getRuntimeKey } from "@/lib/runtime-switch"
import { useMessageQueueStore } from "@/stores/messageQueueStore"
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import { readUpstreamStream } from "./upstream-stream"
import { followUpstreamStream } from "./upstream-stream-follow"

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

  afterEach(() => {
    useGlobalSessionsStore.setState(globalSessions, true)
    useMessageQueueStore.setState(queue, true)
    useNodesStore.getState().resetForRuntimeSwitch()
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
    applyNodeMarks(parseNodeMarks([{
      id: MACHINE, name: "island", state: "complete", conflicts: 0, reach: "online", route: "relay", slots: null,
      projects: [{ directory: machineDirectory, path: "/home/me/app", hubProjectDirectory: null }],
    }]))

    followUpstreamStream({ kind: "node", nodeId: MACHINE, status: "disconnected" }, getRuntimeKey())
    expect(isDirectoryOffline(machineDirectory)).toBe(true)
    expect(refreshedDirectories).toEqual([])

    followUpstreamStream({ kind: "node", nodeId: MACHINE, status: "connected" }, getRuntimeKey())
    expect(isDirectoryOffline(machineDirectory)).toBe(false)
    expect(refreshedDirectories).toEqual([[machineDirectory]])
    expect(refreshedQueues).toEqual([`node:${MACHINE}`])
  })
})
