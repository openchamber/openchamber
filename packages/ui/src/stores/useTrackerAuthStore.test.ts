import { beforeEach, describe, expect, mock, test } from "bun:test"
import type { TrackerAPI, TrackerAuthStatus } from "@/lib/api/types"

mock.module("@/lib/runtime-fetch", () => ({ runtimeFetch: async () => new Response("{}") }))

const { refreshTrackers, trackerAccountIdOn, useTrackerAuthStore } = await import("./useTrackerAuthStore")
const { unknownTrackerDescriptor } = await import("@/lib/trackers/descriptor")

const deferred = <T>() => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => { resolve = res })
  return { promise, resolve }
}

// Only `authStatus` is exercised here; the rest of the surface is present so
// the stub is a real `TrackerAPI` rather than an assertion over a fragment.
const unreachable = () => Promise.reject(new Error("not used in this test"))
const trackersApi = (authStatus: TrackerAPI["authStatus"]): TrackerAPI => ({
  providers: unreachable,
  authStatus,
  authStart: unreachable,
  authCancel: unreachable,
  authDisconnect: unreachable,
  authActivate: unreachable,
  list: unreachable,
  refreshListReads: unreachable,
  refreshItemReads: unreachable,
  get: unreachable,
  states: unreachable,
  savedFilters: unreachable,
  updateState: unreachable,
  commentCreate: unreachable,
  mappingGet: unreachable,
  mappingSet: unreachable,
  sessionStatusPost: unreachable,
  authConnectToken: unreachable,
  authSaveOAuthClient: unreachable,
  preferencesGet: unreachable,
  preferencesSet: unreachable,
})

const entry = (provider: string) => useTrackerAuthStore.getState().entries[provider]

describe("tracker auth is scoped to the connected instance", () => {
  beforeEach(() => {
    useTrackerAuthStore.getState().resetForRuntimeSwitch()
  })

  test("a switch drops the previous instance's logins", async () => {
    await useTrackerAuthStore.getState().refreshStatus(
      trackersApi(async () => ({ connected: true })),
      "linear",
      { force: true },
    )
    expect(entry("linear")?.status?.connected).toBe(true)

    useTrackerAuthStore.getState().resetForRuntimeSwitch()

    expect(entry("linear")).toBeUndefined()
  })

  test("a status still in flight for the previous instance cannot land in the new one", async () => {
    const pending = deferred<TrackerAuthStatus>()
    const refresh = useTrackerAuthStore.getState().refreshStatus(
      trackersApi(() => pending.promise),
      "linear",
      { force: true },
    )

    useTrackerAuthStore.getState().resetForRuntimeSwitch()
    pending.resolve({ connected: true })
    await refresh

    expect(entry("linear")).toBeUndefined()
  })

  test("a status read held from before a health change cannot hide the warning or its clear", async () => {
    const reads: Array<(status: TrackerAuthStatus) => void> = []
    const api = trackersApi(() => new Promise<TrackerAuthStatus>((resolve) => { reads.push(resolve) }))
    const stale = { connected: true, account: { id: "u-1", name: "Mona", current: true }, accounts: [{ id: "u-1", name: "Mona", current: true }] }
    const warning = {
      connected: true,
      account: { id: "u-1", name: "Mona", current: true, health: { state: "needs-attention" as const, reason: "The token was revoked", checkedAt: 1 } },
      accounts: [{ id: "u-1", name: "Mona", current: true, health: { state: "needs-attention" as const, reason: "The token was revoked", checkedAt: 1 } }],
    }

    const settle = async () => { for (let tick = 0; tick < 10; tick += 1) await Promise.resolve() }

    // The read that starts the warning is already in flight when the event lands.
    const warningEvent = useTrackerAuthStore.getState().refreshStatus(api, "linear", { force: true })
    useTrackerAuthStore.getState().refreshStatus(api, "linear", { force: true })
    expect(reads).toHaveLength(1)
    reads[0](stale)
    await settle()
    expect(reads).toHaveLength(2)
    reads[1](warning)
    await warningEvent
    expect(entry("linear")?.status?.accounts?.[0]?.health).toMatchObject({ reason: "The token was revoked" })

    // The same happens for the clear, whose held read still carries the warning.
    const clearEvent = useTrackerAuthStore.getState().refreshStatus(api, "linear", { force: true })
    useTrackerAuthStore.getState().refreshStatus(api, "linear", { force: true })
    expect(reads).toHaveLength(3)
    reads[2](warning)
    await settle()
    expect(reads).toHaveLength(4)
    reads[3](stale)
    await clearEvent
    expect(entry("linear")?.status?.accounts?.[0]?.health).toBeUndefined()
  })

  test("a read from the previous runtime cannot use up the new runtime's follow-up after a health change", async () => {
    const settle = async () => { for (let tick = 0; tick < 10; tick += 1) await Promise.resolve() }
    const oldReads: Array<(status: TrackerAuthStatus) => void> = []
    const oldApi = trackersApi(() => new Promise<TrackerAuthStatus>((resolve) => { oldReads.push(resolve) }))
    const oldRefresh = useTrackerAuthStore.getState().refreshStatus(oldApi, "linear", { force: true })

    useTrackerAuthStore.getState().resetForRuntimeSwitch()

    const reads: Array<(status: TrackerAuthStatus) => void> = []
    const api = trackersApi(() => new Promise<TrackerAuthStatus>((resolve) => { reads.push(resolve) }))
    const stale = { connected: true, accounts: [{ id: "u-1", name: "Mona", current: true }] }
    const warning = { connected: true, accounts: [{ id: "u-1", name: "Mona", current: true, health: { state: "needs-attention" as const, reason: "The token was revoked", checkedAt: 1 } }] }
    const held = useTrackerAuthStore.getState().refreshStatus(api, "linear", { force: true })
    // The health event lands while the new runtime's read is held.
    useTrackerAuthStore.getState().refreshStatus(api, "linear", { force: true })

    oldReads[0](stale)
    await oldRefresh
    reads[0](stale)
    await settle()
    expect(reads).toHaveLength(2)
    reads[1](warning)
    await held
    expect(entry("linear")?.status?.accounts?.[0]?.health).toMatchObject({ reason: "The token was revoked" })
  })

  test("a failed check is not an authoritative disconnect", async () => {
    await useTrackerAuthStore.getState().refreshStatus(
      trackersApi(async () => ({ connected: true })),
      "linear",
      { force: true },
    )
    await useTrackerAuthStore.getState().refreshStatus(
      trackersApi(async () => { throw new Error("offline") }),
      "linear",
      { force: true },
    )

    expect(entry("linear")?.status?.connected).toBe(true)
    expect(entry("linear")?.status?.error).toBe("offline")
  })

  test("each tracker keeps its own status, asked with its own id", async () => {
    const asked: string[] = []
    await useTrackerAuthStore.getState().refreshAll(
      trackersApi(async (provider) => {
        asked.push(provider)
        return provider === "linear" ? { connected: true } : { connected: false }
      }),
      ["linear", "acme-tickets"],
      { force: true },
    )
    expect(asked.sort()).toEqual(["acme-tickets", "linear"])
    expect(entry("linear")?.status?.connected).toBe(true)
    expect(entry("acme-tickets")?.status?.connected).toBe(false)
  })

  test("refreshTrackers marks a removed extension tracker disconnected once the provider list is authoritative", async () => {
    useTrackerAuthStore.getState().setStatus("ext-jira", {
      connected: true,
      account: { id: "https://a.example.com:u-1", name: "Alice", instance: "https://a.example.com", current: true },
    })

    const api: TrackerAPI = {
      ...trackersApi(async () => ({ connected: true })),
      providers: async () => [unknownTrackerDescriptor("linear")],
    }
    await refreshTrackers(api)

    expect(entry("linear")?.status?.connected).toBe(true)
    expect(entry("ext-jira")?.status?.connected).toBe(false)
    expect(entry("ext-jira")?.hasChecked).toBe(true)
  })
})

