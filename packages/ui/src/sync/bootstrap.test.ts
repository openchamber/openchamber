import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test"
import { createStore } from "zustand/vanilla"
import { OpencodeApiError, opencodeClient } from "@/lib/opencode/client"
import type { FormRequest, Session } from "@/lib/opencode/model"
import { bootstrapDirectory } from "./bootstrap"
import { resetGlobalBlockingRequests, settleBlockingRequest, useGlobalBlockingRequestsStore } from "./global-blocking-requests"
import { flushPendingSessionWrites, persistSessions, readDirCache } from "./persist-cache"
import { setSessionLineageLoaders } from "./session-lineage-loader"
import { subscribeToSyncConfigChanges } from "./sync-refs"
import { INITIAL_STATE, type State } from "./types"
import { getBackgroundNetworkState, runBackgroundNetworkTask } from "../lib/background-network"
import { resetRecoverableQuestions, useRecoverableQuestionsStore } from "./recoverable-questions"
import { useGlobalSessionsStore } from "../stores/useGlobalSessionsStore"
import { useProjectsStore } from "../stores/useProjectsStore"

const deferred = <T>() => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((complete) => { resolve = complete })
  return { promise, resolve }
}

const location = spyOn(opencodeClient, "getLocation")
const config = spyOn(opencodeClient, "getConfig")
const statuses = spyOn(opencodeClient, "getActiveSessionStatuses")
const commands = spyOn(opencodeClient, "listCommands")
const mcp = spyOn(opencodeClient, "listMcpServers")
const vcs = spyOn(opencodeClient, "getVcs")
const forms = spyOn(opencodeClient, "listPendingForms")
const permissions = spyOn(opencodeClient, "listPendingPermissions")
// Optional enrichment: unstubbed, its failed read would be retried as transient.
const shells = spyOn(opencodeClient, "listRunningShells")
// `commands` and `mcp` are spied so the regression test can assert bootstrap
// never touches them; they are not part of directory initialization.
const spies = [location, config, statuses, vcs, forms, permissions]

beforeEach(() => {
  resetRecoverableQuestions()
  for (const spy of [...spies, commands, mcp, shells]) spy.mockReset()
  shells.mockImplementation(async (directory) => ({ directory, shells: [] }))
  location.mockImplementation(async (directory) => ({
    directory: directory ?? "/repo",
    project: { id: "project-a", directory: directory ?? "/repo", canonical: directory ?? "/repo" },
  }))
  config.mockResolvedValue({})
  statuses.mockResolvedValue({})
  commands.mockResolvedValue([])
  mcp.mockResolvedValue([])
  vcs.mockResolvedValue({ branch: "main" })
  forms.mockResolvedValue([])
  permissions.mockResolvedValue([])
})

afterEach(() => {
  expect(getBackgroundNetworkState().active).toBe(0)
})

const inputFor = (state: Partial<State> = {}) => {
  const store = createStore<State>(() => ({ ...INITIAL_STATE, ...state }))
  return {
    directory: "/repo", store,
    set: (patch: Partial<State>) => { store.setState(patch) },
    global: { config: {}, projects: [], path: { directory: "", worktree: "", home: "/home" } },
    loadSessions: async () => undefined,
  }
}

const form = (id: string, title = "Pick"): FormRequest => ({
  id, sessionID: "session", title, fields: [{ key: "answer", type: "boolean" }],
})

const sessionRecord = (id: string): Session => ({
  id, projectID: "project-a", directory: "/repo", title: id,
  time: { created: 1, updated: 1 }, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
})

