import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test"
import { opencodeClient } from "@/lib/opencode/client"
import type { Model, ModelRef, Provider, Session } from "@/lib/opencode/model"
import { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } from "@/lib/runtime-switch"
import { useConfigStore } from "@/stores/useConfigStore"
import { ChildStoreManager } from "./child-store"
import { setActionRefs, setOptimisticRefs } from "./session-actions"
import { resolveSendSelection } from "./session-selection"
import { routeMessage } from "./session-ui-store"
import { setSyncRefs } from "./sync-refs"

const DIRECTORY = "/repo/agent selection"
const SESSION_ID = "ses_agent_selection"
const MODEL = { providerID: "provider", id: "model" }
const OTHER_MODEL = { providerID: "provider", id: "other-model" }
const RECORDED_MODEL = { providerID: "disabled", id: "recorded" }
const BUILT_IN_MODEL = { providerID: "opencode", id: "big-pickle" }
const session: Session = {
  id: SESSION_ID,
  projectID: "project",
  directory: DIRECTORY,
  title: "Agent selection",
  agent: "build",
  model: MODEL,
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
}
const originalRuntime = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() }
const requests: Array<{ path: string; directory: string | null }> = []
let manager: ChildStoreManager
let restoreFetch = () => {}
let serverAgent: string
let serverModel: Session["model"]
let respond: (path: string) => Response | Promise<Response>
const serverResponse = () => Response.json({ data: { ...session, agent: serverAgent, model: serverModel, location: { directory: DIRECTORY } } })
const selectAgent = (agent?: string) => resolveSendSelection(SESSION_ID, DIRECTORY, {
  providerID: MODEL.providerID,
  modelID: MODEL.id,
  agent,
})

beforeEach(() => {
  requests.length = 0
  serverAgent = "plan"
  serverModel = MODEL
  respond = serverResponse
  switchRuntimeEndpoint({ apiBaseUrl: "http://agent-selection.test", runtimeKey: "agent-selection" })
  opencodeClient.reconnectToRuntimeBaseUrl()
  manager = new ChildStoreManager()
  manager.ensureChild(DIRECTORY, { bootstrap: false }).setState({ session: [session] })
  setSyncRefs(opencodeClient.getScopedSdkClient(DIRECTORY), manager, DIRECTORY)
  const transport = spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.pathname === "/auth/url-token") return new Response(null, { status: 404 })
    requests.push({ path: url.pathname, directory: new Headers(init?.headers).get("x-opencode-directory") })
    return respond(url.pathname)
  })
  restoreFetch = () => transport.mockRestore()
})

afterEach(() => {
  restoreFetch()
  manager.disposeAll()
  setSyncRefs(opencodeClient.getSdkClient(), new ChildStoreManager(), "")
  switchRuntimeEndpoint(originalRuntime)
  opencodeClient.reconnectToRuntimeBaseUrl()
})

