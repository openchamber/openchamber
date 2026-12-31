import { resetGlobalBlockingRequests, settleBlockingRequest, useGlobalBlockingRequestsStore } from "../global-blocking-requests"
import { describe, expect, test, afterEach, beforeEach, jest, mock } from "bun:test"
import { create, type StoreApi } from "zustand"
import type { SyncEvent, ToolTransition } from "@/lib/opencode/events"
import type { FormRequest, PermissionRequest, Session, ToolInput } from "@/lib/opencode/model"

const listPendingFormsCalls: Array<{ directories?: Array<string | null | undefined> }> = []
const listPendingPermissionsCalls: Array<{ directories?: Array<string | null | undefined> }> = []
let pendingFormsResponse: FormRequest[] = []
let pendingFormsInFlight: Promise<FormRequest[]> | undefined
let pendingPermissionsResponse: PermissionRequest[] = []
let pendingFormsShouldThrow = false
let pendingPermissionsShouldThrow = false

mock.module("@/lib/opencode/client", () => ({
  opencodeClient: {
    listPendingForms: mock(async (opts?: { directories?: Array<string | null | undefined> }) => {
      listPendingFormsCalls.push(opts ?? {})
      if (pendingFormsShouldThrow) throw new Error("form.list failed: simulated")
      return pendingFormsInFlight ?? pendingFormsResponse
    }),
    listPendingPermissions: mock(async (opts?: { directories?: Array<string | null | undefined> }) => {
      listPendingPermissionsCalls.push(opts ?? {})
      if (pendingPermissionsShouldThrow) throw new Error("permission.list failed: simulated")
      return pendingPermissionsResponse
    }),
    getDirectory: () => "/repo",
    getSession: async (id: string) => ({ id, directory: "/repo", title: id, time: { created: 1, updated: 1 } }),
    cancelForm: async () => true,
    getScopedSdkClient: () => ({}),
    setDirectory: () => undefined,
  },
}))

// The mode the mocked permission store reports for every session, and whether
// a classification provider can run the safety net.
let sessionMode = "ask"
const safetyNetAvailable = true

mock.module("@/stores/useRoutingStore", () => ({
  useRoutingStore: {
    getState: () => ({ available: true, jevAvailable: safetyNetAvailable, releasePermission: () => undefined }),
  },
  selectSafetyNetAvailable: (state: { available: boolean; jevAvailable: boolean }) => state.available && state.jevAvailable,
}))

mock.module("@/stores/permissionStore", () => ({
  usePermissionStore: {
    getState: () => ({
      getSessionMode: () => sessionMode,
    }),
  },
}))

const agentCompletions: Array<Record<string, unknown>> = []

mock.module("@/contexts/runtimeAPIRegistry", () => ({
  getRegisteredRuntimeAPIs: () => ({
    notifications: {
      notifyAgentCompletion: async (payload: Record<string, unknown>) => {
        agentCompletions.push(payload)
      },
    },
  }),
}))

mock.module("@/stores/useConfigStore", () => ({
  markConfigCatalogStale: () => undefined,
  invalidateConfigCatalogsForReload: () => undefined,
  selectCatalogLoadedForDirectory: () => false,
  selectConfigAgentsForDirectory: () => [],
  invalidateConfigAgentsLoad: () => undefined,
  useConfigStore: {
    getState: () => ({ isConnected: true, hasEverConnected: true }),
    setState: () => undefined,
  },
}))

mock.module("sonner", () => ({
  toast: {
    dismiss: () => undefined,
    error: () => undefined,
    info: () => undefined,
    success: () => undefined,
  },
}))

const infoToasts: Array<{ title: string; id?: string }> = []
const infoToastDescriptions: Array<string | undefined> = []

mock.module("@/components/ui", () => ({
  toast: {
    info: (title: string, options?: { id?: string; description?: string }) => {
      infoToasts.push({ title, id: options?.id })
      infoToastDescriptions.push(options?.description)
    },
    error: () => undefined,
    success: () => undefined,
    dismiss: () => undefined,
  },
}))

