import { describe, expect, test } from "bun:test"
import { readUpstreamStream } from "./upstream-stream"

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