describe("the account a call on a site goes through", () => {
  const A = "https://a.example.com"
  const B = "https://b.example.com"
  const account = (id: string, instance: string, current: boolean, status: "valid" | "invalid" = "valid") => ({ id, name: id, instance, current, status })
  const status: TrackerAuthStatus = {
    connected: true,
    account: account("a-1", A, true),
    accounts: [account("a-1", A, true), account("b-0", B, false, "invalid"), account("b-1", B, false)],
  }

  test("is the current account on its own site, else the first usable account of that site", () => {
    const entry = { status, isLoading: false, hasChecked: true }
    expect(trackerAccountIdOn(entry, undefined)).toBe("a-1")
    expect(trackerAccountIdOn(entry, A)).toBe("a-1")
    expect(trackerAccountIdOn(entry, "HTTPS://A.EXAMPLE.COM")).toBe("a-1")
    expect(trackerAccountIdOn(entry, B)).toBe("b-1")
    expect(trackerAccountIdOn(entry, "https://B.example.com")).toBe("b-1")
    expect(trackerAccountIdOn(entry, "https://c.example.com")).toBe("")
  })

  test("returns no account for a disconnected site or disconnected tracker while keeping a site-less tracker's current account", () => {
    const onlySiteB = {
      status: { connected: true, account: account("b-1", B, true), accounts: [account("b-1", B, true)] },
      isLoading: false,
      hasChecked: true,
    }
    expect(trackerAccountIdOn(onlySiteB, A)).toBe("")
    expect(trackerAccountIdOn(onlySiteB, B)).toBe("b-1")

    const disconnectedWithLeftover = {
      status: { connected: false, accounts: [account("b-1", B, false)] },
      isLoading: false,
      hasChecked: true,
    }
    expect(trackerAccountIdOn(disconnectedWithLeftover, B)).toBe("")

    const linearEntry = {
      status: {
        connected: true,
        account: { id: "ws-1", name: "Acme", current: true },
        accounts: [{ id: "ws-1", name: "Acme", current: true }],
      },
      isLoading: false,
      hasChecked: true,
    }
    expect(trackerAccountIdOn(linearEntry, "https://linear.app")).toBe("ws-1")
  })
})
