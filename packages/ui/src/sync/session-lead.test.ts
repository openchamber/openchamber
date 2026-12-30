import { expect, spyOn, test } from "bun:test"

import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry"
import type { RuntimeAPIs } from "@/lib/api/types"
import { opencodeClient } from "@/lib/opencode/client"
import { sendLeadReply } from "./session-lead"

const NODE = "a1b2c3d4e5f6"
const SPACE = "0f0f0f0f0f0f"

class ControlStream extends EventTarget {
  static CLOSED = 2
  static current: ControlStream | undefined
  readyState = 1
  onmessage: ((event: { data: string }) => void) | null = null

  constructor() {
    super()
    ControlStream.current = this
  }
  close() {
    this.readyState = ControlStream.CLOSED
    this.dispatchEvent(new Event("close"))
  }
  connected(nodeId: string) {
    this.onmessage?.({
      data: JSON.stringify({ type: "openchamber:node-queue-stream", properties: { nodeId, status: "connected" } }),
    })
  }
  spaceConnected(spaceId: string) {
    this.onmessage?.({
      data: JSON.stringify({ type: "openchamber:space-queue-stream", properties: { spaceId, status: "connected" } }),
    })
  }
}

test("reconciles the same lead answer on its machine after the staging response is lost", async () => {
  await reconcilesAfterReconnect(`/nodes/${NODE}/repo`, (stream) => {
    stream.connected("111111111111")
    stream.spaceConnected(NODE)
  }, (stream) => stream.connected(NODE))
})

test("reconciles the same lead answer in its space after the staging response is lost", async () => {
  await reconcilesAfterReconnect(`/spaces/${SPACE}/repo`, (stream) => {
    stream.spaceConnected("111111111111")
    stream.connected(SPACE)
  }, (stream) => stream.spaceConnected(SPACE))
})

async function letStartedRetriesReachFetch() {
  for (let index = 0; index < 100; index += 1) await Promise.resolve()
}

async function reconcilesAfterReconnect(
  directory: string,
  otherUpstreams: (stream: ControlStream) => void,
  ownUpstream: (stream: ControlStream) => void,
) {
  const page = Object.assign(new EventTarget(), { location: new URL("http://runtime.test") })
  const globals = { window: page, EventSource: ControlStream }
  const originals = Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const)
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  const calls: { action: string; input: { sessionId: string; messageId: string } }[] = []
  let connected = false
  const fetchMock = spyOn(globalThis, "fetch").mockImplementation(async (resource, init) => {
    const url = new URL(String(resource), page.location)
    expect(url.pathname).toBe("/api/openchamber/control")
    expect(new Headers(init?.headers).get("x-opencode-directory")).toBe(encodeURIComponent(directory))
    calls.push(JSON.parse(String(init?.body)))
    if (!connected) throw new TypeError("Connection lost")
    return Response.json({ sessionId: "ses_lead", answered: [] })
  })
  try {
    await expect(sendLeadReply("ses_lead", directory, {
      answers: [{ id: "q", at: 1, question: "Layout?", answer: "List" }], suggestions: [],
    })).rejects.toThrow("Connection lost")
    const [stage, rollback] = calls
    const { messageId } = stage.input
    expect(/^msg_[0-9a-f]{12}[0-9A-Za-z]{14}$/.test(messageId)).toBe(true)
    expect(stage).toMatchObject({ action: "lead.answer", input: { sessionId: "ses_lead", messageId, add: ["q@1"] } })
    expect(rollback).toEqual({ action: "lead.answer", input: { sessionId: "ses_lead", messageId, remove: ["q@1"] } })
    const stream = ControlStream.current
    if (!stream) throw new Error("Missing hub control stream")
    otherUpstreams(stream)
    await letStartedRetriesReachFetch()
    expect(calls).toHaveLength(2)
    connected = true
    const settled = new Promise<void>((resolve) => stream.addEventListener("close", () => resolve(), { once: true }))
    ownUpstream(stream)
    await settled
    expect(calls).toHaveLength(3)
    expect(calls[2]).toEqual(rollback)
    expect(stream.readyState).toBe(ControlStream.CLOSED)
  } finally {
    page.dispatchEvent(new CustomEvent("openchamber:runtime-endpoint-will-change", { detail: { runtimeKey: "next", previousRuntimeKey: "previous" } }))
    fetchMock.mockRestore()
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
}

test("VS Code sends the answer without the queue call its server does not have", async () => {
  // SAFETY: the send reads only `runtime.isVSCode` from the registered runtime.
  registerRuntimeAPIs({ runtime: { isVSCode: true } } as RuntimeAPIs)
  const fetchMock = spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("No such route"))
  const send = spyOn(opencodeClient, "resumeWithSyntheticInput").mockImplementation(async () => {})
  try {
    await sendLeadReply("ses_lead", "/repo", { answers: [{ id: "q", at: 1, question: "Layout?", answer: "List" }], suggestions: [] })
    expect(send).toHaveBeenCalledTimes(1)
    expect(fetchMock).not.toHaveBeenCalled()
  } finally {
    send.mockRestore()
    fetchMock.mockRestore()
    registerRuntimeAPIs(null)
  }
})