describe("send agent selection", () => {
  test("a stale Build cache cannot suppress a switch from the server's Plan agent (#6035)", async () => {
    const selection = await selectAgent("build")

    expect(selection.agent).toBe("build")
    expect(selection.model).toBeUndefined()
    expect(requests).toEqual([{ path: `/api/session/${SESSION_ID}`, directory: encodeURIComponent(DIRECTORY) }])
  })

  test("[issue-7550] an agent the queue only captured stays off a session that runs another", async () => {
    const selection = await resolveSendSelection(SESSION_ID, DIRECTORY, {
      providerID: MODEL.providerID, modelID: MODEL.id, agent: "build", keepSessionAgent: true,
    })

    expect(selection.agent).toBeUndefined()
  })

  test("the server's matching agent skips a switch even when the cache disagrees", async () => {
    serverAgent = "build"
    manager.getChild(DIRECTORY)?.setState({ session: [{ ...session, agent: "plan" }] })

    expect((await selectAgent("build")).agent).toBeUndefined()
    expect(requests).toHaveLength(1)
  })

  test("a session absent from the cache still compares the server's agent", async () => {
    manager.getChild(DIRECTORY)?.setState({ session: [] })
    serverAgent = "build"

    expect((await selectAgent("build")).agent).toBeUndefined()
    expect(requests).toHaveLength(1)
  })

  test("a record another store holds suppresses an unchanged model when the directory store misses it", async () => {
    manager.getChild(DIRECTORY)?.setState({ session: [] })
    manager.ensureChild("/repo", { bootstrap: false }).setState({ session: [session] })

    expect(await selectAgent()).toEqual({ model: undefined, agent: undefined })
  })

  test("a send without an agent skips the switch when the server and the cache both match", async () => {
    expect(await selectAgent()).toEqual({ model: undefined, agent: undefined })
    expect(requests).toHaveLength(1)
  })

  test("a failed server read rejects instead of granting the cached agent authority", async () => {
    respond = () => new Response(null, { status: 503 })

    await expect(selectAgent("build")).rejects.toThrow()
    expect(requests).toHaveLength(1)
  })

  test("a failed server read without an agent states the picked model explicitly instead of blocking", async () => {
    respond = () => new Response(null, { status: 503 })

    expect(await selectAgent()).toEqual({ model: MODEL })
    expect(requests).toHaveLength(1)
  })

  test("a failed agent read rolls the send back without prompt-confirmation reads", async () => {
    const wasConnected = useConfigStore.getState().isConnected
    useConfigStore.setState({ isConnected: true })
    setActionRefs(manager, () => DIRECTORY)
    const removed: string[] = []
    setOptimisticRefs(() => {}, ({ messageID }) => { removed.push(messageID) })
    respond = () => new Response(null, { status: 503 })
    try {
      await expect(routeMessage({
        runtimeKey: getRuntimeKey(),
        sessionId: SESSION_ID,
        directory: DIRECTORY,
        content: "Switch to Build",
        providerID: MODEL.providerID,
        modelID: MODEL.id,
        agent: "build",
      })).rejects.toThrow()

      expect(requests).toHaveLength(1)
      expect(removed).toHaveLength(1)
      expect(manager.getChild(DIRECTORY)?.getState().session_status[SESSION_ID]?.type).toBe("idle")
    } finally {
      useConfigStore.setState({ isConnected: wasConnected })
    }
  })

  test("a send goes to the session's own directory when another store also holds it (#6262)", async () => {
    const wasConnected = useConfigStore.getState().isConnected
    useConfigStore.setState({ isConnected: true })
    setActionRefs(manager, () => DIRECTORY)
    setOptimisticRefs(() => {}, () => {})
    manager.ensureChild("/chats/other", { bootstrap: false }).setState({ session: [session] })
    respond = () => new Response(null, { status: 503 })
    try {
      await expect(routeMessage({
        runtimeKey: getRuntimeKey(),
        sessionId: SESSION_ID,
        directory: DIRECTORY,
        content: "Follow up",
        providerID: MODEL.providerID,
        modelID: MODEL.id,
        agent: "build",
      })).rejects.toThrow()

      expect(requests[0]?.directory).toBe(encodeURIComponent(DIRECTORY))
    } finally {
      useConfigStore.setState({ isConnected: wasConnected })
    }
  })

  test("model and effort changes received during the agent read remain visible to the send", async () => {
    manager.getChild(DIRECTORY)?.setState({ session: [{ ...session, model: { ...MODEL, variant: "high" } }] })
    let started = () => {}
    const requested = new Promise<void>((resolve) => { started = resolve })
    let finish = (_response: Response) => {}
    const held = new Promise<Response>((resolve) => { finish = resolve })
    serverModel = { ...MODEL, variant: "high" }
    respond = () => { started(); return held }
    const selection = resolveSendSelection(SESSION_ID, DIRECTORY, {
      providerID: MODEL.providerID,
      modelID: MODEL.id,
      variant: "high",
      agent: "build",
    })
    await requested
    manager.getChild(DIRECTORY)?.setState({ session: [{ ...session, model: { ...MODEL, variant: "low" } }] })
    finish(serverResponse())

    expect((await selection).model).toEqual({ ...MODEL, variant: "high" })
  })

  for (const roundTrip of [false, true]) {
    test(`a runtime change discards the server read, return to original: ${roundTrip}`, async () => {
      let started = () => {}
      const requested = new Promise<void>((resolve) => { started = resolve })
      let finish = (_response: Response) => {}
      const held = new Promise<Response>((resolve) => { finish = resolve })
      respond = () => { started(); return held }
      const selection = selectAgent("build")
      await requested

      switchRuntimeEndpoint({ apiBaseUrl: "http://agent-other.test", runtimeKey: "agent-other" })
      if (roundTrip) switchRuntimeEndpoint({ apiBaseUrl: "http://agent-selection.test", runtimeKey: "agent-selection" })
      finish(serverResponse())

      await expect(selection).rejects.toThrow("runtime changed")
      expect(requests).toHaveLength(1)
    })
  }
})