import { INITIAL_STATE, type State } from "../types"
import { ChildStoreManager, type DirectoryStore } from "../child-store"
import {
  applyRecoverableQuestionEvents,
  DEFERRED_QUESTION_NOTE,
  deriveRecoveredQuestions,
  noteLocalFormCancelled,
  noteLocalFormReplied,
  noteQuestionFormSnapshot,
  resetRecoverableQuestions,
  submitRecoveredAnswer,
  useRecoverableQuestionsStore,
} from "../recoverable-questions"
import { cancelForm, deferQuestionsAfterSend, setActionRefs } from "../session-actions"
import { recordDirectoryRecoveryEvent } from "../directory-recovery-snapshots"
import { getRuntimeKey } from "@/lib/runtime-switch"
import { sessionEvents } from "@/lib/sessionEvents"
import { subscribeFileTreeChanges, type FileTreeChange } from "@/lib/fileTreeChanges"
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import { useProjectsStore } from "@/stores/useProjectsStore"
const {
  createEventRoutingIndex,
  handleEvent,
  resyncBlockingRequestsForActiveDirectory,
  resyncBlockingRequestsForDirectory,
  setActiveSession,
} = await import("../sync-context")
const { resyncDetachedChildRequests } = await import("../blocking-request-recovery")

function buildForm(overrides: Partial<FormRequest> = {}): FormRequest {
  return {
    id: "frm_1",
    sessionID: "ses_a",
    title: "Continue?",
    fields: [],
    ...overrides,
  } as FormRequest
}

function buildPermission(overrides: Partial<PermissionRequest> = {}): PermissionRequest {
  return {
    id: "perm_1",
    sessionID: "ses_a",
    action: "bash",
    resources: [],
    metadata: {},
    ...overrides,
  } as PermissionRequest
}

function createDirectoryStore(initial: Partial<State>): StoreApi<DirectoryStore> {
  return create<DirectoryStore>()((set) => ({
    ...INITIAL_STATE,
    ...initial,
    session: initial.session ?? [{ id: "ses_a", title: "ses_a", time: { created: 1, updated: 1 } } as State["session"][number]],
    patch: (partial) => set(partial),
    replace: (next) => set(next),
  }))
}

