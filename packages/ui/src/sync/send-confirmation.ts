import type { StoreApi } from "zustand"
import { isAppInBackground, isNativeAppActive, subscribeAppActivity } from "@/lib/appActivity"
import type { Message, Part } from "@/lib/opencode/model"
import { opencodeClient } from "@/lib/opencode/client"
import { afterDelay } from "@/lib/timing/afterDelay"
import { useConfigStore } from "@/stores/useConfigStore"
import type { DirectoryStore } from "./child-store"
import { readDirectoryStatusSnapshot } from "./directory-recovery-snapshots"
import { getErrorStatus } from "./send-failure-classification"
import { resyncDirectorySessionStatuses } from "./session-status-recovery"

const SEND_CONFIRMATION_REFETCH_LIMIT = 30
const SEND_CONFIRMATION_REFETCH_ATTEMPTS = 3
const SEND_CONFIRMATION_REFETCH_BASE_RETRY_MS = 250
const SEND_CONFIRMATION_RECONNECT_TIMEOUT_MS = 3000
const SEND_CONFIRMATION_RESUME_RECONNECT_TIMEOUT_MS = 6000
const SEND_CONFIRMATION_RECONNECT_POLL_MS = 100

type ConfirmationMessageRecord = { info: Message; parts: Part[] }

type SendConfirmationResult =
  | { kind: "tail"; records: ConfirmationMessageRecord[]; resumedFromBackground: boolean }
  | { kind: "older-than-tail"; resumedFromBackground: boolean }

type SendConfirmationDeps = {
  isConnected: () => boolean
  subscribeConnected?: (listener: (connected: boolean) => void) => () => void
  getSessionMessages: (
    sessionId: string,
    limit: number,
    directory?: string | null,
    signal?: AbortSignal,
  ) => Promise<ConfirmationMessageRecord[]>
  getSessionMessage: (
    sessionId: string,
    messageID: string,
    directory?: string | null,
    signal?: AbortSignal,
  ) => Promise<ConfirmationMessageRecord>
  schedule?: (ms: number, run: () => void) => () => void
}

const defaultSendConfirmationDeps: SendConfirmationDeps = {
  isConnected: () => useConfigStore.getState().isConnected,
  subscribeConnected: (listener) =>
    useConfigStore.subscribe?.((state) => listener(state.isConnected)) ?? (() => undefined),
  getSessionMessages: async (sessionId, limit, directory, signal) => {
    const page = await opencodeClient.getSessionMessages(sessionId, { limit, signal }, directory)
    return page.items
  },
  getSessionMessage: (sessionId, messageID, directory, signal) =>
    opencodeClient.getSessionMessage(sessionId, messageID, directory, signal),
  schedule: afterDelay,
}

export function watchAppBackground() {
  let seen = isAppInBackground()
  const stop = subscribeAppActivity(() => {
    if (isAppInBackground()) seen = true
  })
  return { seen: () => seen, stop }
}

type ConfirmationWaitOutcome = "ready" | "hidden" | "runtime-changed"