function catalogModel({ providerID, id, variant }: ModelRef, type: Model["type"] = "chat"): Model {
  return {
    type, id, modelID: id, providerID, name: id, enabled: true, status: "active", time: { released: 0 },
    limit: { context: 8_000, output: 1_000 }, capabilities: { tools: true, input: ["text"], output: ["text"] },
    cost: [], variants: variant ? [{ id: variant }] : [],
  }
}

function catalogProvider(id: string): Provider {
  return { id, name: id, package: "test", activation: "enabled" }
}

describe("a shown model when the recorded one is gone (#7826)", () => {
  let catalogReads = 0
  let restoreCatalog = () => {}
  let disabledProviders: string[] | null = []

  const serveCatalog = (models: ModelRef[] | Error, imageModels: ModelRef[] = []) => {
    const read = spyOn(opencodeClient, "getProvidersForConfig").mockImplementation(async () => {
      catalogReads += 1
      if (models instanceof Error) throw models
      return {
        providers: [...new Set([...models, ...imageModels].map((model) => model.providerID))].map(catalogProvider),
        models: [...models.map((model) => catalogModel(model)), ...imageModels.map((model) => catalogModel(model, "image"))],
      }
    })
    restoreCatalog = () => read.mockRestore()
  }
  const cacheCatalog = (models: ModelRef[]) => useConfigStore.setState({
    activeDirectoryKey: DIRECTORY,
    providers: [...new Set(models.map((model) => model.providerID))].map((id) => ({
      ...catalogProvider(id),
      models: models.filter((model) => model.providerID === id).map((model) => catalogModel(model)),
    })),
  })
  const sendShown = (shown: ModelRef = MODEL, shownModelFallback = true) => resolveSendSelection(SESSION_ID, DIRECTORY, {
    providerID: shown.providerID, modelID: shown.id, variant: shown.variant, keepSessionModel: true, shownModelFallback,
  })
  let previousConfig: ReturnType<typeof useConfigStore.getState>

  beforeEach(() => {
    previousConfig = useConfigStore.getState()
    catalogReads = 0
    disabledProviders = []
    serverModel = RECORDED_MODEL
    respond = (path) => {
      if (path === "/api/provider/disabled") {
        return disabledProviders ? Response.json({ providers: disabledProviders }) : new Response(null, { status: 404 })
      }
      return serverResponse()
    }
    cacheCatalog([MODEL])
  })

  afterEach(() => {
    restoreCatalog()
    useConfigStore.setState(previousConfig, true)
  })

  test("sends on the shown model when a fresh catalog no longer lists the recorded one", async () => {
    serveCatalog([MODEL, OTHER_MODEL])

    expect((await sendShown()).model).toEqual(MODEL)
  })

  test("a model re-enabled while disconnected stays on after reconnect, though the last catalog lacked it", async () => {
    serveCatalog([MODEL, RECORDED_MODEL])

    expect((await sendShown()).model).toBeUndefined()
    expect(catalogReads).toBe(1)
  })

  test("a failed catalog refresh keeps the recorded model", async () => {
    serveCatalog(new Error("provider catalog unavailable"))

    expect(await sendShown()).toEqual({ model: undefined, agent: undefined })
  })

  test("a cached catalog that still lists the recorded model reads nothing more", async () => {
    cacheCatalog([MODEL, RECORDED_MODEL])
    serveCatalog([MODEL])

    expect((await sendShown()).model).toBeUndefined()
    expect(catalogReads).toBe(0)
  })

  test("a disabled provider with only the built-in model left sends on the shown built-in model", async () => {
    disabledProviders = [RECORDED_MODEL.providerID]
    serveCatalog([BUILT_IN_MODEL])

    expect((await sendShown(BUILT_IN_MODEL)).model).toEqual(BUILT_IN_MODEL)
  })

  for (const [label, disabled] of [["is not disabled", []], ["cannot say what is disabled", null]] as const) {
    test(`a built-in-only reload leaves a usable recorded model alone when the server ${label}`, async () => {
      disabledProviders = disabled === null ? null : [...disabled]
      serveCatalog([BUILT_IN_MODEL])

      expect((await sendShown(BUILT_IN_MODEL)).model).toBeUndefined()
    })
  }

  test("an external image model left in a built-in-only reload does not retire a usable recorded model", async () => {
    serveCatalog([BUILT_IN_MODEL], [{ providerID: "painter", id: "draw" }])

    expect((await sendShown(BUILT_IN_MODEL)).model).toBeUndefined()
  })

  test("a switch another client made while the catalog was read stays", async () => {
    serveCatalog([MODEL, OTHER_MODEL])
    let sessionReads = 0
    respond = () => {
      sessionReads += 1
      if (sessionReads > 1) serverModel = OTHER_MODEL
      return serverResponse()
    }

    expect((await sendShown()).model).toBeUndefined()
    expect(sessionReads).toBe(2)
  })

  test("keeps the recorded model when the shown model is gone too", async () => {
    serveCatalog([OTHER_MODEL])

    expect((await sendShown()).model).toBeUndefined()
  })

  test("drops an effort the shown model does not list", async () => {
    serveCatalog([MODEL])

    expect((await sendShown({ ...MODEL, variant: "retired-effort" })).model).toEqual(MODEL)
  })

  test("keeps an effort the shown model lists", async () => {
    const withEffort = { ...MODEL, variant: "high" }
    serveCatalog([withEffort])

    expect((await sendShown(withEffort)).model).toEqual(withEffort)
  })

  test("a send that did not ask for the fallback keeps the recorded model", async () => {
    serveCatalog([MODEL])

    expect((await sendShown(MODEL, false)).model).toBeUndefined()
    expect(catalogReads).toBe(0)
  })
})