describe("resyncBlockingRequestsForDirectory", () => {
  beforeEach(() => {
    listPendingFormsCalls.length = 0
    listPendingPermissionsCalls.length = 0
    pendingFormsResponse = []
    pendingFormsInFlight = undefined
    pendingPermissionsResponse = []
    pendingFormsShouldThrow = false
    pendingPermissionsShouldThrow = false
    resetRecoverableQuestions()
    setActiveSession("", "")
  })

  test("a re-read brings a settled id back to the cross-directory index, unless it settled during the read", async () => {
    const indexed = () => useGlobalBlockingRequestsStore.getState().bySession.get("ses_a")?.forms.map(({ id }) => id) ?? []
    resetGlobalBlockingRequests()
    settleBlockingRequest("forms", "ses_a", buildForm().id)
    let answer!: (forms: FormRequest[]) => void
    pendingFormsInFlight = new Promise((resolve) => { answer = resolve })
    const reading = resyncBlockingRequestsForDirectory("/repo", createDirectoryStore({}))
    settleBlockingRequest("forms", "ses_a", buildForm().id)
    answer([buildForm()])
    await reading
    expect(indexed()).toEqual([])
    pendingFormsInFlight = undefined
    pendingFormsResponse = [buildForm()]
    await resyncBlockingRequestsForDirectory("/repo", createDirectoryStore({}))
    expect(indexed()).toEqual([buildForm().id])
    resetGlobalBlockingRequests()
  })

  test("calls listPendingForms and listPendingPermissions exactly once for the directory", async () => {
    const store = createDirectoryStore({})
    pendingFormsResponse = [buildForm()]
    pendingPermissionsResponse = [buildPermission()]

    await resyncBlockingRequestsForDirectory("/repo", store)

    expect(listPendingFormsCalls).toHaveLength(1)
    expect(listPendingFormsCalls[0]).toEqual({ directories: ["/repo"] })
    expect(listPendingPermissionsCalls).toHaveLength(1)
    expect(listPendingPermissionsCalls[0]).toEqual({ directories: ["/repo"] })
  })

  test("resume recovery refreshes blocking requests only for the active materialized directory", async () => {
    const childStores = new ChildStoreManager()
    childStores.ensureChild("/resume-active", { bootstrap: false }).setState({
      session: [{ id: "ses_a", title: "ses_a", time: { created: 1, updated: 1 } } as State["session"][number]],
    })
    childStores.ensureChild("/resume-inactive", { bootstrap: false }).setState({
      session: [{ id: "ses_b", title: "ses_b", time: { created: 1, updated: 1 } } as State["session"][number]],
    })
    pendingFormsResponse = [buildForm()]

    await resyncBlockingRequestsForActiveDirectory("/resume-active", childStores)

    expect(listPendingFormsCalls).toEqual([{ directories: ["/resume-active"] }])
    expect(listPendingPermissionsCalls).toEqual([{ directories: ["/resume-active"] }])
    expect(childStores.getChild("/resume-active")?.getState().form.ses_a?.[0]?.id).toBe("frm_1")
    expect(childStores.getChild("/resume-inactive")?.getState().form.ses_b).toBe(undefined)
  })

  test("resume recovery does not materialize or fetch an unopened directory", async () => {
    const childStores = new ChildStoreManager()

    await resyncBlockingRequestsForActiveDirectory("/unopened", childStores)

    expect(childStores.getChild("/unopened")).toBe(undefined)
    expect(listPendingFormsCalls).toHaveLength(0)
    expect(listPendingPermissionsCalls).toHaveLength(0)
  })

  test("merges newly fetched forms/permissions into the directory store", async () => {
    const store = createDirectoryStore({})
    pendingFormsResponse = [buildForm()]
    pendingPermissionsResponse = [buildPermission()]

    await resyncBlockingRequestsForDirectory("/repo", store)

    expect(store.getState().form["ses_a"]).toHaveLength(1)
    expect(store.getState().form["ses_a"]?.[0]?.id).toBe("frm_1")
    expect(store.getState().permission["ses_a"]).toHaveLength(1)
    expect(store.getState().permission["ses_a"]?.[0]?.id).toBe("perm_1")
  })

  test("preserves an in-flight SSE-delivered form whose signature changed during the fetch", async () => {
    const store = createDirectoryStore({
      form: { ses_a: [{ ...buildForm(), id: "frm_initial" }] },
    })
    pendingFormsResponse = []

    const promise = resyncBlockingRequestsForDirectory("/repo", store)
    store.setState({
      form: { ses_a: [{ ...buildForm(), id: "frm_sse_arrived" }] },
    })
    await promise

    expect(store.getState().form["ses_a"]).toHaveLength(1)
    expect(store.getState().form["ses_a"]?.[0]?.id).toBe("frm_sse_arrived")
  })

  test("clears stale entries when API returns no pending requests and signature unchanged", async () => {
    const store = createDirectoryStore({
      form: { ses_a: [{ ...buildForm(), id: "frm_stale" }] },
    })
    pendingFormsResponse = []
    pendingPermissionsResponse = []

    await resyncBlockingRequestsForDirectory("/repo", store)

    expect(store.getState().form["ses_a"]).toEqual(undefined)
  })

  test("does not put back a form cancelled after the list resolved but before recovery applied it", async () => {
    const form = buildForm({ id: "frm_cancelled" })
    // Deliver the cancel at every microtask depth after the stale list resolves,
    // so it lands in each gap between the read and the store update.
    for (let depth = 0; depth < 12; depth += 1) {
      const store = createDirectoryStore({ form: { ses_a: [form] } })
      let releaseStaleList: (forms: FormRequest[]) => void = () => { throw new Error("Promise not initialized") }
      pendingFormsInFlight = new Promise((resolve) => { releaseStaleList = resolve })
      const recovery = resyncBlockingRequestsForDirectory("/repo", store)
      releaseStaleList([form])
      const cancel = (async () => {
        for (let tick = 0; tick < depth; tick += 1) await Promise.resolve()
        store.setState({ form: {} })
        noteLocalFormCancelled(form.sessionID, form.id)
      })()
      await Promise.all([recovery, cancel])

      expect({ depth, forms: store.getState().form.ses_a }).toEqual({ depth, forms: undefined })
    }
  })

  test("keeps a pending form whose ID matches a question dismissed in another session", async () => {
    const dismissed = buildForm({ metadata: { kind: "question", tool: { messageID: "msg_1", id: "tool_1" } } })
    const pending = buildForm({ sessionID: "ses_b" })
    noteQuestionFormSnapshot("/elsewhere", [dismissed])
    noteLocalFormCancelled(dismissed.sessionID, dismissed.id)
    const store = createDirectoryStore({ form: { ses_b: [pending] } })
    pendingFormsResponse = [pending]

    await resyncBlockingRequestsForDirectory("/repo", store)

    expect(store.getState().form.ses_b).toEqual([pending])
  })

  test("keeps a question answerable after a stale form list arrives following deferral", async () => {
    const question = buildForm({ metadata: { kind: "question", tool: { messageID: "msg_1", id: "tool_1" } } })
    const childStores = new ChildStoreManager()
    const store = childStores.ensureChild("/repo", { bootstrap: false })
    store.setState({
      session: createDirectoryStore({}).getState().session,
      form: { ses_a: [question] },
    })
    setActionRefs(childStores, () => "/repo")
    noteQuestionFormSnapshot("/repo", [question])

    let releaseStaleList: (forms: FormRequest[]) => void = () => { throw new Error("Promise not initialized") }
    pendingFormsInFlight = new Promise((resolve) => { releaseStaleList = resolve })
    const recovery = resyncBlockingRequestsForDirectory("/repo", store)
    expect(listPendingFormsCalls).toHaveLength(1)

    await deferQuestionsAfterSend([question], { route: "prompt", sessionId: "ses_a" })
    expect(store.getState().form.ses_a).toBeUndefined()
    applyRecoverableQuestionEvents("/repo", [{
      type: "message.tool.transition",
      properties: {
        sessionID: "ses_a", messageID: "msg_1", partID: "tool_1",
        transition: { kind: "failed", error: DEFERRED_QUESTION_NOTE, executed: false, end: 2 },
      },
    }])
    releaseStaleList([question])
    expect((await recovery).succeeded).toBe(true)

    expect(store.getState().form.ses_a).toBeUndefined()
    const [recovered] = deriveRecoveredQuestions(store.getState(), useRecoverableQuestionsStore.getState(), new Set(["ses_a"]))
    expect(recovered).toMatchObject({ form: question, evidence: "deferred-on-send" })
    const sendAnswer = mock(async () => {})
    await submitRecoveredAnswer(recovered.form.sessionID, recovered.form.id, sendAnswer)
    expect(sendAnswer).toHaveBeenCalledTimes(1)
  })

  test("does not put back a dismissed form that newer questions pushed out of the recovery history", async () => {
    const question = buildForm({ id: "frm_old", metadata: { kind: "question", tool: { messageID: "msg_1", id: "tool_1" } } })
    const childStores = new ChildStoreManager()
    const store = childStores.ensureChild("/repo", { bootstrap: false })
    store.setState({
      session: createDirectoryStore({}).getState().session,
      form: { ses_a: [question] },
    })
    setActionRefs(childStores, () => "/repo")
    noteQuestionFormSnapshot("/repo", [question])
    noteQuestionFormSnapshot("/repo", Array.from({ length: 100 }, (_, index) => buildForm({
      id: `frm_newer_${index}`,
      sessionID: "ses_elsewhere",
      metadata: { kind: "question", tool: { messageID: `msg_newer_${index}`, id: `tool_newer_${index}` } },
    })))
    expect(useRecoverableQuestionsStore.getState().seen.has(question.id)).toBe(false)

    let releaseStaleList: (forms: FormRequest[]) => void = () => { throw new Error("Promise not initialized") }
    pendingFormsInFlight = new Promise((resolve) => { releaseStaleList = resolve })
    const recovery = resyncBlockingRequestsForDirectory("/repo", store)
    expect(listPendingFormsCalls).toHaveLength(1)

    await cancelForm("ses_a", question.id)
    expect(store.getState().form.ses_a).toBeUndefined()
    releaseStaleList([question])
    expect((await recovery).succeeded).toBe(true)

    expect(store.getState().form.ses_a).toBeUndefined()
  })

  test("ignores forms for sessions the directory does not know about", async () => {
    const store = createDirectoryStore({})
    pendingFormsResponse = [{ ...buildForm(), sessionID: "ses_unknown" }]

    await resyncBlockingRequestsForDirectory("/repo", store)

    expect(store.getState().form["ses_unknown"]).toEqual(undefined)
  })

  test("returns early without fetching when no candidate sessions are known", async () => {
    const store = createDirectoryStore({ session: [] })
    await resyncBlockingRequestsForDirectory("/repo", store)
    expect(listPendingFormsCalls).toHaveLength(0)
    expect(listPendingPermissionsCalls).toHaveLength(0)
  })

  test("recovers an explicit session candidate before directory bootstrap materializes it", async () => {
    const store = createDirectoryStore({ session: [] })
    pendingFormsResponse = [buildForm()]

    await resyncBlockingRequestsForDirectory("/repo", store, ["ses_a"], { includePermissions: false })

    expect(listPendingFormsCalls).toEqual([{ directories: ["/repo"] }])
    expect(listPendingPermissionsCalls).toHaveLength(0)
    expect(store.getState().form.ses_a?.[0]?.id).toBe("frm_1")
  })

  test("limits explicit form-only recovery to the requested session", async () => {
    const store = createDirectoryStore({
      session: [
        { id: "ses_a", title: "ses_a", time: { created: 1, updated: 1 } },
        { id: "ses_b", title: "ses_b", time: { created: 1, updated: 1 } },
      ] as State["session"],
    })
    pendingFormsResponse = [
      buildForm(),
      buildForm({ id: "frm_b", sessionID: "ses_b" }),
    ]

    await resyncBlockingRequestsForDirectory("/repo", store, ["ses_a"], { includePermissions: false })

    expect(store.getState().form.ses_a?.[0]?.id).toBe("frm_1")
    expect(store.getState().form.ses_b).toBe(undefined)
    expect(listPendingPermissionsCalls).toHaveLength(0)
  })

  // Regression: prior to the fix, listPendingForms silently returned [] on
  // fetch failure, indistinguishable from a successful empty server response.
  // The resync then walked the candidate set and deleted any form that
  // wasn't in the (empty) result — wiping legitimate in-flight prompts on a
  // transient network blip. The client method now throws on failure and the
  // outer try/catch preserves existing state.
  test("preserves existing forms when listPendingForms throws (transient fetch failure)", async () => {
    const store = createDirectoryStore({
      form: { ses_a: [{ ...buildForm(), id: "frm_in_flight" }] },
    })
    pendingFormsShouldThrow = true

    await resyncBlockingRequestsForDirectory("/repo", store)

    expect(store.getState().form["ses_a"]).toHaveLength(1)
    expect(store.getState().form["ses_a"]?.[0]?.id).toBe("frm_in_flight")
  })

  test("preserves existing permissions when listPendingPermissions throws (transient fetch failure)", async () => {
    const store = createDirectoryStore({
      permission: { ses_a: [{ ...buildPermission(), id: "perm_in_flight" }] },
    })
    pendingPermissionsShouldThrow = true

    await resyncBlockingRequestsForDirectory("/repo", store)

    expect(store.getState().permission["ses_a"]).toHaveLength(1)
    expect(store.getState().permission["ses_a"]?.[0]?.id).toBe("perm_in_flight")
  })

  test("permission fetch failure does not block form resync (and vice versa)", async () => {
    const store = createDirectoryStore({})
    pendingFormsResponse = [buildForm()]
    pendingPermissionsShouldThrow = true

    await resyncBlockingRequestsForDirectory("/repo", store)

    // Form block ran successfully despite permission block failing.
    expect(store.getState().form["ses_a"]).toHaveLength(1)
    expect(store.getState().form["ses_a"]?.[0]?.id).toBe("frm_1")
    expect(listPendingPermissionsCalls).toHaveLength(1)
  })

  describe("detached children", () => {
    const previousEntities = useGlobalSessionsStore.getState().entityById
    const previousProjects = useProjectsStore.getState().projects
    const record = (id: string, directory: string, parentID?: string): Session => ({
      id, directory, parentID, projectID: "project-a", title: id, time: { created: 1, updated: 1 },
      cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    })
    const child = record("ses_child", "/lane", "ses_a")
    const idleChild = record("ses_idle", "/idle-lane", "ses_a")

    beforeEach(() => {
      useProjectsStore.setState({ projects: [{ id: "project-a", path: "/repo", addedAt: 1 }] })
      useGlobalSessionsStore.setState({ entityById: new Map([
        ["ses_a", record("ses_a", "/repo")],
        [child.id, child],
        [idleChild.id, idleChild],
      ]) })
    })

    afterEach(() => {
      useGlobalSessionsStore.setState({ entityById: previousEntities })
      useProjectsStore.setState({ projects: previousProjects })
      resetGlobalBlockingRequests()
    })

    test("does not report an inactive detached candidate as listed", async () => {
      const result = await resyncBlockingRequestsForDirectory("/repo", createDirectoryStore({}), ["ses_child"])
      expect(result.succeeded).toBe(true)
      expect(result.listedIds.has("ses_child")).toBe(false)
      expect(listPendingFormsCalls).toHaveLength(0)
      expect(listPendingPermissionsCalls).toHaveLength(0)
    })

    test("does not report a detached candidate as listed when its folder listing fails", async () => {
      pendingPermissionsShouldThrow = true
      const result = await resyncBlockingRequestsForDirectory("/repo", createDirectoryStore({}), ["ses_child"], { activeSessionIds: new Set(["ses_child"]) })
      expect(result.succeeded).toBe(true)
      expect(result.listedIds.has("ses_child")).toBe(false)
      expect(listPendingPermissionsCalls).toEqual([{ directories: ["/lane"] }])
    })

    test("keeps a detached child's form that settled during the read out of the index, and adds a new one", async () => {
      const answered = buildForm({ sessionID: child.id })
      const asked = buildForm({ sessionID: child.id, id: "frm_new" })
      let answer!: (forms: FormRequest[]) => void
      pendingFormsInFlight = new Promise((resolve) => { answer = resolve })
      const reading = resyncBlockingRequestsForDirectory("/repo", createDirectoryStore({}), [child.id], { activeSessionIds: new Set([child.id]) })
      settleBlockingRequest("forms", child.id, answered.id)
      answer([answered, asked])
      await reading

      expect(listPendingFormsCalls).toEqual([{ directories: ["/lane"] }])
      expect(useGlobalBlockingRequestsStore.getState().bySession.get(child.id)?.forms.map(({ id }) => id)).toEqual([asked.id])
    })

    test("a detached child's re-read leaves its store and the index with the same waiting forms", async () => {
      const [reposted, answered, asked] = ["frm_reposted", "frm_answered", "frm_asked"].map((id) => buildForm({ sessionID: child.id, id }))
      const store = createDirectoryStore({})
      let answer!: (forms: FormRequest[]) => void
      pendingFormsInFlight = new Promise((resolve) => { answer = resolve })
      settleBlockingRequest("forms", child.id, reposted.id)
      const reading = resyncBlockingRequestsForDirectory("/repo", store, [child.id], { activeSessionIds: new Set([child.id]) })
      for (const form of [asked, answered]) recordDirectoryRecoveryEvent(store, { type: "form.created", properties: { form } })
      settleBlockingRequest("forms", child.id, answered.id)
      noteLocalFormReplied(child.id, answered.id)
      answer([reposted, answered])
      await reading

      const waiting = [asked.id, reposted.id]
      expect(store.getState().form[child.id]?.map(({ id }) => id)).toEqual(waiting)
      expect(useGlobalBlockingRequestsStore.getState().bySession.get(child.id)?.forms.map(({ id }) => id).sort()).toEqual(waiting)
    })

    test("covers only the detached child whose requests were listed", async () => {
      const request = buildPermission({ sessionID: child.id })
      pendingPermissionsResponse = [request]
      const store = createDirectoryStore({
        session: [record("ses_a", "/repo"), child, idleChild],
        session_status: { ses_child: { type: "busy" } },
        requestCoverage: new Set(["ses_a"]),
      })

      await resyncDetachedChildRequests("/repo", store)

      expect(listPendingPermissionsCalls).toEqual([{ directories: ["/lane"] }])
      expect(store.getState().permission.ses_child).toEqual([request])
      expect(store.getState().requestCoverage).toEqual(new Set(["ses_a", "ses_child"]))
    })
  })

  test("refreshes Git once when a mutating tool settles, from a snapshot or a live transition", () => {
    const childStores = new ChildStoreManager()
    const store = childStores.ensureChild("/repo", { bootstrap: false })
    const routingIndex = createEventRoutingIndex()
    const refreshes: Array<{ directory: string; paths?: string[] }> = []
    const unsubscribe = sessionEvents.onGitRefreshHint((hint) => refreshes.push(hint))
    const toolState = (status: "pending" | "running" | "completed") => {
      if (status === "pending") return { status, input: {}, raw: "" }
      if (status === "running") return { status, input: {}, time: { start: 1 } }
      return { status, input: {}, output: "", metadata: {}, time: { start: 1, end: 2 } }
    }
    // SAFETY: this fixture supplies the sync event discriminator and the tool
    // part identity, tool name, and state fields consumed by the reducer.
    const partEvent = (partID: string, tool: string, status: "pending" | "running" | "completed") => ({
      type: "message.part.updated",
      properties: {
        sessionID: "ses_a",
        part: {
          id: partID,
          callID: partID,
          messageID: "msg_assistant",
          sessionID: "ses_a",
          type: "tool",
          tool,
          state: toolState(status),
        },
      },
    }) as SyncEvent
    // SAFETY: same fixture contract for the live v2 transition frame.
    const transitionEvent = (partID: string, transition: ToolTransition) => ({
      type: "message.tool.transition",
      properties: { sessionID: "ses_a", messageID: "msg_assistant", partID, transition },
    }) as SyncEvent
    const send = (event: SyncEvent) => handleEvent("/repo", event, childStores, routingIndex, getRuntimeKey())
    // Tool refreshes are delivered once their coalescing window ends.
    const settle = () => jest.advanceTimersByTime(250)

    jest.useFakeTimers()
    try {
      // Snapshot path: a completed `patch` refreshes once, a repeat and a read do not.
      send(partEvent("prt_patch", "patch", "pending"))
      send(partEvent("prt_patch", "patch", "completed"))
      send(partEvent("prt_patch", "patch", "completed"))
      send(partEvent("prt_read", "read", "completed"))
      settle()
      expect(refreshes).toEqual([{ directory: "/repo" }])

      // Live path: OpenCode v2 settles a running shell call through a transition.
      send(partEvent("prt_shell", "shell", "running"))
      send(transitionEvent("prt_shell", { kind: "success", executed: true, output: "", native: { exit: 7 }, end: 2 }))
      expect(store.getState().part.msg_assistant?.find((part) => part.id === "prt_shell")).toMatchObject({
        native: { exit: 7 }, state: { status: "completed" },
      })
      settle()
      expect(refreshes).toHaveLength(2)

      // A failed edit may still have written the file.
      send(partEvent("prt_edit", "edit", "running"))
      send(transitionEvent("prt_edit", { kind: "failed", executed: true, error: "boom", end: 2 }))
      settle()
      expect(refreshes).toHaveLength(3)
    } finally {
      unsubscribe()
      sessionEvents.cancelPendingGitRefreshes()
      jest.useRealTimers()
      childStores.disposeAll()
    }
  })

  test("file trees hear a write at once and a shell call when its step ends", () => {
    const childStores = new ChildStoreManager()
    childStores.ensureChild("/repo", { bootstrap: false })
    const routingIndex = createEventRoutingIndex()
    const changes: FileTreeChange[] = []
    const unsubscribe = subscribeFileTreeChanges((change) => changes.push(change))
    const send = (event: SyncEvent) => handleEvent("/repo", event, childStores, routingIndex, getRuntimeKey())
    const running = (partID: string, tool: string, input: ToolInput): SyncEvent => ({
      type: "message.part.updated",
      properties: {
        sessionID: "ses_tree",
        part: { id: partID, callID: partID, messageID: "msg_tree", sessionID: "ses_tree", type: "tool", tool, state: { status: "running", input, time: { start: 1 } } },
      },
    })
    const succeed = (partID: string): SyncEvent => ({
      type: "message.tool.transition",
      properties: { sessionID: "ses_tree", messageID: "msg_tree", partID, transition: { kind: "success", executed: true, output: "", end: 2 } },
    })
    const stepEnded = (files: string[]): SyncEvent => ({
      type: "message.patched",
      properties: {
        sessionID: "ses_tree",
        messageID: "msg_tree",
        patch: { time: { completed: 3 }, finish: "tool-calls", snapshot: { end: "snap", files } },
      },
    })

    try {
      send(running("prt_write", "write", { path: "src/new.ts" }))
      send(succeed("prt_write"))
      expect(changes).toEqual([{ directory: "/repo", paths: ["/repo/src/new.ts"] }])

      // A read-only command: its step's snapshot saw no change.
      send(running("prt_ls", "shell", { command: "ls" }))
      send(succeed("prt_ls"))
      send(stepEnded([]))
      expect(changes).toHaveLength(1)

      // A command that wrote files: one unknown change when the step ends.
      send(running("prt_mkdir", "shell", { command: "mkdir out" }))
      send(succeed("prt_mkdir"))
      expect(changes).toHaveLength(1)
      send(stepEnded(["out/a.txt"]))
      expect(changes).toEqual([{ directory: "/repo", paths: ["/repo/src/new.ts"] }, { directory: "/repo" }])
    } finally {
      unsubscribe()
      childStores.disposeAll()
    }
  })

  test("a compaction summary delta publishes a new message slice", () => {
    const childStores = new ChildStoreManager()
    const store = childStores.ensureChild("/repo", { bootstrap: false })
    const routingIndex = createEventRoutingIndex()
    const send = (event: SyncEvent) => handleEvent("/repo", event, childStores, routingIndex, getRuntimeKey())

    try {
      send({
        type: "message.updated",
        properties: {
          info: { id: "msg_compact", sessionID: "ses_compact", role: "compaction", time: { created: 1 }, status: "running", reason: "auto", summary: "" },
        },
      })
      const before = store.getState().message
      send({ type: "message.compaction.delta", properties: { sessionID: "ses_compact", delta: "Summary so far" } })
      const after = store.getState().message

      // Subscribers only re-render on a new reference; an in-place write is invisible.
      expect(after).not.toBe(before)
      expect(before.ses_compact?.[0]).toMatchObject({ summary: "" })
      expect(after.ses_compact?.[0]).toMatchObject({ summary: "Summary so far" })
    } finally {
      childStores.disposeAll()
    }
  })
})

