import { describe, expect, spyOn, test } from "bun:test"
import { opencodeClient } from "@/lib/opencode/client"
import { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } from "@/lib/runtime-switch"
import { useConfigStore } from "@/stores/useConfigStore"
import { ConnectionLostError } from "./connection-lost-error"
import { waitForConnectionOrThrow } from "./session-actions"

/**
 * The reply gate refuses before a request is made, so callers have to be able
 * to tell that apart from a server-side failure: #6677 showed a form answer
 * reported as "could not submit" when nothing had been sent.
 */
type Probe = ReturnType<typeof useConfigStore.getState>["probeConnection"]

const refusal = async (
  lastDisconnectReason: string | null,
  probeConnection: Probe = async () => false,
): Promise<ConnectionLostError | null> => {
  const before = useConfigStore.getState()
  useConfigStore.setState({
    isConnected: false,
    hasEverConnected: true,
    lastDisconnectReason,
    probeConnection,
  })
  try {
    await waitForConnectionOrThrow()
    return null
  } catch (caught) {
    if (caught instanceof ConnectionLostError) return caught
    throw caught
  } finally {
    useConfigStore.setState({
      isConnected: before.isConnected,
      hasEverConnected: before.hasEverConnected,
      lastDisconnectReason: before.lastDisconnectReason,
      probeConnection: before.probeConnection,
    })
  }
}

describe("waitForConnectionOrThrow", () => {
  test("rejects with ConnectionLostError, keeping the disconnect reason", async () => {
    const error = await refusal("1006")

    expect(error).toBeInstanceOf(ConnectionLostError)
    expect(error).toMatchObject({ reason: "1006", everConnected: true })
    expect(error?.message).toBe("Connection lost (1006). Please wait for reconnection.")
  }, 20_000)

  test("rejects without a reason when the disconnect named none", async () => {
    const error = await refusal(null)

    expect(error).toBeInstanceOf(ConnectionLostError)
    expect(error).toMatchObject({ reason: null, everConnected: true })
    expect(error?.message).toBe("Connection lost. Please wait for reconnection.")
  }, 20_000)

  test("waits for a live server that answers its health check slowly", async () => {
    const serverAnswersAfterMs = 2_500
    const error = await refusal("health_probe_unhealthy", async (options) => (options?.timeoutMs ?? 0) >= serverAnswersAfterMs)

    expect(error).toBeNull()
  }, 20_000)

  test("refuses when the health check outlasts the grace window", async () => {
    const health = spyOn(opencodeClient, "checkHealth").mockImplementation(() => new Promise<boolean>(() => {}))
    try {
      const error = await refusal("1006", useConfigStore.getState().probeConnection)

      expect(error).toMatchObject({ reason: "health_probe_unhealthy", everConnected: true })
    } finally {
      health.mockRestore()
    }
  }, 20_000)

  test("a live reconnection releases the gate while the health check is still pending", async () => {
    let probes = 0
    let probeSettled = false
    let answerProbe = (_healthy: boolean) => {}
    const gate = refusal("1006", () => {
      probes += 1
      return new Promise<boolean>((resolve) => { answerProbe = resolve }).finally(() => { probeSettled = true })
    })
    await Promise.resolve()
    expect(probes).toBe(1)

    useConfigStore.setState({ isConnected: true, connectionPhase: "connected" })

    expect(await gate).toBeNull()
    expect(probeSettled).toBe(false)
    expect(probes).toBe(1)
    answerProbe(false)
  }, 2_000)

  test("a connection on another runtime does not release the gate", async () => {
    const previous = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() }
    const outcome = refusal("1006", () => new Promise<boolean>(() => {}))
      .then(() => "released", (error: Error) => error.message)
    await Promise.resolve()
    try {
      switchRuntimeEndpoint({ apiBaseUrl: "http://other-runtime.test", runtimeKey: "other-runtime" })
      useConfigStore.setState({ isConnected: true, connectionPhase: "connected" })

      expect(await outcome).toBe("Message was not sent because the runtime changed.")
    } finally {
      switchRuntimeEndpoint(previous)
    }
  }, 2_000)
})

describe("probeConnection", () => {
  test("an answer that arrives after a runtime switch does not mark the new runtime connected", async () => {
    const previous = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() }
    const before = useConfigStore.getState()
    let answerHealth = (_healthy: boolean) => {}
    const health = spyOn(opencodeClient, "checkHealth").mockImplementation(
      () => new Promise<boolean>((resolve) => { answerHealth = resolve }),
    )
    useConfigStore.setState({ isConnected: false })
    try {
      const probe = before.probeConnection({ timeoutMs: 1_000 })
      switchRuntimeEndpoint({ apiBaseUrl: "http://other-runtime.test", runtimeKey: "other-runtime" })
      answerHealth(true)

      expect(await probe).toBe(false)
      expect(useConfigStore.getState().isConnected).toBe(false)
    } finally {
      health.mockRestore()
      switchRuntimeEndpoint(previous)
      useConfigStore.setState({ isConnected: before.isConnected })
    }
  }, 2_000)
})

describe("ConnectionLostError", () => {
  test("keeps the English message for callers that show it as is", () => {
    const error = new ConnectionLostError({ reason: null, everConnected: false })
    expect(error).toMatchObject({ reason: null, everConnected: false })
    expect(error.message).toBe("Connection lost (never connected). Please wait for reconnection.")
  })
})