function createSendConfirmationLifecycle(
  isCurrentRuntime: () => boolean,
  deps: Pick<SendConfirmationDeps, "isConnected" | "subscribeConnected" | "schedule">,
  wasInBackground: boolean,
) {
  let hidden = isAppInBackground()
  let resumedFromBackground = wasInBackground && !hidden
  let everResumedFromBackground = resumedFromBackground
  const readAbort = new AbortController()
  const foregroundWaiters = new Set<() => void>()
  const hiddenListeners = new Set<() => void>()
  const runtimeListeners = new Set<() => void>()
  const schedule = deps.schedule ?? afterDelay

  const notifyAll = (listeners: Set<() => void>) => {
    for (const listener of [...listeners]) listener()
  }

  const onActivityChange = () => {
    const nextHidden = isAppInBackground()
    if (nextHidden === hidden) return
    hidden = nextHidden
    if (hidden) {
      notifyAll(hiddenListeners)
    } else {
      resumedFromBackground = true
      everResumedFromBackground = true
      notifyAll(foregroundWaiters)
    }
  }

  const onSystemResume = () => {
    if (isNativeAppActive() === false) return
    const wasHidden = hidden
    hidden = false
    resumedFromBackground = true
    everResumedFromBackground = true
    if (wasHidden) notifyAll(foregroundWaiters)
  }

  const onRuntimeChanged = () => {
    if (isCurrentRuntime()) return
    readAbort.abort()
    notifyAll(foregroundWaiters)
    notifyAll(runtimeListeners)
  }

  const unsubscribeActivity = subscribeAppActivity(onActivityChange)
  globalThis.window?.addEventListener("openchamber:system-resume", onSystemResume)
  globalThis.window?.addEventListener("openchamber:runtime-endpoint-changed", onRuntimeChanged)

  const waitUntilForeground = async (): Promise<boolean> => {
    while (isCurrentRuntime() && hidden) {
      await new Promise<void>((resolve) => {
        const wake = () => {
          foregroundWaiters.delete(wake)
          resolve()
        }
        foregroundWaiters.add(wake)
      })
    }
    return isCurrentRuntime()
  }

  const waitWhileVisible = (
    ms: number,
    options?: { stopWhenConnected?: boolean },
  ): Promise<ConfirmationWaitOutcome> => {
    if (!isCurrentRuntime()) return Promise.resolve("runtime-changed")
    if (hidden) return Promise.resolve("hidden")
    if (options?.stopWhenConnected && deps.isConnected()) {
      return Promise.resolve("ready")
    }
    if (ms <= 0) return Promise.resolve("ready")

    return new Promise<ConfirmationWaitOutcome>((resolve) => {
      let settled = false
      let unsubscribeConnected: (() => void) | undefined
      const finish = (outcome: ConfirmationWaitOutcome) => {
        if (settled) return
        settled = true
        cancelTimer()
        hiddenListeners.delete(onHidden)
        runtimeListeners.delete(onRuntime)
        unsubscribeConnected?.()
        resolve(outcome)
      }
      const onHidden = () => finish("hidden")
      const onRuntime = () => finish("runtime-changed")
      const cancelTimer = schedule(ms, () => finish("ready"))
      hiddenListeners.add(onHidden)
      runtimeListeners.add(onRuntime)
      if (options?.stopWhenConnected && deps.subscribeConnected) {
        unsubscribeConnected = deps.subscribeConnected((connected) => {
          if (connected) finish("ready")
        })
      }
    })
  }

  const onHidden = (listener: () => void): (() => void) => {
    hiddenListeners.add(listener)
    return () => {
      hiddenListeners.delete(listener)
    }
  }

  const consumeResumedFromBackground = (): boolean => {
    if (!resumedFromBackground) return false
    resumedFromBackground = false
    return true
  }

  const dispose = () => {
    unsubscribeActivity()
    globalThis.window?.removeEventListener("openchamber:system-resume", onSystemResume)
    globalThis.window?.removeEventListener("openchamber:runtime-endpoint-changed", onRuntimeChanged)
    readAbort.abort()
    foregroundWaiters.clear()
    hiddenListeners.clear()
    runtimeListeners.clear()
  }

  return {
    isCurrent: isCurrentRuntime,
    isHidden: () => hidden,
    everResumedFromBackground: () => everResumedFromBackground,
    signal: readAbort.signal,
    consumeResumedFromBackground,
    waitUntilForeground,
    waitWhileVisible,
    onHidden,
    dispose,
  }
}