describe("send model selection", () => {
  test("a cached copy on the picked model cannot suppress a switch from the server's model (#6501)", async () => {
    serverAgent = "build"
    serverModel = OTHER_MODEL

    expect(await selectAgent("build")).toEqual({ model: MODEL, agent: undefined })
    expect(await selectAgent()).toEqual({ model: MODEL, agent: undefined })
  })

  test("a server that already records the default effort takes no switch to Default", async () => {
    serverAgent = "build"
    serverModel = { ...MODEL, variant: "default" }

    const selection = await resolveSendSelection(SESSION_ID, DIRECTORY, {
      providerID: MODEL.providerID,
      modelID: MODEL.id,
      variant: null,
      agent: "build",
    })

    expect(selection).toEqual({ model: undefined, agent: undefined })
  })

  test("a send in a drifted session switches the server's model before the prompt (#6501)", async () => {
    const wasConnected = useConfigStore.getState().isConnected
    useConfigStore.setState({ isConnected: true })
    setActionRefs(manager, () => DIRECTORY)
    setOptimisticRefs(() => {}, () => {})
    serverAgent = "build"
    serverModel = OTHER_MODEL
    respond = (path) => path === `/api/session/${SESSION_ID}` ? serverResponse() : new Response(null, { status: 503 })
    try {
      await routeMessage({
        runtimeKey: getRuntimeKey(),
        sessionId: SESSION_ID,
        directory: DIRECTORY,
        content: "Run on the picked model",
        providerID: MODEL.providerID,
        modelID: MODEL.id,
        agent: "build",
      }).catch(() => undefined)

      expect(requests.map((request) => request.path).slice(0, 2)).toEqual([
        `/api/session/${SESSION_ID}`,
        `/api/session/${SESSION_ID}/model`,
      ])
    } finally {
      useConfigStore.setState({ isConnected: wasConnected })
    }
  })
})