// OpenChamber's server publishes these two frames on the same stream as
// OpenCode's events. They address the app, not a directory, so they must be
// consumed before any directory routing happens.
describe("OpenChamber-native frames", () => {
  beforeEach(() => {
    infoToasts.length = 0
    agentCompletions.length = 0
    Object.defineProperty(globalThis, "document", {
      value: { visibilityState: "visible", hasFocus: () => true },
      configurable: true,
    })
  })

  afterEach(() => {
    Reflect.deleteProperty(globalThis, "document")
  })

  for (const kind of ["opencode-restart-interrupted", "opencode-restart-resuming"]) {
    test(`raises the ${kind} toast and dispatches the agent-completion notification`, () => {
      const childStores = new ChildStoreManager()
      const routingIndex = createEventRoutingIndex()
      const event: SyncEvent = {
        type: "openchamber.notification",
        properties: {
          kind,
          sessionId: "ses_a",
          directory: "/repo",
          title: "Agent finished",
          body: "The turn completed",
          tag: "ses_a",
        },
      }

      try {
        handleEvent("global", event, childStores, routingIndex, getRuntimeKey())

        expect(infoToasts.map((entry) => entry.id)).toEqual(["opencode-restart-interrupted"])
        expect(infoToastDescriptions.at(-1)).toBe(kind === "opencode-restart-resuming"
          ? "OpenCode restarted while a response was still running. The chat will resume automatically; send a message if it does not."
          : "OpenCode restarted while a response was still running. Send a message to continue.")
        expect(agentCompletions).toHaveLength(1)
        expect(agentCompletions[0]).toMatchObject({
          title: "Agent finished",
          body: "The turn completed",
          tag: "ses_a",
          kind,
          sessionId: "ses_a",
          directory: "/repo",
          runtimeKey: getRuntimeKey(),
          requireHidden: false,
        })
        // A global frame must not materialize a directory store on its way through.
        expect(childStores.children.size).toBe(0)
      } finally {
        childStores.disposeAll()
      }
    })
  }

  test("raises an in-app toast for plugin notifications", () => {
    const childStores = new ChildStoreManager()
    const routingIndex = createEventRoutingIndex()
    const event: SyncEvent = {
      type: "openchamber.notification",
      properties: {
        kind: "plugin",
        title: "Build done",
        body: "Ready to review",
        tag: "plugin-build-done",
        requireHidden: true,
        showWhenFocused: true,
      },
    }

    try {
      handleEvent("global", event, childStores, routingIndex, getRuntimeKey())

      expect(infoToasts).toEqual([{ title: "Build done", id: "plugin-build-done" }])
      expect(agentCompletions[0]).toMatchObject({
        title: "Build done",
        body: "Ready to review",
        tag: "plugin-build-done",
        kind: "plugin",
        runtimeKey: getRuntimeKey(),
        requireHidden: true,
      })
      expect(childStores.children.size).toBe(0)
    } finally {
      childStores.disposeAll()
    }
  })
})