export async function fetchRecentSendConfirmationRecords(
  sessionId: string,
  messageID: string,
  directory: string | null | undefined,
  isCurrentRuntime: () => boolean,
  deps: SendConfirmationDeps = defaultSendConfirmationDeps,
  wasInBackground = false,
): Promise<SendConfirmationResult | null> {
  const lifecycle = createSendConfirmationLifecycle(isCurrentRuntime, deps, wasInBackground)
  const waitForVisibleConnection = async (budgetMs: number): Promise<number> => {
    let remainingMs = budgetMs
    while (lifecycle.isCurrent() && !deps.isConnected()) {
      if (lifecycle.isHidden()) {
        if (!(await lifecycle.waitUntilForeground())) return 0
        remainingMs = SEND_CONFIRMATION_RESUME_RECONNECT_TIMEOUT_MS
        lifecycle.consumeResumedFromBackground()
        continue
      }
      if (remainingMs <= 0) break
      const stepMs = Math.min(SEND_CONFIRMATION_RECONNECT_POLL_MS, remainingMs)
      const outcome = await lifecycle.waitWhileVisible(stepMs, { stopWhenConnected: true })
      if (outcome === "runtime-changed" || !lifecycle.isCurrent()) return 0
      if (outcome === "hidden") continue
      if (lifecycle.consumeResumedFromBackground()) {
        remainingMs = SEND_CONFIRMATION_RESUME_RECONNECT_TIMEOUT_MS
        continue
      }
      remainingMs -= stepMs
    }
    return remainingMs
  }

  try {
    let remainingReconnectMs = SEND_CONFIRMATION_RECONNECT_TIMEOUT_MS
    let attempt = 0
    while (attempt < SEND_CONFIRMATION_REFETCH_ATTEMPTS) {
      if (!lifecycle.isCurrent()) return null

      if (lifecycle.isHidden() && !(await lifecycle.waitUntilForeground())) return null

      if (lifecycle.consumeResumedFromBackground()) {
        remainingReconnectMs = SEND_CONFIRMATION_RESUME_RECONNECT_TIMEOUT_MS
      }

      remainingReconnectMs = await waitForVisibleConnection(remainingReconnectMs)
      if (!lifecycle.isCurrent()) return null
      if (lifecycle.isHidden()) continue

      if (attempt > 0) {
        const backoffMs = SEND_CONFIRMATION_REFETCH_BASE_RETRY_MS * 2 ** (attempt - 1)
        const waitOutcome = await lifecycle.waitWhileVisible(backoffMs)
        if (waitOutcome === "runtime-changed" || !lifecycle.isCurrent()) return null
        if (waitOutcome === "hidden") continue
        if (lifecycle.consumeResumedFromBackground()) {
          remainingReconnectMs = SEND_CONFIRMATION_RESUME_RECONNECT_TIMEOUT_MS
        }
        if (!deps.isConnected() && remainingReconnectMs > 0) {
          remainingReconnectMs = await waitForVisibleConnection(remainingReconnectMs)
          if (!lifecycle.isCurrent()) return null
          if (lifecycle.isHidden()) continue
        }
      }

      let hiddenDuringRead = false
      const stopWatchingHidden = lifecycle.onHidden(() => {
        hiddenDuringRead = true
      })
      const wentInactive = () => hiddenDuringRead || lifecycle.isHidden()
      try {
        const items = await deps.getSessionMessages(
          sessionId,
          SEND_CONFIRMATION_REFETCH_LIMIT,
          directory,
          lifecycle.signal,
        )
        if (!lifecycle.isCurrent()) return null
        const records = items.filter((record) => Boolean(record.info?.id))
        if (records.some((record) => record.info.id === messageID)) {
          return {
            kind: "tail",
            records: records.reverse(),
            resumedFromBackground: lifecycle.everResumedFromBackground(),
          }
        }
        if (!wentInactive() && records.length >= SEND_CONFIRMATION_REFETCH_LIMIT) {
          try {
            const matched = await deps.getSessionMessage(sessionId, messageID, directory, lifecycle.signal)
            if (!lifecycle.isCurrent()) return null
            if (matched.info?.id === messageID) {
              return {
                kind: "older-than-tail",
                resumedFromBackground: lifecycle.everResumedFromBackground(),
              }
            }
          } catch (lookupError) {
            if (getErrorStatus(lookupError) !== 404) throw lookupError
          }
        }
        if (!lifecycle.isCurrent()) return null
        if (wentInactive()) continue
        attempt += 1
      } catch {
        if (!lifecycle.isCurrent()) return null
        if (wentInactive()) continue
        attempt += 1
      } finally {
        stopWatchingHidden()
      }
    }
    return null
  } finally {
    lifecycle.dispose()
  }
}

export async function reconcileConfirmedSendStatus(
  store: StoreApi<DirectoryStore>,
  sessionId: string,
  directory: string,
  isCurrentRuntime: () => boolean,
): Promise<void> {
  const status = store.getState().session_status[sessionId]
  if (!isCurrentRuntime() || !status || status.type === "idle") return
  const readUnderLiveEvents = () => readDirectoryStatusSnapshot(store, async () => {
    const statuses = await opencodeClient.getActiveSessionStatuses(directory)
    if (!statuses) throw new Error("session.active failed")
    return statuses
  })
  await resyncDirectorySessionStatuses(directory, store, [sessionId], "authoritative", () => !isCurrentRuntime(), readUnderLiveEvents)
    .catch(() => null)
}