describe("bootstrapDirectory", () => {
  test("the pending form list brings a settled id back to the cross-directory index, unless it settled during the read", async () => {
    const indexed = () => useGlobalBlockingRequestsStore.getState().bySession.get("session")?.forms.map(({ id }) => id) ?? []
    resetGlobalBlockingRequests()
    settleBlockingRequest("forms", "session", "frm_again")
    forms.mockImplementation(async () => {
      settleBlockingRequest("forms", "session", "frm_again")
      return [form("frm_again")]
    })
    await bootstrapDirectory(inputFor()).environment
    expect(indexed()).toEqual([])
    forms.mockResolvedValue([form("frm_again")])
    await bootstrapDirectory(inputFor()).environment
    expect(indexed()).toEqual(["frm_again"])
    resetGlobalBlockingRequests()
  })

  test("an older paired machine opens its sessions without importing the hub config", async () => {
    const input = { ...inputFor(), directory: "/nodes/f0f00f5875a1/repo" }
    input.global.config = { default_agent: "hub-only" }
    config.mockRejectedValue(new OpencodeApiError("config.get", "Not found", { status: 404 }))
    expect(await bootstrapDirectory(input).environment).toBe("complete")
    expect(input.store.getState().config).toEqual({})
  })
  test("a folder of another machine keeps its key; the machine's own paths in its answer become keys of that machine", async () => {
    const key = "/nodes/f0f00f5875a1/home/me/app/src"
    location.mockImplementation(async () => ({
      directory: "/home/me/app/src",
      project: { id: "project-a", directory: "/home/me/app", canonical: "/home/me/app" },
    }))
    const input = { ...inputFor(), directory: key }
    expect(await bootstrapDirectory(input).environment).toBe("complete")
    expect(input.store.getState().path).toMatchObject({ directory: key, worktree: "/nodes/f0f00f5875a1/home/me/app" })
  })

  test("announces the seeded config only after the render that started the bootstrap", async () => {
    const input = inputFor()
    input.global.config = { default_agent: "review" }
    const announced: string[] = []
    const unsubscribe = subscribeToSyncConfigChanges((directory) => { announced.push(directory) })
    try {
      const { environment } = bootstrapDirectory(input)
      expect(input.store.getState().config).toEqual({ default_agent: "review" })
      expect(announced).toEqual([])
      await Promise.resolve()
      expect(announced).toEqual(["/repo"])
      await environment
    } finally {
      unsubscribe()
    }
  })

  test("finishes session loading while the config read is unresolved", async () => {
    const blocked = deferred<void>()
    config.mockImplementation(async () => { await blocked.promise; return {} })
    const input = inputFor()
    let initialized = false
    const bootstrap = bootstrapDirectory(input)
    void bootstrap.environment.then(() => { initialized = true })
    try {
      expect(await bootstrap.sessions).toBe("complete")
      expect(initialized).toBe(false)
      expect(input.store.getState().status).toBe("partial")
    } finally {
      blocked.resolve()
      expect(await bootstrap.environment).toBe("complete")
      expect(input.store.getState().status).toBe("complete")
    }
  })

  test("keeps session-list failure separate from successful environment initialization", async () => {
    const cached = [sessionRecord("cached")]
    const input = inputFor({ session: cached })
    const bootstrap = bootstrapDirectory({ ...input, loadSessions: async () => { throw new Error("unavailable") } })
    expect(await bootstrap.sessions).toBe("failed")
    expect(await bootstrap.environment).toBe("complete")
    expect(input.store.getState().session).toBe(cached)
    expect(input.store.getState().requestCoverage).toEqual(new Set(["cached"]))
  })

  test("bootstrap coverage excludes detached children it did not list", async () => {
    const previousEntities = useGlobalSessionsStore.getState().entityById
    const previousProjects = useProjectsStore.getState().projects
    const own = sessionRecord("own")
    const detached = { ...sessionRecord("detached"), directory: "/lane", parentID: "own" }
    useProjectsStore.setState({ projects: [{ id: "project-a", path: "/repo", addedAt: 1 }] })
    useGlobalSessionsStore.setState({ entityById: new Map([["own", own], ["detached", detached]]) })
    try {
      const input = inputFor({ session: [own, detached] })
      expect(await bootstrapDirectory(input).environment).toBe("complete")
      expect(input.store.getState().requestCoverage).toEqual(new Set(["own"]))
    } finally {
      useGlobalSessionsStore.setState({ entityById: previousEntities })
      useProjectsStore.setState({ projects: previousProjects })
    }
  })

  test("a config failure cannot suppress status or pending-form recovery", async () => {
    config.mockRejectedValue(Object.assign(new Error("invalid config"), { status: 400 }))
    const pending = form("pending")
    forms.mockResolvedValue([pending])
    const input = inputFor()
    const bootstrap = bootstrapDirectory(input)
    expect(await bootstrap.sessions).toBe("complete")
    expect(await bootstrap.environment).toBe("failed")
    expect(input.store.getState().form.session).toEqual([pending])
    expect(input.store.getState().sessionStatusReady).toBe(true)
  })

  test("a failed status snapshot preserves live state and does not grant idle authority", async () => {
    const previous: State["session_status"] = { session: { type: "busy" } }
    statuses.mockResolvedValue(null)
    const input = inputFor({ session_status: previous })
    const bootstrap = bootstrapDirectory(input)
    expect(await bootstrap.sessions).toBe("complete")
    expect(await bootstrap.environment).toBe("failed")
    expect(input.store.getState().session_status).toBe(previous)
    expect(input.store.getState().sessionStatusReady).toBeUndefined()
  })

  test("keeps only the host's active sessions that this directory lists, however late the list lands", async () => {
    const own = { ...sessionRecord("own"), directory: "/repo" }
    const list = deferred<void>()
    statuses.mockResolvedValue({ own: { type: "busy" }, foreign: { type: "busy" } })
    const input = inputFor()
    const bootstrap = bootstrapDirectory({ ...input, loadSessions: () => list.promise })
    await Promise.resolve()
    expect(statuses.mock.calls).toHaveLength(0)
    input.store.setState({ session: [own] })
    list.resolve()
    expect(await bootstrap.environment).toBe("complete")
    expect(input.store.getState().session_status).toEqual({ own: { type: "busy" } })
  })

  test("a child restored from the saved list without its usage takes the record the child window loaded", async () => {
    const values = new Map<string, string>()
    const previousStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage")
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
      get length() { return values.size },
      clear: () => values.clear(),
      getItem: (key: string) => values.get(key) ?? null,
      key: (index: number) => [...values.keys()][index] ?? null,
      removeItem: (key: string) => { values.delete(key) },
      setItem: (key: string, value: string) => { values.set(key, value) },
    } satisfies Storage })
    const loaded: Session = { ...sessionRecord("child"), parentID: "parent", cost: 40, tokens: { input: 7, output: 9, reasoning: 0, cache: { read: 0, write: 0 } } }
    setSessionLineageLoaders({ children: async () => true, lineage: async () => true, directoryChildren: async () => [loaded] })
    try {
      persistSessions("/repo", [sessionRecord("parent"), loaded])
      flushPendingSessionWrites()
      const restored = readDirCache("/repo").sessions ?? []
      expect(restored.map((session) => [session.id, session.tokens])).toEqual([["parent", undefined], ["child", undefined]])
      const input = inputFor({ session: restored })

      expect(await bootstrapDirectory(input).environment).toBe("complete")
      expect(input.store.getState().session.find((session) => session.id === "child")).toBe(loaded)
    } finally {
      setSessionLineageLoaders({ children: async () => true, lineage: async () => true, directoryChildren: async () => [] })
      if (previousStorage) Object.defineProperty(globalThis, "localStorage", previousStorage)
      else Reflect.deleteProperty(globalThis, "localStorage")
    }
  })

  test("a failed session list leaves statuses unknown, since it cannot say which sessions are here", async () => {
    const previous: State["session_status"] = { running: { type: "busy" } }
    statuses.mockResolvedValue({ running: { type: "busy" } })
    const input = inputFor({ session_status: previous })
    const bootstrap = bootstrapDirectory({ ...input, loadSessions: async () => { throw new Error("unavailable") } })
    expect(await bootstrap.environment).toBe("complete")
    expect(statuses.mock.calls).toHaveLength(0)
    expect(input.store.getState().session_status).toBe(previous)
    expect(input.store.getState().sessionStatusReady).toBeUndefined()
  })

  test("optional VCS failure preserves its previous state without failing core initialization", async () => {
    vcs.mockRejectedValue(Object.assign(new Error("VCS unavailable"), { status: 400 }))
    const previous: State["vcs"] = { branch: "main" }
    const input = inputFor({ vcs: previous })
    const bootstrap = bootstrapDirectory(input)
    expect(await bootstrap.sessions).toBe("complete")
    expect(await bootstrap.environment).toBe("complete")
    expect(input.store.getState().vcs).toBe(previous)
  })

  test("never reads MCP-initializing endpoints during directory initialization", async () => {
    // Reading MCP status initializes the directory's entire stdio server
    // fleet, and listing commands enumerates MCP prompts, which touches the
    // same state. Bootstrap used to run for every known project directory, so
    // either read spawned a fleet per project at startup. MCP and command
    // surfaces fetch on demand instead.
    const input = inputFor()
    const bootstrap = bootstrapDirectory(input)
    expect(await bootstrap.sessions).toBe("complete")
    expect(await bootstrap.environment).toBe("complete")
    expect(mcp.mock.calls).toHaveLength(0)
    expect(commands.mock.calls).toHaveLength(0)
  })

  test("rejects stale work before starting either phase", async () => {
    const input = inputFor()
    const state = input.store.getState()
    let lists = 0
    const bootstrap = bootstrapDirectory({ ...input, isStale: () => true, loadSessions: async () => { lists += 1 } })
    expect(await bootstrap.sessions).toBe("stale")
    expect(await bootstrap.environment).toBe("stale")
    expect(lists).toBe(0)
    for (const spy of spies) expect(spy.mock.calls).toHaveLength(0)
    expect(input.store.getState()).toBe(state)
  })

  test("drops queued initialization reads after the directory generation changes", async () => {
    const blocked = Array.from({ length: getBackgroundNetworkState().limit }, () => deferred<void>())
    const occupied = blocked.map((task) => runBackgroundNetworkTask(() => task.promise))
    let stale = false
    const input = inputFor()
    const bootstrap = bootstrapDirectory({ ...input, isStale: () => stale })
    expect(await bootstrap.sessions).toBe("complete")
    stale = true
    const state = input.store.getState()
    for (const task of blocked) task.resolve()
    await Promise.all(occupied)
    expect(await bootstrap.environment).toBe("stale")
    for (const spy of spies) expect(spy.mock.calls).toHaveLength(0)
    expect(input.store.getState()).toBe(state)
  })

  test("an in-flight response cannot commit after its initialization is superseded", async () => {
    const response = deferred<State["config"]>()
    const started = deferred<void>()
    let stale = false
    config.mockImplementation(() => { started.resolve(); return response.promise })
    const input = inputFor()
    const bootstrap = bootstrapDirectory({ ...input, isStale: () => stale })
    await bootstrap.sessions
    await started.promise
    stale = true
    const state = input.store.getState()
    response.resolve({ instructions: ["old configuration"] })
    expect(await bootstrap.environment).toBe("stale")
    expect(input.store.getState()).toBe(state)
  })

  test("a superseded form read cannot capture questions into the next runtime", async () => {
    const response = deferred<FormRequest[]>()
    const started = deferred<void>()
    forms.mockImplementation(() => { started.resolve(); return response.promise })
    let stale = false
    const bootstrap = bootstrapDirectory({ ...inputFor(), isStale: () => stale })
    await started.promise
    stale = true
    response.resolve([{
      id: "frm_old", sessionID: "ses_old", title: "Question", fields: [{ key: "q", type: "string" }],
      metadata: { kind: "question", tool: { messageID: "msg_old", id: "tool_old" } },
    }])
    expect(await bootstrap.environment).toBe("stale")
    expect(useRecoverableQuestionsStore.getState().seen.size).toBe(0)
  })

  test("addresses directory reads explicitly and names the directory to the v2 active-status read", async () => {
    for (const directory of ["/workspace/Alpha", "C:/Users/Developer/Tree", "//Server/Share/Project", "C:/Users/Ірина/Project with spaces/100%", "C:/"]) {
      for (const spy of spies) spy.mock.calls.length = 0
      const input = { ...inputFor(), directory }
      const bootstrap = bootstrapDirectory(input)
      expect(await bootstrap.sessions).toBe("complete")
      expect(await bootstrap.environment).toBe("complete")
      for (const spy of [location, config, vcs]) expect(spy.mock.calls).toEqual([[directory]])
      for (const spy of [forms, permissions]) expect(spy.mock.calls).toEqual([[{ directories: [directory] }]])
      // The directory travels with the read; the client keeps the host's snapshot global and
      // asks a directory inside an isolated space for its own.
      expect(statuses.mock.calls).toEqual([[directory]])
      expect(input.store.getState().path.directory).toBe(directory)
    }
  })

  test("an authoritative empty form list clears old records", async () => {
    const input = inputFor({ form: { session: [form("old")] } })
    const bootstrap = bootstrapDirectory(input)
    await bootstrap.sessions
    expect(await bootstrap.environment).toBe("complete")
    expect(input.store.getState().form).toEqual({})
  })

  test("failed form recovery preserves previous forms", async () => {
    const previous = { session: [form("old")] }
    forms.mockRejectedValue(Object.assign(new Error("unavailable"), { status: 400 }))
    const input = inputFor({ form: previous })
    const bootstrap = bootstrapDirectory(input)
    await bootstrap.sessions
    expect(await bootstrap.environment).toBe("failed")
    expect(input.store.getState().form).toBe(previous)
  })

  test("retries transient form failures without replaying the session list", async () => {
    let lists = 0
    const pending = form("pending")
    forms.mockRejectedValueOnce(Object.assign(new Error("warming up"), { status: 503 })).mockResolvedValue([pending])
    const input = inputFor()
    const bootstrap = bootstrapDirectory({ ...input, loadSessions: async () => { lists += 1 } })
    expect(await bootstrap.sessions).toBe("complete")
    expect(await bootstrap.environment).toBe("complete")
    expect(forms.mock.calls).toHaveLength(2)
    expect(lists).toBe(1)
    expect(input.store.getState().form.session).toEqual([pending])
  })

  test("fetched forms replace unchanged records and retain same-session live additions", async () => {
    const old = form("form-1")
    const added = form("form-2")
    const updated = form("form-1", "Updated")
    const input = inputFor({ form: { session: [old] } })
    forms.mockImplementation(async () => {
      input.store.setState({ form: { session: [old, added] } })
      return [updated]
    })
    const bootstrap = bootstrapDirectory(input)
    await bootstrap.sessions
    expect(await bootstrap.environment).toBe("complete")
    expect(input.store.getState().form.session).toEqual([updated, added])
  })
})
