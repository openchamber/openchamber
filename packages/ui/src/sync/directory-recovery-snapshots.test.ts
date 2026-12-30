import { describe, expect, spyOn, test } from "bun:test"
import { Window } from "happy-dom"
import { createStore } from "zustand/vanilla"
import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry"
import type { RuntimeAPIs } from "@/lib/api/types"
import type { PermissionRequest, FormRequest, Session } from "@/lib/opencode/model"
import { opencodeClient } from "@/lib/opencode/client"
import { configureRuntimeUrlResolver, getRuntimeUrlResolver, setRuntimeUrlResolver } from "@/lib/runtime-url"
import { useConfigStore } from "@/stores/useConfigStore"
import { INITIAL_STATE, type State } from "./types"
import {
  readDirectoryPermissionSnapshot,
  readDirectoryFormSnapshot,
  readDirectoryStatusSnapshot,
  recordDirectoryRecoveryEvent,
} from "./directory-recovery-snapshots"
import { ChildStoreManager } from "./child-store"
import { createEventRoutingIndex, handleEvent } from "./sync-context"
import { getRuntimeKey } from "../lib/runtime-switch"
import { replaceGlobalSessionStatusById } from "./global-session-status"
import { resetGlobalBlockingRequests, settleBlockingRequest } from "./global-blocking-requests"
import { trackPromptInFlight, withPromptsInFlight } from "./prompts-in-flight"
import { resyncBlockingRequestsForDirectory } from "./blocking-request-recovery"
import { cancelForm, replyToForm, setActionRefs } from "./session-actions"
import * as vscodeAutoAccept from "./vscode-permission-auto-accept"

const deferred = <T>() => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((complete) => { resolve = complete })
  return { resolve, promise }
}
const source = (initial: Partial<State> = {}) => createStore<State>(() => ({ ...INITIAL_STATE, ...initial }))
const permission: PermissionRequest = { id: "permission", sessionID: "session", action: "read", resources: ["*"], metadata: {} }
const form: FormRequest = { id: "form", sessionID: "session", title: "Pick", fields: [{ key: "answer", type: "boolean" }] }
const session: Session = {
  id: "session", projectID: "project", directory: "/repo",
  title: "Session", time: { created: 1, updated: 1 }, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
}