// OpenCode's permission hook settles Safety and Auto before a request exists, so every
// request that reaches the client waits for the user: shown, announced and counted at once.
describe("permission.asked in every permission mode", () => {
  const asked = (id: string): SyncEvent => ({ type: "permission.asked", properties: buildPermission({ id }) })

  const withDirectory = (
    options: { store: boolean },
    run: (send: (event: SyncEvent) => void, storedIds: () => string[] | undefined) => void,
  ) => {
    const childStores = new ChildStoreManager()
    if (options.store) childStores.ensureChild("/repo", { bootstrap: false })
    const routingIndex = createEventRoutingIndex()
    try {
      run(
        (event) => handleEvent("/repo", event, childStores, routingIndex, getRuntimeKey()),
        () => childStores.getChild("/repo")?.getState().permission.ses_a?.map((entry) => entry.id),
      )
    } finally {
      childStores.disposeAll()
    }
  }

  afterEach(() => {
    sessionMode = "ask"
  })

  test("shows, announces and counts the request in ask, safety and auto alike", () => {
    const indexed = (id: string) => useGlobalBlockingRequestsStore.getState().bySession.get("ses_a")?.permissions.some((entry) => entry.id === id) ?? false
    for (const mode of ["ask", "safety", "auto"]) {
      for (const store of [true, false]) {
        sessionMode = mode
        infoToasts.length = 0
        resetGlobalBlockingRequests()
        const id = `perm_${mode}_${store}`
        withDirectory({ store }, (send, storedIds) => {
          send(asked(id))
          if (store) expect(storedIds()).toEqual([id])
          expect(infoToasts).toHaveLength(1)
          expect(indexed(id)).toBe(true)
        })
      }
    }
    resetGlobalBlockingRequests()
  })
})