describe("directory recovery snapshots", () => {
  test("the event pipeline preserves repeated busy events without publishing a redundant store update", async () => {
    const manager = new ChildStoreManager()
    const store = manager.ensureChild("/repo", { bootstrap: false })
    store.setState({ session: [session], session_status: { session: { type: "busy" } } })
    const response = deferred<State["session_status"]>()
    const snapshot = readDirectoryStatusSnapshot(store, () => response.promise)
    let publications = 0
    const unsubscribe = store.subscribe(() => { publications += 1 })
    try {
      handleEvent("/repo", { type: "session.status", properties: { sessionID: "session", status: { type: "busy" } } },
        manager, createEventRoutingIndex(), getRuntimeKey(), true)
      response.resolve({})
      expect(await snapshot).toEqual({ session: { type: "busy" } })
      expect(publications).toBe(0)
    } finally {
      response.resolve({})
      unsubscribe()
      manager.disposeAll()
      replaceGlobalSessionStatusById(new Map())
    }
  })

  test("a newer idle event cannot be overwritten by an old busy snapshot", async () => {
    const store = source()
    const response = deferred<State["session_status"]>()
    const snapshot = readDirectoryStatusSnapshot(store, () => response.promise)
    recordDirectoryRecoveryEvent(store, { type: "session.idle", properties: { sessionID: "session" } })
    response.resolve({ session: { type: "busy" } })
    expect(await snapshot).toEqual({ session: { type: "idle" } })
  })

  test("an archive event rejected by the reducer cannot erase pending requests from a snapshot", async () => {
    const manager = new ChildStoreManager()
    const store = manager.ensureChild("/repo", { bootstrap: false })
    store.setState({ session: [{ ...session, time: { created: 1, updated: 20 } }] })
    const response = deferred<PermissionRequest[]>()
    const snapshot = readDirectoryPermissionSnapshot(store, () => response.promise)
    try {
      handleEvent("/repo", {
        type: "session.patched",
        properties: { sessionID: session.id, patch: { time: { updated: 10, archived: 10 } } },
      }, manager, createEventRoutingIndex(), getRuntimeKey(), true, undefined, undefined, true)
      response.resolve([permission])
      expect(await snapshot).toEqual({ session: [permission] })
      expect(store.getState().session[0].time.archived).toBeUndefined()
    } finally {
      response.resolve([])
      manager.disposeAll()
    }
  })

  test("equal session IDs in different stores do not share in-flight events", async () => {
    const a = source()
    const b = source()
    const response = deferred<State["session_status"]>()
    const first = readDirectoryStatusSnapshot(a, () => response.promise)
    const second = readDirectoryStatusSnapshot(b, () => response.promise)
    recordDirectoryRecoveryEvent(a, { type: "session.status", properties: { sessionID: "session", status: { type: "busy" } } })
    response.resolve({})
    expect(await first).toEqual({ session: { type: "busy" } })
    expect(await second).toEqual({})
  })

  test("a permission reply received before its ask is materialized prevents resurrection", async () => {
    const store = source()
    const response = deferred<PermissionRequest[]>()
    const snapshot = readDirectoryPermissionSnapshot(store, () => response.promise)
    recordDirectoryRecoveryEvent(store, { type: "permission.replied", properties: { sessionID: "session", requestID: permission.id } })
    response.resolve([permission])
    expect(await snapshot).toEqual({})
  })

  test("a refused reply settled during a refresh keeps the request closed", async () => {
    const store = source()
    const response = deferred<PermissionRequest[]>()
    const snapshot = readDirectoryPermissionSnapshot(store, () => response.promise)
    try {
      recordDirectoryRecoveryEvent(store, { type: "permission.asked", properties: permission })
      settleBlockingRequest("permissions", permission.sessionID, permission.id)
      response.resolve([permission])
      expect(await snapshot).toEqual({})
    } finally {
      resetGlobalBlockingRequests()
    }
  })

  test("a refused reply settled during a refresh keeps an unseen request closed", async () => {
    const store = source()
    const response = deferred<FormRequest[]>()
    const snapshot = readDirectoryFormSnapshot(store, () => response.promise)
    try {
      settleBlockingRequest("forms", form.sessionID, form.id)
      response.resolve([form])
      expect(await snapshot).toEqual({})
    } finally {
      resetGlobalBlockingRequests()
    }
  })

  test("a same-id re-ask arriving after a refused reply during a refresh stays open", async () => {
    const store = source()
    const response = deferred<PermissionRequest[]>()
    const snapshot = readDirectoryPermissionSnapshot(store, () => response.promise)
    try {
      settleBlockingRequest("permissions", permission.sessionID, permission.id)
      const reasked = { ...permission, action: "edit" }
      recordDirectoryRecoveryEvent(store, { type: "permission.asked", properties: reasked })
      response.resolve([permission])
      expect(await snapshot).toEqual({ session: [reasked] })
    } finally {
      resetGlobalBlockingRequests()
    }
  })

  test("a pending-list refresh keeps an answered permission closed and leaves other requests available", async () => {
    const manager = new ChildStoreManager()
    const store = manager.ensureChild("/repo", { bootstrap: false })
    const other = { ...permission, id: "other", sessionID: "second" }
    store.setState({ session: [session, { ...session, id: "second" }], permission: { session: [permission] } })
    const previous = getRuntimeUrlResolver()
    const dom = new Window()
    const animationFrame = Object.getOwnPropertyDescriptor(globalThis, "requestAnimationFrame")
    const cancelFrame = Object.getOwnPropertyDescriptor(globalThis, "cancelAnimationFrame")
    Object.defineProperty(globalThis, "cancelAnimationFrame", {
      configurable: true, value: dom.cancelAnimationFrame.bind(dom),
    })
    Object.defineProperty(globalThis, "requestAnimationFrame", {
      configurable: true, value: dom.requestAnimationFrame.bind(dom),
    })
    configureRuntimeUrlResolver({ apiBaseUrl: "https://recovery.test" })
    opencodeClient.reconnectToRuntimeBaseUrl()
    const started = deferred<void>()
    const response = deferred<Response>()
    let pendingPermissions = response.promise
    const fetch = spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const path = new URL(input instanceof Request ? input.url : input.toString()).pathname
      if (path === "/api/permission/request") {
        started.resolve()
        return pendingPermissions
      }
      return Response.json({ data: [] })
    })
    try {
      const recovery = resyncBlockingRequestsForDirectory("/repo", store)
      await started.promise
      const routing = createEventRoutingIndex()
      for (const [sessionID, requestID] of [[session.id, permission.id], [session.id, other.id]]) {
        handleEvent("/repo", { type: "permission.replied", properties: { sessionID, requestID } },
          manager, routing, getRuntimeKey(), true)
      }
      expect(store.getState().permission[session.id]).toEqual([])
      response.resolve(Response.json({ data: [permission, other] }))
      expect((await recovery).succeeded).toBe(true)
      expect(store.getState().permission[session.id] ?? []).toEqual([])
      expect(store.getState().permission.second).toEqual([other])

      pendingPermissions = Promise.resolve(Response.json({ data: [permission, other] }))
      expect((await resyncBlockingRequestsForDirectory("/repo", store)).succeeded).toBe(true)
      expect(store.getState().permission[session.id]).toEqual([permission])
    } finally {
      response.resolve(Response.json({ data: [] }))
      fetch.mockRestore()
      setRuntimeUrlResolver(previous)
      opencodeClient.reconnectToRuntimeBaseUrl()
      manager.disposeAll()
      if (animationFrame) Object.defineProperty(globalThis, "requestAnimationFrame", animationFrame)
      else Reflect.deleteProperty(globalThis, "requestAnimationFrame")
      if (cancelFrame) Object.defineProperty(globalThis, "cancelAnimationFrame", cancelFrame)
      else Reflect.deleteProperty(globalThis, "cancelAnimationFrame")
      await dom.happyDOM.close()
    }
  })

  test("a pending-list refresh keeps a request that was asked while the list was in flight", async () => {
    const manager = new ChildStoreManager()
    const store = manager.ensureChild("/repo", { bootstrap: false })
    store.setState({ session: [session], permission: { session: [permission] }, form: { session: [form] } })
    const lateForm = { ...form, id: "form-2" }
    const latePermission = { ...permission, id: "permission-2" }
    const forms = deferred<FormRequest[]>()
    const permissions = deferred<PermissionRequest[]>()
    const formsRequested = deferred<void>()
    const permissionsRequested = deferred<void>()
    const listForms = spyOn(opencodeClient, "listPendingForms").mockImplementation(() => {
      formsRequested.resolve()
      return forms.promise
    })
    const listPermissions = spyOn(opencodeClient, "listPendingPermissions").mockImplementation(() => {
      permissionsRequested.resolve()
      return permissions.promise
    })
    try {
      const recovery = resyncBlockingRequestsForDirectory("/repo", store)
      const routing = createEventRoutingIndex()
      await formsRequested.promise
      handleEvent("/repo", { type: "form.created", properties: { form: lateForm } }, manager, routing, getRuntimeKey(), true)
      forms.resolve([form])
      await permissionsRequested.promise
      handleEvent("/repo", { type: "permission.asked", properties: latePermission }, manager, routing, getRuntimeKey(), true)
      permissions.resolve([permission])
      expect((await recovery).succeeded).toBe(true)
      expect({ form: store.getState().form[session.id], permission: store.getState().permission[session.id] })
        .toEqual({ form: [form, lateForm], permission: [permission, latePermission] })
    } finally {
      forms.resolve([])
      permissions.resolve([])
      listForms.mockRestore()
      listPermissions.mockRestore()
      manager.disposeAll()
    }
  })

  for (const [action, settle] of [
    ["answered", () => replyToForm(session.id, "form-2", { answer: true })],
    ["cancelled", () => cancelForm(session.id, "form-2")],
  ] as const) {
    for (const stale of [true, false]) {
      test(`a form asked and ${action} here during a refresh stays gone when the late list ${stale ? "names" : "omits"} it`, async () => {
        const manager = new ChildStoreManager()
        const store = manager.ensureChild("/repo", { bootstrap: false })
        store.setState({ session: [session], form: { session: [form] } })
        setActionRefs(manager, () => "/repo")
        const { isConnected } = useConfigStore.getState()
        useConfigStore.setState({ isConnected: true })
        const lateForm = { ...form, id: "form-2" }
        const forms = deferred<FormRequest[]>()
        const requested = deferred<void>()
        const spies = [
          spyOn(opencodeClient, "listPendingForms").mockImplementation(() => {
            requested.resolve()
            return forms.promise
          }),
          spyOn(opencodeClient, "listPendingPermissions").mockResolvedValue([]),
          spyOn(opencodeClient, "getSession").mockResolvedValue(session),
          spyOn(opencodeClient, "replyToForm").mockResolvedValue(true),
          spyOn(opencodeClient, "cancelForm").mockResolvedValue(true),
        ]
        try {
          const recovery = resyncBlockingRequestsForDirectory("/repo", store)
          await requested.promise
          handleEvent("/repo", { type: "form.created", properties: { form: lateForm } },
            manager, createEventRoutingIndex(), getRuntimeKey(), true)
          expect(store.getState().form[session.id]).toEqual([form, lateForm])
          await settle()
          expect(store.getState().form[session.id]).toEqual([form])
          forms.resolve(stale ? [form, lateForm] : [form])
          expect((await recovery).succeeded).toBe(true)
          expect(store.getState().form[session.id]).toEqual([form])
        } finally {
          forms.resolve([])
          for (const spy of spies) spy.mockRestore()
          useConfigStore.setState({ isConnected })
          manager.disposeAll()
        }
      })
    }
  }

  test("a VS Code pending-list refresh offers auto-accept only requests still pending and opens a card only for what stays unanswered", async () => {
    const manager = new ChildStoreManager()
    const store = manager.ensureChild("/repo", { bootstrap: false })
    store.setState({ session: [session] })
    const [accepted, answered, answeredDuringPass, kept] = ["accepted", "answered", "answered-late", "kept"]
      .map((id) => ({ ...permission, id }))
    const list = deferred<PermissionRequest[]>()
    const listRequested = deferred<void>()
    const lateOffered = deferred<void>()
    const latePass = deferred<boolean>()
    const offered: string[] = []
    const listForms = spyOn(opencodeClient, "listPendingForms").mockResolvedValue([])
    const listPermissions = spyOn(opencodeClient, "listPendingPermissions").mockImplementation(() => {
      listRequested.resolve()
      return list.promise
    })
    const autoAccept = spyOn(vscodeAutoAccept, "processVSCodeReconciledPermissionAutoAccept").mockImplementation(async (request) => {
      offered.push(request.id)
      if (request.id !== answeredDuringPass.id) return request.id === accepted.id
      lateOffered.resolve()
      return latePass.promise
    })
    // SAFETY: recovery reads only `runtime.isVSCode` from the registered runtime.
    registerRuntimeAPIs({ runtime: { isVSCode: true } } as RuntimeAPIs)
    try {
      const recovery = resyncBlockingRequestsForDirectory("/repo", store)
      await listRequested.promise
      recordDirectoryRecoveryEvent(store, { type: "permission.asked", properties: accepted })
      recordDirectoryRecoveryEvent(store, { type: "permission.replied", properties: { sessionID: session.id, requestID: answered.id } })
      list.resolve([accepted, answered, answeredDuringPass, kept])
      await lateOffered.promise
      recordDirectoryRecoveryEvent(store, { type: "permission.replied", properties: { sessionID: session.id, requestID: answeredDuringPass.id } })
      latePass.resolve(false)
      expect((await recovery).succeeded).toBe(true)
      expect(offered).toEqual([accepted.id, answeredDuringPass.id, kept.id])
      expect(store.getState().permission[session.id]).toEqual([kept])
    } finally {
      list.resolve([])
      latePass.resolve(false)
      registerRuntimeAPIs(null)
      autoAccept.mockRestore()
      listPermissions.mockRestore()
      listForms.mockRestore()
      manager.disposeAll()
    }
  })

  test("a settled form cannot be reopened by an old HTTP response", async () => {
    const store = source()
    const response = deferred<FormRequest[]>()
    const snapshot = readDirectoryFormSnapshot(store, () => response.promise)
    recordDirectoryRecoveryEvent(store, { type: "form.settled", properties: { sessionID: "session", formID: form.id } })
    response.resolve([form])
    expect(await snapshot).toEqual({})
  })

  test("new asks survive empty snapshots and supersede older copies of the same request", async () => {
    const store = source()
    const response = deferred<FormRequest[]>()
    const snapshot = readDirectoryFormSnapshot(store, () => response.promise)
    const newer: FormRequest = { ...form, title: "Proceed?" }
    recordDirectoryRecoveryEvent(store, { type: "form.created", properties: { form: newer } })
    response.resolve([form])
    expect(await snapshot).toEqual({ session: [newer] })
    const permissionSnapshot = readDirectoryPermissionSnapshot(store, async () => [])
    recordDirectoryRecoveryEvent(store, { type: "permission.asked", properties: permission })
    expect(await permissionSnapshot).toEqual({ session: [permission] })
  })

  test("direct local mutations survive while unchanged stale requests are removed", async () => {
    const store = source({ form: { session: [form] } })
    const response = deferred<FormRequest[]>()
    const snapshot = readDirectoryFormSnapshot(store, () => response.promise)
    const added = { ...form, id: "new-form" }
    store.setState({ form: { session: [form, added] } })
    response.resolve([])
    expect(await snapshot).toEqual({ session: [added] })
  })

  test("deleting a session invalidates its status and blocking requests in every in-flight snapshot", async () => {
    const store = source()
    const statusResponse = deferred<State["session_status"]>()
    const permissionResponse = deferred<PermissionRequest[]>()
    const formResponse = deferred<FormRequest[]>()
    const statuses = readDirectoryStatusSnapshot(store, () => statusResponse.promise)
    const permissions = readDirectoryPermissionSnapshot(store, () => permissionResponse.promise)
    const forms = readDirectoryFormSnapshot(store, () => formResponse.promise)
    recordDirectoryRecoveryEvent(store, { type: "session.deleted", properties: { sessionID: session.id } })
    statusResponse.resolve({ session: { type: "busy" } })
    permissionResponse.resolve([permission])
    formResponse.resolve([form])
    expect(await statuses).toEqual({})
    expect(await permissions).toEqual({})
    expect(await forms).toEqual({})
  })

  test("a session whose prompt is still being sent stays busy until OpenCode lists it", async () => {
    const store = source({ session_status: { session: { type: "busy" }, other: { type: "busy" } } })
    const release = trackPromptInFlight("session")
    try {
      expect(await readDirectoryStatusSnapshot(store, async () => ({}))).toEqual({ session: { type: "busy" } })
    } finally {
      release()
    }
    expect(await readDirectoryStatusSnapshot(store, async () => ({}))).toEqual({})
  })

  test("a snapshot keeps the active status only of sessions whose prompt is being sent", () => {
    const snapshot = { listed: { type: "busy" } } satisfies State["session_status"]
    const current = {
      sending: { type: "busy" }, sendingIdle: { type: "idle" }, notSending: { type: "busy" },
    } satisfies State["session_status"]
    expect(withPromptsInFlight(snapshot, current)).toBe(snapshot)
    const releaseBusy = trackPromptInFlight("sending")
    const releaseIdle = trackPromptInFlight("sendingIdle")
    try {
      expect(withPromptsInFlight(snapshot, current)).toEqual({ listed: { type: "busy" }, sending: { type: "busy" } })
      expect(snapshot).toEqual({ listed: { type: "busy" } })
    } finally {
      releaseBusy()
      releaseIdle()
    }
  })

  test("an idle event during the read still settles a session whose prompt is being sent", async () => {
    const store = source({ session_status: { session: { type: "busy" } } })
    const release = trackPromptInFlight("session")
    try {
      const response = deferred<State["session_status"]>()
      const snapshot = readDirectoryStatusSnapshot(store, () => response.promise)
      recordDirectoryRecoveryEvent(store, { type: "session.idle", properties: { sessionID: "session" } })
      response.resolve({})
      expect(await snapshot).toEqual({ session: { type: "idle" } })
    } finally {
      release()
    }
  })

  test("failed reads leave no event history for a later successful snapshot", async () => {
    const store = source()
    for (let index = 0; index < 100; index += 1) {
      await expect(readDirectoryStatusSnapshot(store, async () => { throw new Error("offline") })).rejects.toThrow("offline")
      recordDirectoryRecoveryEvent(store, { type: "session.status", properties: { sessionID: "session", status: { type: "busy" } } })
    }
    expect(await readDirectoryStatusSnapshot(store, async () => ({}))).toEqual({})
  })
})
