import { beforeEach, describe, expect, jest, mock, test } from "bun:test"
import { z } from "zod"
import { isAmbiguousSendFailure } from '@/sync/send-failure-classification'
import { adoptRelayTunnel, deactivateRelayTunnel } from "@/lib/relay/runtime-tunnel"
import type { RelayTunnelClient } from "@/lib/relay/tunnel-client"
import { useSpacesStore } from "@/lib/spaces/spaces-store"
import type { Session } from './model'
import { onIdleClock } from '@/test/idle-clock'

// The generated `@opencode/client` runs for real here; only the runtime
// transport (`runtimeFetch`) and runtime identity are replaced. That keeps
// request fidelity (paths, query, headers, bodies) under test rather than
// whatever a hand-written SDK stub would accept.

type RuntimeFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

type CapturedRequest = {
  url: URL
  method: string
  headers: Headers
  body: unknown
}

const requests: CapturedRequest[] = []
const responses: Array<Response | Error | ((request: CapturedRequest) => Response | Error | Promise<Response | Error>)> = []
let runtimeKey = "test-runtime"
// Bumped by a switch away and back: the key matches again, the instance does not.
let runtimeGeneration = 0

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } })
const noContent = () => new Response(null, { status: 204 })
const settle = () => new Promise((resolve) => setImmediate(resolve))
// What the OpenChamber proxy answers when the prompt never reached OpenCode.
const unreachable = () => new Response('{"error":"OpenCode service unavailable"}', {
  status: 503, headers: { "content-type": "application/json", "x-openchamber-error": "opencode-unreachable" },
})
const agentList = (...ids: string[]) => json({ data: ids.map((id) => ({ id })) })
const activatedPlugins = () => json({ location: {}, data: [{ source: { type: "builtin" }, features: {}, state: { status: "active" } }] })
// OpenCode 2.4 lists a location's plugins once they activated; reads wait on that list, which answers here unless a test sets another.
let pluginList: (request: CapturedRequest) => Response = activatedPlugins

const runtimeFetchMock = mock<RuntimeFetch>(async (input, init) => {
  const url = input instanceof URL ? input : new URL(typeof input === "string" ? input : input.url, "http://runtime.test")
  const request: CapturedRequest = {
    url,
    method: String(init?.method ?? "GET").toUpperCase(),
    headers: new Headers(init?.headers),
    body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
  }
  requests.push(request)
  if (url.pathname === "/api/plugin") {
    const response = pluginList(request)
    return response === HANG ? hangUntilAborted(init?.signal ?? undefined) : response
  }
  const next = responses.shift()
  const resolved = typeof next === "function" ? await next(request) : next
  if (resolved instanceof Error) throw resolved
  if (resolved === HANG) return hangUntilAborted(init?.signal ?? undefined)
  return resolved ?? json({})
})

/** Sentinel response: the transport never answers, only an abort ends the wait. */
const HANG = new Response(null, { status: 599 })
const hangUntilAborted = (signal: AbortSignal | undefined) =>
  new Promise<Response>((_, reject) => {
    if (!signal) return
    // A real pending request keeps the event loop alive. AbortSignal.timeout does
    // not, and Bun on Windows then never fires it, so hold the loop until abort.
    const pending = setInterval(() => undefined, 1_000)
    const abort = () => {
      clearInterval(pending)
      reject(new DOMException("Aborted", "AbortError"))
    }
    if (signal.aborted) abort()
    else signal.addEventListener("abort", abort, { once: true })
  })

mock.module("@/contexts/runtimeAPIRegistry", () => ({
  getRegisteredRuntimeAPIs: mock(() => null),
}))

mock.module("@/lib/runtime-url", () => ({
  getRuntimeUrlResolver: mock(() => ({
    api: () => "http://runtime.test/api",
  })),
}))

mock.module("@/lib/runtime-switch", () => ({
  getRuntimeApiBaseUrl: mock(() => ""),
  getRuntimeKey: mock(() => runtimeKey),
  captureRuntimeInstance: () => {
    const captured = runtimeKey
    const generation = runtimeGeneration
    return () => captured === runtimeKey && generation === runtimeGeneration
  },
}))

mock.module("@/lib/runtime-fetch", () => ({
  runtimeFetch: runtimeFetchMock,
}))

mock.module("@/lib/startupTrace", () => ({
  markStartupTrace: mock(() => undefined),
}))

const { AgentUnavailableError, OpencodeApiError, createRuntimeOpencodeClient, isOpencodeNotFound, opencodeClient } = await import(`./client?client-test=${Date.now()}`)
const { CONVERSATION_ONLY_REWIND_CAPABILITY, ServerCapabilities, serverCapabilities } = await import('./server-capabilities')
const { readProjectConfigError } = await import("./configError")

const sessionInfo = {
  id: "ses_1",
  projectID: "proj_1",
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 2 },
  title: "First",
  location: { directory: "/repo/app" },
}

beforeEach(() => {
  requests.length = 0
  responses.length = 0
  runtimeKey = "test-runtime"
  runtimeGeneration = 0
  pluginList = activatedPlugins
  opencodeClient.setDirectory(undefined)
  opencodeClient.clearConfigCache()
})

describe('runtime routing responses', () => {
  const routingFailureSchema = z.object({ message: z.string(), status: z.number() })
  const html = () => new Response('<!doctype html><title>OpenChamber</title>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
  const rejectedMessage = async (params: Parameters<typeof opencodeClient.sendMessage>[0]) => {
    try {
      await opencodeClient.sendMessage(params)
    } catch (error) {
      return { error, data: routingFailureSchema.parse(error) }
    }
    throw new Error('Expected the prompt to be rejected')
  }

  test('rejects an HTML prompt acknowledgement as a definite failure', async () => {
    responses.push(html())
    const error = await rejectedMessage({ id: 'ses_1', providerID: 'routing-html', text: 'hello' })
    expect(error.error).toBeInstanceOf(OpencodeApiError)
    expect(error.data.message).toContain('returned a web page instead of an API response')
    expect(error.data.status).toBe(200)
    expect(isAmbiguousSendFailure(error.error)).toBe(false)
  })

  test('rejects an HTML slash-command acknowledgement', async () => {
    responses.push(html())
    await expect(opencodeClient.sendCommand({ id: 'ses_1', command: 'review' })).rejects.toThrow('returned a web page instead of an API response')
  })

  test('does not cache an HTML configuration response', async () => {
    responses.push(html())
    await expect(opencodeClient.getConfig('/repo/html')).rejects.toThrow('returned a web page instead of an API response')
    responses.push(json([]))
    expect(await opencodeClient.getConfig('/repo/html')).toEqual({})
    expect(requests).toHaveLength(2)
  })

  test('a packaged routing 503 is definite and never trips the provider circuit', async () => {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      responses.push(new Response('{"error":{"code":"runtime_unavailable"}}', {
        status: 503, headers: { 'content-type': 'application/json', 'x-openchamber-error': 'runtime-unavailable' },
      }))
      const error = await rejectedMessage({ id: 'ses_1', providerID: 'routing-unavailable', text: 'hello' })
      expect(error.data.message).toContain('runtime_unavailable')
      expect(error.data.status).toBe(503)
      expect(isAmbiguousSendFailure(error.error)).toBe(false)
    }
    responses.push(json({ data: { id: 'msg_accepted' } }))
    expect(await opencodeClient.sendMessage({ id: 'ses_1', providerID: 'routing-unavailable', text: 'hello', messageId: 'msg_accepted' })).toBe('msg_accepted')
    expect(requests).toHaveLength(7)
  })
})

describe("request fidelity", () => {
  test("project creation uses the OpenChamber directory route", async () => {
    responses.push(json({ success: true, restarted: false, path: "/repo/new" }))
    expect(await opencodeClient.createDirectory("/repo/new", { asProject: true }))
      .toEqual({ success: true, path: "/repo/new" })
    expect(requests[0].url.pathname).toBe("/api/openchamber/directory")
    expect(requests[0].method).toBe("POST")
    expect(requests[0].body).toEqual({ path: "/repo/new", create: true })
  })

  test("project activation uses the OpenChamber directory route without creation", async () => {
    const result = { success: true, restarted: false, path: "/repo/existing" }
    responses.push(json(result))
    expect(await opencodeClient.setOpenCodeWorkingDirectory("/repo/existing")).toEqual(result)
    expect(requests[0].url.pathname).toBe("/api/openchamber/directory")
    expect(requests[0].method).toBe("POST")
    expect(requests[0].body).toEqual({ path: "/repo/existing" })
  })

  test("a directory-scoped call carries the encoded directory header and lists that directory", async () => {
    responses.push(json({ data: [sessionInfo], cursor: { next: "c2" } }))
    const page = await opencodeClient.listSessionsPage({ directory: "/repo/app dir" })
    const request = requests[0]
    expect(request.url.origin + request.url.pathname).toBe("http://runtime.test/api/session")
    expect(request.url.searchParams.get("directory")).toBe("/repo/app dir")
    expect(request.url.searchParams.get("limit")).toBe("100")
    expect(request.headers.get("x-opencode-directory")).toBe(encodeURIComponent("/repo/app dir"))
    expect(page.sessions[0]).toMatchObject({ id: "ses_1", directory: "/repo/app", title: "First" })
    expect(page.cursor).toEqual({ next: "c2" })
  })

  test("a Windows network share reaches OpenCode with backslashes, so it stays a UNC path", async () => {
    responses.push(json({ data: [], cursor: {} }))
    await opencodeClient.listSessionsPage({ directory: "//100.64.0.1/share/repo" })
    expect(requests[0].headers.get("x-opencode-directory")).toBe(encodeURIComponent("\\\\100.64.0.1\\share\\repo"))
    expect(requests[0].url.searchParams.get("directory")).toBe("\\\\100.64.0.1\\share\\repo")

    responses.push(json({ data: sessionInfo }))
    await opencodeClient.createSession({}, "//100.64.0.1/share/repo")
    const { location } = z.object({ location: z.object({ directory: z.string() }) }).parse(requests[1].body)
    expect(location.directory).toBe("\\\\100.64.0.1\\share\\repo")
  })

  test("a session created on an explicit Default thinking level is created without a variant", async () => {
    responses.push(json({ data: sessionInfo }))
    await opencodeClient.createSession({ model: { id: "gpt-5.6-luna", providerID: "openai", variant: null } }, "/repo/app")
    expect(requests[0].url.pathname).toBe("/api/session")
    const { model } = z.object({ model: z.record(z.string(), z.string()) }).parse(requests[0].body)
    expect(model).toEqual({ id: "gpt-5.6-luna", providerID: "openai" })
  })

  test("releasing a location names its directory, never OpenCode's own", async () => {
    opencodeClient.setDirectory("/repo/current")
    responses.push(noContent())
    await opencodeClient.releaseLocation("/chats/2026-10-03/session-a b")
    expect(requests[0].url.pathname).toBe("/api/debug/location")
    expect(requests[0].method).toBe("DELETE")
    expect(requests[0].headers.get("x-opencode-directory")).toBe(encodeURIComponent("/chats/2026-10-03/session-a b"))

    await expect(opencodeClient.releaseLocation("")).rejects.toThrow()
    expect(requests).toHaveLength(1)
  })

  test("a move names the session's machine as its source, and a move on this computer stays unscoped", async () => {
    const machineSource = "/nodes/f0f00f5875a1/home/me/app"
    responses.push(noContent(), noContent())
    await opencodeClient.moveSession("ses_1", "/nodes/f0f00f5875a1/home/me/app-fix", { fromDirectory: machineSource })
    expect(requests[0].url.pathname).toBe("/api/session/ses_1/move")
    expect(requests[0].headers.get("x-opencode-directory")).toBe(encodeURIComponent(machineSource))
    expect(requests[0].body).toMatchObject({ directory: "/nodes/f0f00f5875a1/home/me/app-fix" })

    await opencodeClient.moveSession("ses_2", "/repo/app-fix", { fromDirectory: "/repo/app" })
    expect(requests[1].headers.has("x-opencode-directory")).toBe(false)
  })

  test("a global list sends no directory scope at all", async () => {
    opencodeClient.setDirectory("/repo/app")
    responses.push(json({ data: [], cursor: {} }))
    await opencodeClient.listSessionsPage({ global: true })
    expect(requests[0].url.searchParams.has("directory")).toBe(false)
    expect(requests[0].headers.has("x-opencode-directory")).toBe(false)
    responses.push(json({ data: [], cursor: {} }))
    await opencodeClient.listSessionsPage({ global: true, limit: 100, machineId: "a1b2c3d4e5f6" })
    expect(requests[1].headers.get("x-openchamber-machine-head")).toBe("a1b2c3d4e5f6")
    expect(requests[1].headers.has("x-opencode-directory")).toBe(false)
  })

  test("a roots-only list keeps archived linked children and drops active ones", async () => {
    responses.push(json({ compatibility: { capabilities: ["api.session-roots-only.v1"] } }))
    expect(await opencodeClient.supportsSessionWindow()).toBe(true)
    const linked = (id: string, archived?: number) => ({
      ...sessionInfo,
      id,
      metadata: { openchamber: { kind: "operator-child", parentID: "ses_1" } },
      time: archived === undefined ? { created: 1, updated: 2 } : { created: 1, updated: 2, archived },
    })
    responses.push(json({ data: [sessionInfo, linked("ses_active"), linked("ses_archived", 3)], cursor: {} }))
    const page = await opencodeClient.listSessionsPage({ global: true, rootsOnly: true })
    expect(requests.at(-1)?.headers.get("x-openchamber-roots-only")).toBe("1")
    expect(page.sessions.map((session: Session) => session.id)).toEqual(["ses_1", "ses_archived"])
  })

  test("the active-session snapshot is the host's, except for a directory inside an isolated space", async () => {
    responses.push(json({ data: { ses_host: { type: "running" } } }))
    await opencodeClient.getActiveSessionStatuses("/repo/app")
    expect(requests[0].url.pathname).toBe("/api/session/active")
    expect(requests[0].headers.has("x-opencode-directory")).toBe(false)
    responses.push(json({ data: { ses_space: { type: "running" } } }))
    const statuses = await opencodeClient.getActiveSessionStatuses("/spaces/a1b2c3d4e5f6/app")
    // The space's directory travels on the request; `runtimeFetch` turns it into the space's prefix.
    expect(requests[1].url.pathname).toBe("/api/session/active")
    expect(requests[1].headers.get("x-opencode-directory")).toBe(encodeURIComponent("/spaces/a1b2c3d4e5f6/app"))
    expect(statuses).toEqual({ ses_space: { type: "busy" } })
  })

  test("a global page carries the isolated-space marks the host merged in, a directory page never does", async () => {
    const spaces = [{ id: "a1b2c3d4e5f6", name: "One", state: "stale", sessions: 1, projectDirectory: "/repo/app", directory: "/spaces/a1b2c3d4e5f6/app" }]
    responses.push(json({ data: [], cursor: {}, spaces }))
    const page = await opencodeClient.listSessionsPage({ global: true })
    expect(page.spaces).toEqual([{ id: "a1b2c3d4e5f6", name: "One", state: "stale", projectDirectory: "/repo/app", directory: "/spaces/a1b2c3d4e5f6/app" }])
    responses.push(json({ data: [], cursor: {}, spaces }))
    expect((await opencodeClient.listSessionsPage({ directory: "/repo/app" })).spaces).toBeUndefined()
    // A mark the client cannot read is no mark, not a broken list.
    responses.push(json({ data: [], cursor: {}, spaces: [{ id: "bad" }] }))
    expect((await opencodeClient.listSessionsPage({ global: true })).spaces).toBeUndefined()
  })
test('Windows drive roots remain absolute in directory selection and SDK client identity', () => {
  const previous = opencodeClient.getDirectory();
  try {
    opencodeClient.setDirectory('c:\\');
    expect(opencodeClient.getDirectory()).toBe('C:/');
    expect(opencodeClient.getScopedSdkClient('c:\\')).toBe(opencodeClient.getScopedSdkClient('C:/'));
    expect(opencodeClient.getScopedSdkClient('C:/')).not.toBe(opencodeClient.getScopedSdkClient('C:'));
  } finally {
    opencodeClient.setDirectory(previous);
  }
});

test('Windows separators and UNC representations share SDK clients without lowercasing directory names', () => {
  expect(opencodeClient.getScopedSdkClient('c:\\Users\\Developer\\Project\\'))
    .toBe(opencodeClient.getScopedSdkClient('C:/Users/Developer/Project'));
  expect(opencodeClient.getScopedSdkClient('\\\\Server\\Share\\Project\\'))
    .toBe(opencodeClient.getScopedSdkClient('//Server/Share/Project'));
  expect(opencodeClient.getScopedSdkClient('/repo/Project'))
    .not.toBe(opencodeClient.getScopedSdkClient('/repo/project'));
});

test('a drive-root system-info fallback stays absolute', async () => {
  responses.push(json({ directory: 'C:/', project: { id: 'project', directory: 'C:/', canonical: 'C:/' } }));
  expect((await opencodeClient.getSystemInfo()).homeDirectory).toBe('C:/');
});

  test("the current directory scopes calls that pass none", async () => {
    opencodeClient.setDirectory("/repo/current")
    responses.push(agentList("build"))
    await opencodeClient.listAgents()
    expect(requests[0].url.pathname).toBe("/api/agent")
    expect(requests[0].headers.get("x-opencode-directory")).toBe(encodeURIComponent("/repo/current"))
  })

  test("a cold folder's empty agent list is read again after its plugins activate", async () => {
    let polls = 0
    pluginList = () => (++polls < 3 ? json({ location: {}, data: [] }) : activatedPlugins())
    responses.push(agentList(), agentList("build", "plan"))
    const agents = await opencodeClient.listAgents("/repo/cold")
    expect(agents.map(({ id }: { id: string }) => id)).toEqual(["build", "plan"])
    expect(requests.map((request) => request.url.pathname)).toEqual(["/api/agent", "/api/plugin", "/api/plugin", "/api/plugin", "/api/agent"])
    expect(requests.every((request) => request.headers.get("x-opencode-directory") === encodeURIComponent("/repo/cold"))).toBe(true)
  })

  test("an agent list that stays empty after activation is the folder's answer", async () => {
    responses.push(agentList(), agentList())
    expect(await opencodeClient.listAgents("/repo/empty")).toEqual([])
    expect(requests).toHaveLength(3)
  })

  test("a runtime switch during the activation wait sends no second read to the new host", async () => {
    responses.push(agentList())
    pluginList = () => {
      runtimeKey = "other"
      return activatedPlugins()
    }
    try {
      await expect(opencodeClient.listAgents("/repo/cold")).rejects.toThrow("Runtime instance changed")
      expect(requests.map((request) => request.url.pathname)).toEqual(["/api/agent", "/api/plugin"])
    } finally {
      runtimeKey = "test-runtime"
    }
  })

})

describe("error normalisation", () => {
  test("an invalid project config keeps its path and message reachable", async () => {
    const body = {
      name: "ConfigInvalidError",
      data: { path: "/repo/bad/opencode.json", message: "bad file reference: {file:./.secrets/token} does not exist" },
    }
    responses.push(json(body, 400))
    const error = await opencodeClient.listAgents("/repo/bad").catch((e: unknown) => e)
    expect(error).toBeInstanceOf(OpencodeApiError)
    expect(readProjectConfigError(error)).toEqual({
      name: "ConfigInvalidError",
      path: "/repo/bad/opencode.json",
      message: "bad file reference: {file:./.secrets/token} does not exist",
    })
  })

  test("a tagged error body gets its HTTP status restored", async () => {
    responses.push(json({ _tag: "SessionNotFoundError", sessionID: "ses_x", message: "no such session" }, 404))
    const error = await opencodeClient.getSession("ses_x").catch((e: unknown) => e)
    expect(error).toBeInstanceOf(OpencodeApiError)
    expect(error).toMatchObject({ status: 404, tag: "SessionNotFoundError", operation: "session.get" })
  })

  // Only routes that declare a 500 body deliver it: the generated client
  // cancels an undeclared status' body and reports the status alone.
  test("a declared 500 body keeps the log ref OpenCode printed next to its stack", async () => {
    responses.push(json({ _tag: "UnknownError", message: "Unexpected server error. Check server logs for details.", ref: "err_07817ddc" }, 500))
    const error = await opencodeClient.getSessionMessages("ses_x", { limit: 10 }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(OpencodeApiError)
    expect(error).toMatchObject({
      status: 500,
      tag: "UnknownError",
      ref: "err_07817ddc",
      detail: "Unexpected server error. Check server logs for details.",
    })
  })

  test("an undeclared 500 arrives without its body, so no ref can be quoted", async () => {
    responses.push(json({ _tag: "UnknownError", message: "boom", ref: "err_07817ddc" }, 500))
    const error = await opencodeClient.renameSession("ses_x", "Title").catch((e: unknown) => e)
    expect(error).toBeInstanceOf(OpencodeApiError)
    expect(error).toMatchObject({ status: 500, operation: "session.update", ref: undefined })
  })

  test("an undeclared status is reported with that status", async () => {
    responses.push(new Response("boom", { status: 500 }))
    const error = await opencodeClient.getSession("ses_x").catch((e: unknown) => e)
    expect(error).toMatchObject({ status: 500, operation: "session.get" })
  })

  test("a transport failure has no status and stays outcome-unknown", async () => {
    responses.push(new TypeError("Failed to fetch"))
    const error = await opencodeClient.getSession("ses_x").catch((e: unknown) => e)
    expect(error).toBeInstanceOf(OpencodeApiError)
    expect((error as { status?: number }).status).toBeUndefined()
    // A lost response proves nothing about whether the server ran the request,
    // so a prompt send it fails must confirm before rolling the message back.
    expect(isAmbiguousSendFailure(error)).toBe(true)
  })

  // Pinned-message hydration and the dead-link check both rely on this: one
  // request against the requested session, and a miss stays a recognisable 404.
  test("getSessionMessage reads only the requested session and keeps a miss a 404", async () => {
    responses.push(json({ _tag: "MessageNotFoundError", message: "gone" }, 404))
    const error = await opencodeClient.getSessionMessage("ses_child", "msg_parent").catch((e: unknown) => e)
    expect(error).toBeInstanceOf(OpencodeApiError)
    expect(isOpencodeNotFound(error)).toBe(true)
    expect(requests).toHaveLength(1)
    expect(requests[0].url.pathname).toBe("/api/session/ses_child/message/msg_parent")
  })

  test("fetchPermission maps 404 to resolved and everything else to unknown", async () => {
    responses.push(json({ _tag: "PermissionNotFoundError", message: "gone" }, 404))
    expect(await opencodeClient.fetchPermission("ses_1", "per_1")).toEqual({ state: "resolved" })
    responses.push(new Response("", { status: 502 }))
    expect(await opencodeClient.fetchPermission("ses_1", "per_1")).toEqual({ state: "unknown" })
    responses.push(json({ data: { id: "per_1", sessionID: "ses_1", action: "bash", resources: ["ls"] } }))
    expect(await opencodeClient.fetchPermission("ses_1", "per_1")).toMatchObject({
      state: "ok",
      permission: { id: "per_1", action: "bash" },
    })
    expect(requests[0].url.pathname).toBe("/api/session/ses_1/permission/per_1")
  })
})

describe("sendMessage", () => {
  test("ending a conversation during selection leaves no instruction for the next prompt", async () => {
    let ended = false
    await expect(opencodeClient.sendMessage({
      id: "ses_voice",
      providerID: "opencode-go",
      text: "hello",
      context: [{ text: "Reply briefly to this spoken turn." }],
      resolveSelection: async () => {
        ended = true
        return { agent: "build" }
      },
      assertPending: () => { if (ended) throw new Error("Conversation ended") },
    })).rejects.toThrow("Conversation ended")
    expect(requests).toHaveLength(0)
  })

  test("once spoken context is admitted its prompt follows even if capture ends", async () => {
    responses.push(json({ id: "syn_voice" }), json({ id: "msg_voice" }))
    await opencodeClient.sendMessage({
      id: "ses_voice",
      providerID: "opencode-go",
      text: "hello",
      context: [{ text: "Reply briefly to this spoken turn." }],
      assertPending: () => { if (requests.length) throw new Error("Conversation ended") },
    })
    expect(requests.map(r => r.url.pathname)).toEqual(["/api/session/ses_voice/synthetic", "/api/session/ses_voice/prompt"])
  })

  test("switches model and agent, admits context as synthetic messages, then prompts", async () => {
    responses.push(agentList("build", "plan"), noContent(), noContent(), json({ id: "syn_1" }), json({ id: "msg_1" }))
    const id = await opencodeClient.sendMessage({
      id: "ses_1",
      providerID: "openai",
      model: { id: "gpt-5.6-luna", providerID: "openai" },
      agent: "build",
      text: "hello",
      messageId: "msg_1",
      context: [{ text: "selected code", metadata: { openchamberContext: { kind: "file-quote" } } as never }],
      agentMentions: [{ name: "explore", source: { value: "@explore", start: 0, end: 8 } }],
      directory: "/repo/app",
    })
    expect(id).toBe("msg_1")
    expect(requests.map((r) => `${r.method} ${r.url.pathname}`)).toEqual([
      "GET /api/agent",
      "POST /api/session/ses_1/model",
      "POST /api/session/ses_1/agent",
      "POST /api/session/ses_1/synthetic",
      "POST /api/session/ses_1/prompt",
    ])
    expect(requests[1].body).toEqual({ model: { id: "gpt-5.6-luna", providerID: "openai" } })
    expect(requests[3].body).toMatchObject({ text: "selected code", resume: false, metadata: { openchamberContext: { kind: "file-quote" } } })
    expect(requests[4].body).toEqual({
      id: "msg_1",
      text: "hello",
      agents: [{ name: "explore", mention: { start: 0, end: 8, text: "@explore" } }],
    })
    expect(requests.every((r) => r.headers.get("x-opencode-directory") === encodeURIComponent("/repo/app"))).toBe(true)
  })

  test("beforeSend runs once every context part was admitted and right before the prompt leaves", async () => {
    const seen: string[] = []
    responses.push(
      json({ id: "syn_1" }),
      // The second context part answers late: beforeSend must still wait for it.
      async () => { await new Promise((resolve) => setTimeout(resolve, 20)); seen.push("context admitted"); return json({ id: "syn_2" }) },
      () => { seen.push("prompt request"); return json({ id: "msg_1" }) },
    )
    await opencodeClient.sendMessage({
      id: "ses_1",
      providerID: "openai",
      text: "hello",
      messageId: "msg_1",
      context: [{ text: "first" }, { text: "second" }],
      beforeSend: () => { seen.push("beforeSend") },
    })
    expect(seen).toEqual(["context admitted", "beforeSend", "prompt request"])
    expect(requests.map((r) => r.url.pathname)).toEqual([
      "/api/session/ses_1/synthetic",
      "/api/session/ses_1/synthetic",
      "/api/session/ses_1/prompt",
    ])
  })

  test("context ids travel with the synthetic messages and sort below the prompt id", async () => {
    responses.push(json({ id: "a" }), json({ id: "b" }), json({ id: "c" }))
    const id = await opencodeClient.sendMessage({
      id: "ses_1",
      providerID: "openai",
      text: "",
      context: [{ id: "msg_given", text: "first" }, { text: "second" }],
    })
    const [first, second] = requests.slice(0, 2).map((request) => request.body)
    expect(first).toMatchObject({ id: "msg_given", text: "first" })
    expect(second).toMatchObject({ text: "second" })
    const mintedID = z.object({ id: z.string().startsWith("msg_") }).parse(second).id
    expect(mintedID < id).toBe(true)
  })

  test("without a selection change only the prompt is sent, with files as URIs", async () => {
    responses.push(json({ id: "msg_2" }))
    await opencodeClient.sendMessage({
      id: "ses_1",
      providerID: "openai",
      text: "look",
      messageId: "msg_2",
      files: [{ type: "file", mime: "text/markdown", filename: "notes.md", url: "data:text/markdown;base64,QQ==" }],
    })
    expect(requests).toHaveLength(1)
    expect(requests[0].body).toEqual({
      id: "msg_2",
      text: "look",
      files: [{ uri: "data:text/plain;base64,QQ==", name: "notes.md" }],
    })
  })

  test("resends a prompt OpenCode never received and resolves once OpenCode admits it", onIdleClock(async () => {
    let beforeSendCalls = 0
    responses.push(unreachable(), json({ id: "msg_held" }))
    const id = await opencodeClient.sendMessage({
      id: "ses_1", providerID: "openai", text: "hello", messageId: "msg_held", beforeSend: () => { beforeSendCalls += 1 },
    })
    expect(id).toBe("msg_held")
    expect(requests.map((r) => r.url.pathname)).toEqual(["/api/session/ses_1/prompt", "/api/session/ses_1/prompt"])
    expect(requests[1].body).toEqual(requests[0].body)
    expect(beforeSendCalls).toBe(1)
  }))

  // OpenCode may have admitted the prompt and the TUI may cancel it while the
  // response is missing; cancel removes the inbox row, so a resend with the same
  // ID would be admitted again. A lost response is never resent.
  test("a prompt whose response was lost is sent once, so a cancel elsewhere stays a cancel", async () => {
    responses.push(new TypeError("Failed to fetch"), json({ id: "msg_lost" }))
    const [outcome] = await Promise.allSettled([
      opencodeClient.sendMessage({ id: "ses_1", providerID: "openai", text: "hello", messageId: "msg_lost" }),
    ])
    const failure = outcome.status === "rejected" ? outcome.reason : null
    expect(failure).toMatchObject({ detail: "transport failure" })
    expect(isAmbiguousSendFailure(failure)).toBe(true)
    expect(requests).toHaveLength(1)
  })

  test("a resend whose response is lost ends the resends with that unknown outcome", onIdleClock(async () => {
    responses.push(unreachable(), new TypeError("Failed to fetch"), json({ id: "msg_unknown" }))
    const [outcome] = await Promise.allSettled([
      opencodeClient.sendMessage({ id: "ses_1", providerID: "openai", text: "hello", messageId: "msg_unknown" }),
    ])
    const failure = outcome.status === "rejected" ? outcome.reason : null
    expect(failure).toMatchObject({ detail: "transport failure" })
    expect(isAmbiguousSendFailure(failure)).toBe(true)
    expect(requests).toHaveLength(2)
  }))

  test("a refused resend fails the send with the refusal", onIdleClock(async () => {
    responses.push(unreachable(), json({ _tag: "SessionNotFoundError", message: "gone" }, 404))
    const [outcome] = await Promise.allSettled([
      opencodeClient.sendMessage({ id: "ses_1", providerID: "openai", text: "hello", messageId: "msg_refused" }),
    ])
    const failure = outcome.status === "rejected" ? outcome.reason : null
    expect(failure).toBeInstanceOf(OpencodeApiError)
    expect(failure).toMatchObject({ status: 404 })
    expect(isAmbiguousSendFailure(failure)).toBe(false)
    expect(requests).toHaveLength(2)
  }))

  test("after four resends OpenCode never received the send fails as not delivered", async () => {
    jest.useFakeTimers()
    try {
      responses.push(...Array.from({ length: 5 }, () => unreachable()))
      const sending = Promise.allSettled([
        opencodeClient.sendMessage({ id: "ses_1", providerID: "openai", text: "hello", messageId: "msg_down" }),
      ])
      for (const delayMs of [500, 1_000, 2_000, 4_000]) {
        await settle()
        jest.advanceTimersByTime(delayMs)
      }
      const [outcome] = await sending
      expect(outcome.status === "rejected" && isAmbiguousSendFailure(outcome.reason)).toBe(false)
      expect(requests).toHaveLength(5)
    } finally {
      jest.useRealTimers()
    }
  })

  test("does not resend to a runtime the user switched away from and back to", onIdleClock(async () => {
    responses.push(() => {
      runtimeGeneration += 2
      return unreachable()
    })
    await expect(opencodeClient.sendMessage({ runtimeKey: "test-runtime", id: "ses_1", providerID: "openai", text: "hello" }))
      .rejects.toThrow("runtime changed")
    expect(requests).toHaveLength(1)
  }))

  test("a send waiting behind another one to the same session never reaches a runtime the user switched to", async () => {
    jest.useFakeTimers()
    try {
      responses.push(unreachable())
      const first = Promise.allSettled([opencodeClient.sendMessage({ runtimeKey: "test-runtime", id: "ses_1", providerID: "openai", text: "first" })])
      await settle()
      const second = Promise.allSettled([opencodeClient.sendMessage({
        runtimeKey: "test-runtime", id: "ses_1", providerID: "openai", text: "second", model: { id: "gpt-5.6-luna", providerID: "openai" },
      })])
      await settle()
      runtimeGeneration += 2
      jest.advanceTimersByTime(500)
      const [[firstOutcome], [secondOutcome]] = await Promise.all([first, second])
      expect(firstOutcome.status === "rejected" && String(firstOutcome.reason)).toContain("runtime changed")
      expect(secondOutcome.status === "rejected" && String(secondOutcome.reason)).toContain("runtime changed")
      expect(requests.map((r) => r.url.pathname)).toEqual(["/api/session/ses_1/prompt"])
    } finally {
      jest.useRealTimers()
    }
  })

  test("a later send to the same session changes the model and adds context only after the earlier prompt went out", async () => {
    jest.useFakeTimers()
    try {
      responses.push(noContent(), unreachable())
      const first = opencodeClient.sendMessage({
        id: "ses_1", providerID: "openai", text: "first", messageId: "msg_a", model: { id: "gpt-5.6-luna", providerID: "openai" },
      })
      await settle()
      responses.push(json({ id: "msg_a" }), noContent(), json({ id: "syn_b" }), json({ id: "msg_b" }))
      const second = opencodeClient.sendMessage({
        id: "ses_1", providerID: "anthropic", text: "second", messageId: "msg_b",
        model: { id: "claude-sonnet", providerID: "anthropic" }, context: [{ text: "selected code" }],
      })
      await settle()
      jest.advanceTimersByTime(500)
      await Promise.all([first, second])
      expect(requests.map((r) => r.url.pathname)).toEqual([
        "/api/session/ses_1/model",
        "/api/session/ses_1/prompt",
        "/api/session/ses_1/prompt",
        "/api/session/ses_1/model",
        "/api/session/ses_1/synthetic",
        "/api/session/ses_1/prompt",
      ])
      expect(requests[0].body).toEqual({ model: { id: "gpt-5.6-luna", providerID: "openai" } })
      expect(requests[1].body).toEqual({ id: "msg_a", text: "first" })
      expect(requests[2].body).toEqual({ id: "msg_a", text: "first" })
      expect(requests[3].body).toEqual({ model: { id: "claude-sonnet", providerID: "anthropic" } })
      expect(requests[4].body).toMatchObject({ text: "selected code" })
      expect(requests[5].body).toEqual({ id: "msg_b", text: "second" })
    } finally {
      jest.useRealTimers()
    }
  })

  test("a send to another session does not wait for a resend", async () => {
    jest.useFakeTimers()
    try {
      responses.push(unreachable())
      const first = opencodeClient.sendMessage({ id: "ses_1", providerID: "openai", text: "first", messageId: "msg_a" })
      await settle()
      responses.push(json({ id: "msg_other" }))
      expect(await opencodeClient.sendMessage({ id: "ses_2", providerID: "openai", text: "other", messageId: "msg_other" })).toBe("msg_other")
      responses.push(json({ id: "msg_a" }))
      jest.advanceTimersByTime(500)
      expect(await first).toBe("msg_a")
      expect(requests.map((r) => r.url.pathname)).toEqual([
        "/api/session/ses_1/prompt",
        "/api/session/ses_2/prompt",
        "/api/session/ses_1/prompt",
      ])
    } finally {
      jest.useRealTimers()
    }
  })

  test("no resend starts once an adapter held the attempts past the resend window", async () => {
    jest.useFakeTimers()
    try {
      // A web proxy holds a prompt through an OpenCode restart for seconds before it answers.
      const held = () => () => { jest.advanceTimersByTime(6_000); return unreachable() }
      responses.push(held(), held(), held(), held(), held())
      const sending = Promise.allSettled([
        opencodeClient.sendMessage({ id: "ses_1", providerID: "openai", text: "hello", messageId: "msg_held_long" }),
      ])
      for (const delayMs of [500, 1_000, 2_000, 4_000]) {
        await settle()
        jest.advanceTimersByTime(delayMs)
      }
      const [outcome] = await sending
      expect(outcome.status === "rejected" && isAmbiguousSendFailure(outcome.reason)).toBe(false)
      expect(requests).toHaveLength(2)
    } finally {
      jest.useRealTimers()
    }
  })

  test("Stop while a prompt OpenCode never received waits for its resend keeps it from going out", async () => {
    jest.useFakeTimers()
    try {
      responses.push(unreachable())
      const sending = Promise.allSettled([
        opencodeClient.sendMessage({ id: "ses_1", providerID: "openai", text: "hello", messageId: "msg_stopped" }),
      ])
      await settle()
      responses.push(json({ interrupted: false }), json({ id: "msg_stopped" }))
      await opencodeClient.abortSession("ses_1")
      jest.advanceTimersByTime(500)
      const [outcome] = await sending
      expect(outcome.status === "rejected" && isAmbiguousSendFailure(outcome.reason)).toBe(false)
      expect(requests.map((r) => r.url.pathname)).toEqual(["/api/session/ses_1/prompt", "/api/session/ses_1/interrupt"])
    } finally {
      jest.useRealTimers()
    }
  })

  test("a later send decides which selection writes to skip only after the earlier prompt went out", async () => {
    jest.useFakeTimers()
    try {
      const seen: string[] = []
      responses.push(noContent(), unreachable())
      const first = opencodeClient.sendMessage({
        id: "ses_1", providerID: "openai", text: "first", messageId: "msg_a", model: { id: "model-b", providerID: "openai" },
      })
      await settle()
      responses.push(() => { seen.push("first admitted"); return json({ id: "msg_a" }) }, noContent(), json({ id: "msg_b" }))
      const second = opencodeClient.sendMessage({
        id: "ses_1", providerID: "openai", text: "second", messageId: "msg_b",
        resolveSelection: async () => {
          seen.push("second resolves its selection")
          return { model: { id: "model-a", providerID: "openai" } }
        },
      })
      await settle()
      expect(seen).toEqual([])
      jest.advanceTimersByTime(500)
      await Promise.all([first, second])
      expect(seen).toEqual(["first admitted", "second resolves its selection"])
      expect(requests.map((r) => r.url.pathname)).toEqual([
        "/api/session/ses_1/model",
        "/api/session/ses_1/prompt",
        "/api/session/ses_1/prompt",
        "/api/session/ses_1/model",
        "/api/session/ses_1/prompt",
      ])
      expect(requests[3].body).toEqual({ model: { id: "model-a", providerID: "openai" } })
    } finally {
      jest.useRealTimers()
    }
  })

  test("a command to the same session waits for a prompt that is being resent", async () => {
    jest.useFakeTimers()
    try {
      responses.push(unreachable())
      const first = opencodeClient.sendMessage({ id: "ses_1", providerID: "openai", text: "first", messageId: "msg_a" })
      await settle()
      responses.push(json({ id: "msg_a" }), noContent(), json({ id: "syn_c" }), noContent())
      const command = opencodeClient.sendCommand({
        id: "ses_1", model: { id: "claude-sonnet", providerID: "anthropic" }, command: "review", context: [{ text: "selected code" }],
      })
      await settle()
      expect(requests).toHaveLength(1)
      jest.advanceTimersByTime(500)
      await Promise.all([first, command])
      expect(requests.map((r) => r.url.pathname)).toEqual([
        "/api/session/ses_1/prompt",
        "/api/session/ses_1/prompt",
        "/api/session/ses_1/model",
        "/api/session/ses_1/synthetic",
        "/api/session/ses_1/command",
      ])
    } finally {
      jest.useRealTimers()
    }
  })

  // OpenCode's `ModelRef.variant` is an optional string: a `null` is a 400
  // ("Expected string at [model][variant]") and the prompt never goes out.
  test("an explicit Default thinking level switches the model without a variant, never as null", async () => {
    responses.push(noContent(), json({ id: "msg_3" }))
    await opencodeClient.sendMessage({
      id: "ses_1",
      providerID: "openai",
      model: { id: "gpt-5.6-luna", providerID: "openai", variant: null },
      text: "hello",
      messageId: "msg_3",
    })
    expect(requests.map((r) => `${r.method} ${r.url.pathname}`)).toEqual([
      "POST /api/session/ses_1/model",
      "POST /api/session/ses_1/prompt",
    ])
    expect(requests[0].body).toEqual({ model: { id: "gpt-5.6-luna", providerID: "openai" } })
  })

  test("a chosen thinking level travels with the model switch", async () => {
    responses.push(noContent(), json({ id: "msg_4" }))
    await opencodeClient.sendMessage({
      id: "ses_1",
      providerID: "openai",
      model: { id: "gpt-5.6-luna", providerID: "openai", variant: "high" },
      text: "hello",
      messageId: "msg_4",
    })
    expect(requests[0].body).toEqual({ model: { id: "gpt-5.6-luna", providerID: "openai", variant: "high" } })
  })

  test("refuses to send when the runtime changed underneath the caller", async () => {
    await expect(
      opencodeClient.sendMessage({ runtimeKey: "other", id: "ses_1", providerID: "openai", text: "x" }),
    ).rejects.toThrow("runtime changed")
    expect(requests).toHaveLength(0)
  })

  // A runtime switch while the model switch is in flight: the agent switch,
  // context and prompt must not go to the new server.
  test("stops between the model and agent switch when the runtime changes mid-send", async () => {
    responses.push(agentList("build"), () => {
      runtimeKey = "other"
      return noContent()
    })
    await expect(
      opencodeClient.sendMessage({
        runtimeKey: "test-runtime",
        id: "ses_1",
        providerID: "openai",
        model: { id: "m", providerID: "openai" },
        agent: "build",
        text: "hello",
        context: [{ text: "ctx" }],
      }),
    ).rejects.toThrow("runtime changed")
    expect(requests.map((r) => r.url.pathname)).toEqual(["/api/agent", "/api/session/ses_1/model"])
  })

  test("stops before the prompt when the runtime changes after the agent switch", async () => {
    responses.push(agentList("build"), noContent(), () => {
      runtimeKey = "other"
      return noContent()
    })
    await expect(
      opencodeClient.sendMessage({
        runtimeKey: "test-runtime",
        id: "ses_1",
        providerID: "openai",
        model: { id: "m", providerID: "openai" },
        agent: "build",
        text: "hello",
      }),
    ).rejects.toThrow("runtime changed")
    expect(requests.map((r) => r.url.pathname)).toEqual(["/api/agent", "/api/session/ses_1/model", "/api/session/ses_1/agent"])
  })

  test("refuses an agent the session's folder does not have before switching anything (#5522)", async () => {
    responses.push(agentList("build", "plan"))
    const sending = opencodeClient.sendMessage({
      id: "ses_1",
      providerID: "xai",
      model: { id: "grok-4.7", providerID: "xai" },
      agent: "stock",
      text: "hello",
      directory: "/repo/app",
    })
    await expect(sending).rejects.toBeInstanceOf(AgentUnavailableError)
    expect(await sending.catch((error: Error) => error)).toMatchObject({ agent: "stock", directory: "/repo/app" })
    expect(requests.map((r) => `${r.method} ${r.url.pathname}`)).toEqual(["GET /api/agent"])
    expect(requests[0].headers.get("x-opencode-directory")).toBe(encodeURIComponent("/repo/app"))
  })

  test("a failed or empty agent lookup does not block the send", async () => {
    responses.push(new Error("agent list unreachable"), noContent(), json({ id: "msg_10" }))
    await opencodeClient.sendMessage({ id: "ses_1", providerID: "openai", agent: "build", text: "hello", messageId: "msg_10" })
    responses.push(agentList(), agentList(), noContent(), json({ id: "msg_11" }))
    await opencodeClient.sendMessage({ id: "ses_1", providerID: "openai", agent: "build", text: "hello", messageId: "msg_11" })
    expect(requests.map((r) => `${r.method} ${r.url.pathname}`)).toEqual([
      "GET /api/agent",
      "POST /api/session/ses_1/agent",
      "POST /api/session/ses_1/prompt",
      "GET /api/agent",
      "GET /api/plugin",
      "GET /api/agent",
      "POST /api/session/ses_1/agent",
      "POST /api/session/ses_1/prompt",
    ])
  })

  test("stops between context messages when the runtime changes", async () => {
    responses.push(() => {
      runtimeKey = "other"
      return json({ id: "syn_1" })
    })
    await expect(
      opencodeClient.sendMessage({
        runtimeKey: "test-runtime",
        id: "ses_1",
        providerID: "openai",
        text: "hello",
        context: [{ text: "one" }, { text: "two" }],
      }),
    ).rejects.toThrow("runtime changed")
    expect(requests.map((r) => r.url.pathname)).toEqual(["/api/session/ses_1/synthetic"])
  })

  // OpenCode's commit deletes everything admitted past the revert's boundary (#6244).
  test("commits a staged revert once, before the first context message, and only when there is one", async () => {
    responses.push(noContent(), json({ id: "syn_1" }), json({ id: "syn_2" }), json({ id: "msg_1" }), noContent(), json({ id: "syn_3" }), noContent(), json({ id: "msg_2" }))
    const commitRevert = () => opencodeClient.commitRevert("ses_1")
    await opencodeClient.sendMessage({ id: "ses_1", providerID: "openai", text: "", context: [{ text: "a" }, { text: "b" }], commitRevert })
    await opencodeClient.sendCommand({ id: "ses_1", command: "review", context: [{ text: "c" }], commitRevert })
    await opencodeClient.sendMessage({ id: "ses_1", providerID: "openai", text: "plain", commitRevert })
    expect(requests.map((r) => r.url.pathname.split("/").pop())).toEqual(["commit", "synthetic", "synthetic", "prompt", "commit", "synthetic", "command", "prompt"])
  })
})

describe("sendMessage with inline skills", () => {
  const skillInfo = (id: string, name = id) => ({ id, name, path: `/skills/${id}/SKILL.md`, content: "body" })
  const instructionFor = (names: readonly string[]) => (names.length ? `use: ${names.join(",")}` : null)

  test("attaches known skills to the prompt by id, without an instruction", async () => {
    responses.push(json({ location: { directory: "/repo/app" }, data: [skillInfo("deploy"), skillInfo("code-audit", "audit")] }), json({ id: "msg_1" }))
    await opencodeClient.sendMessage({
      id: "ses_1",
      providerID: "openai",
      text: "/audit then /deploy",
      messageId: "msg_1",
      delivery: "steer",
      directory: "/repo/app",
      skills: { names: ["audit", "deploy"], instructionFor },
    })
    expect(requests.map((r) => `${r.method} ${r.url.pathname}`)).toEqual(["GET /api/plugin", "GET /api/skill", "POST /api/session/ses_1/prompt"])
    expect(requests[2].body).toEqual({
      id: "msg_1",
      text: "/audit then /deploy",
      skills: [{ id: "code-audit" }, { id: "deploy" }],
      delivery: "steer",
    })
  })

  test("names OpenCode does not list fall back to an instruction admitted before the prompt", async () => {
    responses.push(json({ location: { directory: "/repo/app" }, data: [skillInfo("deploy")] }), json({ id: "syn_1" }), json({ id: "msg_1" }))
    await opencodeClient.sendMessage({
      id: "ses_1",
      providerID: "openai",
      text: "x",
      messageId: "msg_1",
      skills: { names: ["deploy", "ghost"], instructionFor },
    })
    expect(requests.map((r) => r.url.pathname)).toEqual(["/api/plugin", "/api/skill", "/api/session/ses_1/synthetic", "/api/session/ses_1/prompt"])
    expect(requests[2].body).toMatchObject({ text: "use: ghost", resume: false })
    expect(requests[3].body).toMatchObject({ skills: [{ id: "deploy" }] })
  })

  test("a failed skill list still sends, naming every skill in the instruction", async () => {
    responses.push(json({ _tag: "UnknownError", message: "boom" }, 500), json({ id: "syn_1" }), json({ id: "msg_1" }))
    await opencodeClient.sendMessage({
      id: "ses_1",
      providerID: "openai",
      text: "x",
      messageId: "msg_1",
      skills: { names: ["deploy"], instructionFor },
    })
    expect(requests.map((r) => r.url.pathname)).toEqual(["/api/plugin", "/api/skill", "/api/session/ses_1/synthetic", "/api/session/ses_1/prompt"])
    expect(requests[2].body).toMatchObject({ text: "use: deploy" })
    const promptBody = requests[3].body
    expect(typeof promptBody === "object" && promptBody !== null && "skills" in promptBody).toBe(false)
  })

  test("a skill removed before the prompt resends the same message with the instruction", async () => {
    responses.push(
      json({ location: { directory: "/repo/app" }, data: [skillInfo("deploy")] }),
      json({ _tag: "InvalidRequestError", message: "Skill not found: deploy", field: "skills" }, 400),
      json({ id: "syn_1" }),
      json({ id: "msg_1" }),
    )
    const id = await opencodeClient.sendMessage({
      id: "ses_1",
      providerID: "openai",
      text: "x",
      messageId: "msg_1",
      skills: { names: ["deploy"], instructionFor },
    })
    expect(id).toBe("msg_1")
    expect(requests.map((r) => r.url.pathname)).toEqual([
      "/api/plugin",
      "/api/skill",
      "/api/session/ses_1/prompt",
      "/api/session/ses_1/synthetic",
      "/api/session/ses_1/prompt",
    ])
    expect(requests[2].body).toMatchObject({ id: "msg_1", skills: [{ id: "deploy" }] })
    expect(requests[3].body).toMatchObject({ text: "use: deploy" })
    expect(requests[4].body).toEqual({ id: "msg_1", text: "x" })
  })

  test("each skill instruction goes out under the id its missing names give it", async () => {
    responses.push(
      json({ location: { directory: "/repo/app" }, data: [skillInfo("deploy")] }),
      json({ id: "syn_1" }),
      json({ _tag: "InvalidRequestError", message: "Skill not found: deploy", field: "skills" }, 400),
      json({ id: "syn_2" }),
      json({ id: "msg_1" }),
    )
    await opencodeClient.sendMessage({
      id: "ses_1",
      providerID: "openai",
      text: "x",
      messageId: "msg_1",
      skills: { names: ["deploy", "ghost"], instructionFor, instructionId: (names: readonly string[]) => `msg_instruction_${names.join("_")}` },
    })
    const instructions = requests.filter((r) => r.url.pathname.endsWith("/synthetic")).map((r) => r.body)
    expect(instructions).toMatchObject([
      { id: "msg_instruction_ghost", text: "use: ghost" },
      { id: "msg_instruction_deploy", text: "use: deploy" },
    ])
  })

  test("a skill removed while OpenCode was unreachable still falls back to the instruction", onIdleClock(async () => {
    responses.push(
      json({ location: { directory: "/repo/app" }, data: [skillInfo("deploy")] }),
      unreachable(),
      json({ _tag: "InvalidRequestError", message: "Skill not found: deploy", field: "skills" }, 400),
      json({ id: "syn_1" }),
      json({ id: "msg_1" }),
    )
    const id = await opencodeClient.sendMessage({
      id: "ses_1",
      providerID: "openai",
      text: "x",
      messageId: "msg_1",
      skills: { names: ["deploy"], instructionFor },
    })
    expect(id).toBe("msg_1")
    expect(requests.map((r) => r.url.pathname)).toEqual([
      "/api/plugin",
      "/api/skill",
      "/api/session/ses_1/prompt",
      "/api/session/ses_1/prompt",
      "/api/session/ses_1/synthetic",
      "/api/session/ses_1/prompt",
    ])
    expect(requests[5].body).toEqual({ id: "msg_1", text: "x" })
  }))

  test("other prompt rejections are not retried", async () => {
    responses.push(json({ location: { directory: "/repo/app" }, data: [skillInfo("deploy")] }), json({ _tag: "InvalidRequestError", message: "Attachment too big", field: "files" }, 400))
    await expect(
      opencodeClient.sendMessage({ id: "ses_1", providerID: "openai", text: "x", skills: { names: ["deploy"], instructionFor } }),
    ).rejects.toThrow()
    expect(requests.map((r) => r.url.pathname)).toEqual(["/api/plugin", "/api/skill", "/api/session/ses_1/prompt"])
  })
})

describe("sendCommand", () => {
  test("switches model and agent, then runs the command", async () => {
    responses.push(agentList("build"), noContent(), noContent(), noContent())
    await opencodeClient.sendCommand({
      runtimeKey: "test-runtime",
      id: "ses_1",
      model: { id: "m", providerID: "openai" },
      agent: "build",
      command: "review",
      arguments: "src",
    })
    expect(requests.map((r) => r.url.pathname)).toEqual([
      "/api/agent",
      "/api/session/ses_1/model",
      "/api/session/ses_1/agent",
      "/api/session/ses_1/command",
    ])
    expect(requests[3].body).toMatchObject({ name: "review", text: "src" })
  })

  test("refuses a command for an agent the session's folder does not have", async () => {
    responses.push(agentList("build"))
    await expect(
      opencodeClient.sendCommand({ id: "ses_1", model: { id: "m", providerID: "openai" }, agent: "stock", command: "review" }),
    ).rejects.toBeInstanceOf(AgentUnavailableError)
    expect(requests.map((r) => r.url.pathname)).toEqual(["/api/agent"])
  })

  test("stops after the model switch when the runtime changes mid-command", async () => {
    responses.push(agentList("build"), () => {
      runtimeKey = "other"
      return noContent()
    })
    await expect(
      opencodeClient.sendCommand({
        runtimeKey: "test-runtime",
        id: "ses_1",
        model: { id: "m", providerID: "openai" },
        agent: "build",
        command: "review",
      }),
    ).rejects.toThrow("runtime changed")
    expect(requests.map((r) => r.url.pathname)).toEqual(["/api/agent", "/api/session/ses_1/model"])
  })

  test("stops before the command when the runtime changes after the agent switch", async () => {
    responses.push(agentList("build"), () => {
      runtimeKey = "other"
      return noContent()
    })
    await expect(
      opencodeClient.sendCommand({ runtimeKey: "test-runtime", id: "ses_1", agent: "build", command: "review" }),
    ).rejects.toThrow("runtime changed")
    expect(requests.map((r) => r.url.pathname)).toEqual(["/api/agent", "/api/session/ses_1/agent"])
  })
})

describe("server capabilities", () => {
  test("keeps capability authority per runtime and starts unknown after a reconnect", async () => {
    const capabilities = new ServerCapabilities()
    runtimeKey = "rewind-bundled"
    expect(capabilities.has(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBeUndefined()
    responses.push(json({ compatibility: { capabilities: [CONVERSATION_ONLY_REWIND_CAPABILITY] } }))
    expect(await capabilities.supports(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBe(true)

    runtimeKey = "rewind-stock"
    expect(capabilities.has(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBeUndefined()
    responses.push(json({ compatibility: { capabilities: [], pendingCapabilities: [] } }))
    expect(await capabilities.supports(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBe(false)

    runtimeKey = "rewind-bundled"
    expect(capabilities.has(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBe(true)
    capabilities.invalidate()
    expect(capabilities.has(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBeUndefined()
  })

  test("leaves rewind to the route on a server that predates capability reporting, and nothing else", async () => {
    const capabilities = new ServerCapabilities()
    runtimeKey = "rewind-legacy"
    expect(capabilities.read(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBeUndefined()
    responses.push(json({ compatibility: { capabilities: [] } }))
    expect(await capabilities.resolve(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBe(true)
    expect(await capabilities.supports("api.message-part-shells.v1")).toBe(false)
  })

  test("same-runtime client reconnect invalidates and relearns the active capability", async () => {
    runtimeKey = "rewind-client-reconnect"
    responses.push(json({ compatibility: { capabilities: [CONVERSATION_ONLY_REWIND_CAPABILITY] } }))
    serverCapabilities.learn()
    await settle()
    expect(serverCapabilities.read(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBe(true)
    const before = serverCapabilities.revision()

    opencodeClient.reconnectToRuntimeBaseUrl()
    expect(serverCapabilities.read(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBeUndefined()
    expect(serverCapabilities.revision() > before).toBe(true)
    responses.push(json({ compatibility: { capabilities: [], pendingCapabilities: [] } }))
    expect(await serverCapabilities.resolve(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBe(false)
  })

  test("reads the rewind capability from the machine that owns the session directory", async () => {
    const capabilities = new ServerCapabilities()
    runtimeKey = "rewind-machines"
    responses.push(
      json({ compatibility: { capabilities: [CONVERSATION_ONLY_REWIND_CAPABILITY] } }),
      json({ compatibility: { capabilities: [], pendingCapabilities: [] } }),
    )
    expect(await capabilities.supports(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBe(true)
    expect(await capabilities.supports(CONVERSATION_ONLY_REWIND_CAPABILITY, "/nodes/aaaaaaaaaaaa/repo")).toBe(false)
    expect(requests.map((request) => request.url.pathname)).toEqual([
      "/api/version", "/api/openchamber/node/version",
    ])

    capabilities.invalidateLocation("/nodes/aaaaaaaaaaaa")
    expect(capabilities.read(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBe(true)
    expect(capabilities.read(CONVERSATION_ONLY_REWIND_CAPABILITY, "/nodes/aaaaaaaaaaaa/repo")).toBeUndefined()

    capabilities.invalidate()
    expect(capabilities.read(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBeUndefined()
    expect(capabilities.read(CONVERSATION_ONLY_REWIND_CAPABILITY, "/nodes/aaaaaaaaaaaa/repo")).toBeUndefined()
  })

  test("reads isolated-space rewind capability from the space rather than inheriting the host", async () => {
    const capabilities = new ServerCapabilities()
    runtimeKey = "rewind-space-isolation-a"
    const spaceDir = "/spaces/a1b2c3d4e5f6/repo"
    responses.push(
      json({ compatibility: { capabilities: [CONVERSATION_ONLY_REWIND_CAPABILITY] } }),
      json({ compatibility: { capabilities: [], pendingCapabilities: [] } }),
    )
    expect(await capabilities.resolve(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBe(true)
    expect(await capabilities.resolve(CONVERSATION_ONLY_REWIND_CAPABILITY, spaceDir)).toBe(false)
    expect(requests.map((request) => request.url.pathname)).toEqual([
      "/api/version", "/api/spaces/a1b2c3d4e5f6/version",
    ])

    capabilities.invalidateLocation("/spaces/a1b2c3d4e5f6")
    expect(capabilities.read(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBe(true)
    expect(capabilities.read(CONVERSATION_ONLY_REWIND_CAPABILITY, spaceDir)).toBeUndefined()

    requests.length = 0
    runtimeKey = "rewind-space-isolation-b"
    responses.push(
      json({ compatibility: { capabilities: [], pendingCapabilities: [] } }),
      json({ compatibility: { capabilities: [CONVERSATION_ONLY_REWIND_CAPABILITY] } }),
    )
    expect(await capabilities.resolve(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBe(false)
    expect(await capabilities.resolve(CONVERSATION_ONLY_REWIND_CAPABILITY, spaceDir)).toBe(true)
    expect(requests.map((request) => request.url.pathname)).toEqual([
      "/api/version", "/api/spaces/a1b2c3d4e5f6/version",
    ])
  })

  test("recovers from transient 503 and network errors without an SSE disconnect", async () => {
    jest.useFakeTimers()
    const capabilities = new ServerCapabilities()
    let stop: () => void = () => undefined
    try {
      runtimeKey = "rewind-transient-503"
      stop = capabilities.subscribe(() => undefined)
      responses.push(
        new Response("unavailable", { status: 503 }),
        json({ compatibility: { capabilities: [CONVERSATION_ONLY_REWIND_CAPABILITY] } }),
      )
      capabilities.learn()
      await settle()
      expect(capabilities.read(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBeUndefined()

      jest.advanceTimersByTime(1_000)
      await settle()
      expect(capabilities.read(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBe(true)
      stop()

      runtimeKey = "rewind-transient-network"
      stop = capabilities.subscribe(() => undefined)
      responses.push(
        new Error("temporary network failure"),
        json({ compatibility: { capabilities: [], pendingCapabilities: [] } }),
      )
      capabilities.learn()
      await settle()
      expect(capabilities.read(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBeUndefined()

      jest.advanceTimersByTime(1_000)
      await settle()
      expect(capabilities.read(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBe(false)
    } finally {
      stop()
      jest.useRealTimers()
    }
  })

  test("keeps pending startup capabilities unknown until OpenCode is ready and then transitions cleanly", async () => {
    jest.useFakeTimers()
    const capabilities = new ServerCapabilities()
    runtimeKey = "rewind-pending-startup"
    const stop = capabilities.subscribe(() => undefined)
    try {
      responses.push(
        json({
          compatibility: {
            capabilities: ["api.message-part-shells.v1"],
            pendingCapabilities: [CONVERSATION_ONLY_REWIND_CAPABILITY],
          },
        }),
        json({
          compatibility: {
            capabilities: ["api.message-part-shells.v1", CONVERSATION_ONLY_REWIND_CAPABILITY],
          },
        }),
      )
      capabilities.learn()
      await settle()
      expect(capabilities.read("api.message-part-shells.v1")).toBe(true)
      expect(capabilities.read(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBeUndefined()

      jest.advanceTimersByTime(1_000)
      await settle()
      expect(capabilities.read(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBe(true)
    } finally {
      stop()
      jest.useRealTimers()
    }
  })

  test("aborts a stalled capability request, clears in-flight state, and recovers on retry", async () => {
    jest.useFakeTimers()
    const capabilities = new ServerCapabilities()
    runtimeKey = "rewind-stalled-fetch"
    const stop = capabilities.subscribe(() => undefined)
    try {
      responses.push(
        () => new Promise<Response>(() => undefined),
        json({ compatibility: { capabilities: [CONVERSATION_ONLY_REWIND_CAPABILITY], pendingCapabilities: [] } }),
      )
      capabilities.learn()
      await settle()
      expect(capabilities.read(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBeUndefined()

      // Past abort deadline + first backoff retry window, the stalled fetch must be aborted and retried.
      jest.advanceTimersByTime(15_000)
      await settle()
      jest.advanceTimersByTime(1_000)
      await settle()
      expect(capabilities.read(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBe(true)
    } finally {
      stop()
      jest.useRealTimers()
    }
  })

  test("cancels a closed space's retry timer even while a host subscriber remains mounted", async () => {
    jest.useFakeTimers()
    const capabilities = new ServerCapabilities()
    runtimeKey = "rewind-scoped-retry"
    const spaceDir = "/spaces/b2c3d4e5f6a1/repo"
    const stopHost = capabilities.subscribe(() => undefined)
    const stopSpace = capabilities.subscribe(() => undefined, spaceDir)
    try {
      responses.push(
        json({ compatibility: { capabilities: [CONVERSATION_ONLY_REWIND_CAPABILITY], pendingCapabilities: [] } }),
        new Response("unavailable", { status: 503 }),
        json({ compatibility: { capabilities: [CONVERSATION_ONLY_REWIND_CAPABILITY], pendingCapabilities: [] } }),
      )
      capabilities.learn()
      capabilities.learn(spaceDir)
      await settle()
      expect(requests.map((r) => r.url.pathname)).toEqual(["/api/version", "/api/spaces/b2c3d4e5f6a1/version"])

      // Close the space chat while the host chat remains subscribed.
      stopSpace()
      jest.advanceTimersByTime(15_000)
      await settle()
      expect(requests.filter((r) => r.url.pathname === "/api/spaces/b2c3d4e5f6a1/version")).toHaveLength(1)
    } finally {
      stopHost()
      jest.useRealTimers()
    }
  })

  test("marks a 404 version response as authoritatively unsupported and cancels non-2xx response bodies", async () => {
    const capabilities = new ServerCapabilities()
    const trackedBody = () => {
      let cancelled = false
      const body = new ReadableStream({
        start(controller) { controller.enqueue(new TextEncoder().encode("error body")) },
        cancel() { cancelled = true },
      })
      return { body, isCancelled: () => cancelled }
    }

    runtimeKey = "rewind-404-authoritative"
    const body404 = trackedBody()
    responses.push(new Response(body404.body, { status: 404 }))
    expect(await capabilities.resolve(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBe(false)
    expect(body404.isCancelled()).toBe(true)

    runtimeKey = "rewind-503-cancel"
    const body503 = trackedBody()
    responses.push(new Response(body503.body, { status: 503 }))
    expect(await capabilities.resolve(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBeUndefined()
    expect(body503.isCancelled()).toBe(true)
  })

  test("keeps failed and malformed capability reads unknown", async () => {
    const capabilities = new ServerCapabilities()
    runtimeKey = "rewind-failed"
    responses.push(new Error("offline"))
    expect(await capabilities.supports(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBe(false)
    expect(capabilities.has(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBeUndefined()

    runtimeKey = "rewind-malformed"
    responses.push(json({ compatibility: {} }))
    expect(await capabilities.supports(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBe(false)
    expect(capabilities.has(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBeUndefined()
  })

  test("a same-runtime invalidation retries an unknown read and publishes true-to-false transitions", async () => {
    const capabilities = new ServerCapabilities()
    runtimeKey = "rewind-same-runtime"
    responses.push(new Error("offline"))
    expect(await capabilities.resolve(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBeUndefined()
    expect(capabilities.revision()).toBe(0)

    capabilities.invalidate()
    expect(capabilities.revision()).toBe(1)
    responses.push(json({ compatibility: { capabilities: [CONVERSATION_ONLY_REWIND_CAPABILITY] } }))
    expect(await capabilities.resolve(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBe(true)

    capabilities.invalidate()
    expect(capabilities.revision()).toBe(2)
    responses.push(json({ compatibility: { capabilities: [], pendingCapabilities: [] } }))
    expect(await capabilities.resolve(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBe(false)
  })

  test("drops a capability response from before a same-runtime reconnect", async () => {
    const capabilities = new ServerCapabilities()
    runtimeKey = "rewind-reconnect"
    let answer!: (response: Response) => void
    responses.push(() => new Promise<Response>((resolve) => { answer = resolve }))
    capabilities.learn()
    await settle()
    capabilities.invalidate()
    responses.push(json({ compatibility: { capabilities: [], pendingCapabilities: [] } }))
    expect(await capabilities.supports(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBe(false)
    answer(json({ compatibility: { capabilities: [CONVERSATION_ONLY_REWIND_CAPABILITY] } }))
    await settle()
    expect(capabilities.has(CONVERSATION_ONLY_REWIND_CAPABILITY)).toBe(false)
  })
})

describe("messages and config", () => {
  test("getSessionMessages projects a page into domain messages and parts", async () => {
    responses.push(
      json({
        data: [
          { id: "msg_u", type: "user", time: { created: 1 }, text: "hi" },
          {
            id: "msg_a",
            type: "assistant",
            time: { created: 2, completed: 3 },
            agent: "build",
            model: { id: "m", providerID: "p" },
            content: [{ type: "text", text: "hello" }],
          },
        ],
        cursor: { previous: "p1" },
      }),
    )
    const page = await opencodeClient.getSessionMessages("ses_1", { limit: 20, order: "asc" })
    expect(requests[0].url.pathname).toBe("/api/session/ses_1/message")
    expect(requests[0].url.searchParams.get("limit")).toBe("20")
    expect(requests[0].url.searchParams.get("order")).toBe("asc")
    expect(page.items.map((item: { info: { role: string } }) => item.info.role)).toEqual(["user", "assistant"])
    expect(page.items[0].parts[0]).toMatchObject({ type: "text", text: "hi", id: "msg_u:text:0" })
    expect(page.items[1].parts[0]).toMatchObject({ type: "text", text: "hello", id: "msg_a:text:0" })
    expect(page.cursor).toEqual({ previous: "p1" })
  })

  test("a page shorter than the limit drops the next cursor the server still attaches", async () => {
    responses.push(json({
      data: [{ id: "msg_only", type: "user", time: { created: 1 }, text: "hi" }],
      cursor: { previous: "p1", next: "n1" },
    }))
    const short = await opencodeClient.getSessionMessages("ses_1", { limit: 20 })
    expect(short.cursor).toEqual({ previous: "p1" })

    responses.push(json({
      data: [{ id: "msg_only", type: "user", time: { created: 1 }, text: "hi" }],
      cursor: { previous: "p1", next: "n1" },
    }))
    const full = await opencodeClient.getSessionMessages("ses_1", { limit: 1 })
    expect(full.cursor).toEqual({ previous: "p1", next: "n1" })
  })

  test("a cold short page keeps its continuation only when the responding server confirms the cut", async () => {
    runtimeKey = "cold-window-host"
    responses.push(json({ compatibility: { capabilities: ["api.message-part-shells.v1", "api.cold-message-window.v1"] } }))
    const short = { data: [{ id: "msg_only", type: "user", time: { created: 1 }, text: "hi" }], cursor: { next: "n1" } }
    responses.push(json({ ...short, openchamberColdWindow: true }), json(short))
    const options = { limit: 200, partShells: true, coldWindow: true }
    expect((await opencodeClient.getSessionMessages("ses_1", options)).cursor).toEqual({ next: "n1" })
    expect((await opencodeClient.getSessionMessages("ses_1", options)).cursor).toEqual({})
    expect(requests.filter((request) => request.url.pathname.endsWith("/message"))
      .map((request) => request.headers.get("x-openchamber-part-shells"))).toEqual(["v1,cold-window", "v1,cold-window"])
  })

  test("asks for shelled pages only from a server that lists the capability, and stops when the header is refused", async () => {
    const pageRequests = () => requests.filter((request) => request.url.pathname === "/api/session/ses_1/message")
    const learnCapability = async (capabilities: string[]) => {
      responses.push(json({ compatibility: { capabilities } }))
      opencodeClient.learnMessagePageShellsSupport()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }

    runtimeKey = "shells-old-server"
    await learnCapability(["api.health.v1"])
    responses.push(json({ data: [], cursor: {} }))
    await opencodeClient.getSessionMessages("ses_1", { limit: 20, partShells: true })
    expect(pageRequests().map((request) => request.headers.get("x-openchamber-part-shells"))).toEqual([null])

    requests.length = 0
    runtimeKey = "shells-refused-header"
    await learnCapability(["api.message-part-shells.v1"])
    // The first page's header is refused on the way (CORS, a proxy); the
    // plain page works, so later pages are plain too.
    responses.push(new TypeError("Failed to fetch"), json({ data: [], cursor: {} }), json({ data: [], cursor: {} }))
    await opencodeClient.getSessionMessages("ses_1", { limit: 20, partShells: true })
    await opencodeClient.getSessionMessages("ses_1", { limit: 20, partShells: true })
    expect(pageRequests().map((request) => request.headers.get("x-openchamber-part-shells"))).toEqual(["v1", null, null])
  })

  test("negotiates shell support once per machine across its directories", async () => {
    runtimeKey = "mixed-machine-versions"
    const page = () => json({ data: [], cursor: {} })
    const supported = "/nodes/aaaaaaaaaaaa"
    const old = "/nodes/bbbbbbbbbbbb"
    responses.push(json({ compatibility: { capabilities: ["api.message-part-shells.v1"] } }), page(),
      json({ compatibility: { capabilities: [] } }), page(), page())
    for (const directory of [`${supported}/repo`, `${old}/repo`, `${supported}/other`]) {
      await opencodeClient.getSessionMessages("ses_1", { partShells: true }, directory)
    }
    expect(requests.filter((r) => r.url.pathname.endsWith("/message")).map((r) => r.headers.get("x-openchamber-part-shells"))).toEqual([null, null, "v1"])
    expect(requests.filter((r) => r.url.pathname.endsWith("/node/version"))).toHaveLength(2)
  })

  test("does not hold the machine's first page behind a slow version response", async () => {
    runtimeKey = "slow-version-machine"
    let finish!: (result: Response) => void
    const probe = new Promise<Response>((resolve) => { finish = resolve })
    responses.push(() => probe, json({ data: [], cursor: {} }))
    const page = await opencodeClient.getSessionMessages("ses_1", { partShells: true }, "/nodes/cccccccccccc/repo")
    expect(page.items).toEqual([])
    expect(requests.map((r) => r.url.pathname)).toEqual(["/api/openchamber/node/version", "/api/session/ses_1/message"])
    finish(json({ compatibility: { capabilities: ["api.message-part-shells.v1"] } }))
  })

  describe("a page asked before the capability is known", () => {
    const shellsHeaders = () => requests
      .filter((request) => request.url.pathname === "/api/session/ses_1/message")
      .map((request) => request.headers.get("x-openchamber-part-shells"))
    const capable = () => json({ compatibility: { capabilities: ["api.message-part-shells.v1"] } })
    const emptyPage = () => json({ data: [], cursor: {} })
    // A macrotask: every request the client would send without waiting is out by then.
    const pendingCheck = () => {
      let answer: (response: Response) => void = () => undefined
      responses.push(() => new Promise<Response>((resolve) => { answer = resolve }))
      return (response: Response) => answer(response)
    }

    test("waits for the check and asks for shells", async () => {
      runtimeKey = "shells-first-page"
      responses.push(capable(), emptyPage())
      await opencodeClient.getSessionMessages("ses_1", { limit: 20, partShells: true })
      expect(shellsHeaders()).toEqual(["v1"])
    })

    test("waits once per check for a check that does not answer", async () => {
      runtimeKey = "shells-hung-check"
      jest.useFakeTimers()
      try {
        const answer = pendingCheck()
        opencodeClient.learnMessagePageShellsSupport()
        responses.push(emptyPage(), emptyPage(), emptyPage())
        const first = opencodeClient.getSessionMessages("ses_1", { limit: 20, partShells: true })
        await settle()
        expect(shellsHeaders()).toEqual([])
        jest.advanceTimersByTime(5_000)
        await first
        // The bound has passed, so the next page goes out without waiting again.
        const second = opencodeClient.getSessionMessages("ses_1", { limit: 20, partShells: true })
        await settle()
        expect(shellsHeaders()).toEqual([null, null])
        await second
        answer(capable())
        await settle()
        await opencodeClient.getSessionMessages("ses_1", { limit: 20, partShells: true })
        expect(shellsHeaders()).toEqual([null, null, "v1"])
      } finally {
        jest.useRealTimers()
      }
    })

    test("is dropped when the runtime changes during the wait", async () => {
      runtimeKey = "shells-switch-from"
      const answer = pendingCheck()
      const page = opencodeClient.getSessionMessages("ses_1", { limit: 20, partShells: true })
      await settle()
      runtimeKey = "shells-switch-to"
      answer(capable())
      await expect(page).rejects.toThrow("Runtime instance changed")
      expect(shellsHeaders()).toEqual([])
    })
  })

  test("a page lost to a relay tunnel drop keeps asking for shelled pages", async () => {
    const pageRequests = () => requests.filter((request) => request.url.pathname === "/api/session/ses_1/message")
    runtimeKey = "shells-relay"
    responses.push(json({ compatibility: { capabilities: ["api.message-part-shells.v1"] } }))
    opencodeClient.learnMessagePageShellsSupport()
    await new Promise((resolve) => setTimeout(resolve, 0))
    const tunnel: RelayTunnelClient = {
      async fetch() { throw new Error("the client routes through runtimeFetch") },
      openWebSocket() { throw new Error("no sockets here") },
      getStatus: () => ({ state: "connected" }),
      subscribeStatus: () => () => undefined,
      retry: () => undefined,
      close: () => undefined,
    }
    adoptRelayTunnel({ relayUrl: "wss://relay.test", serverId: "fixture", hostEncPubJwk: {} }, tunnel)
    try {
      responses.push(new Error("relay tunnel reset: relay keepalive timeout"), json({ data: [], cursor: {} }))
      await expect(opencodeClient.getSessionMessages("ses_1", { limit: 20, partShells: true })).rejects.toThrow("transport failure")
      await opencodeClient.getSessionMessages("ses_1", { limit: 20, partShells: true })
      expect(pageRequests().map((request) => request.headers.get("x-openchamber-part-shells"))).toEqual(["v1", "v1"])
    } finally {
      deactivateRelayTunnel()
    }
  })

  test("a cursor is never combined with an order", async () => {
    responses.push(json({ data: [], cursor: {} }))
    await opencodeClient.getSessionMessages("ses_1", { cursor: "abc", order: "asc" })
    expect(requests[0].url.searchParams.get("cursor")).toBe("abc")
    expect(requests[0].url.searchParams.has("order")).toBe(false)
  })

  test("getConfig folds documents and serves the fold from cache", async () => {
    responses.push(
      json([
        { type: "document", path: "/g.json", info: { model: "a", agents: { build: {} } } },
        { type: "document", path: "/p.json", info: { model: "b" } },
      ]),
    )
    const first = await opencodeClient.getConfig("/repo/app")
    const second = await opencodeClient.getConfig("/repo/app")
    expect(first).toEqual({ model: "b", agents: { build: {} } })
    expect(second).toBe(first)
    expect(requests).toHaveLength(1)
  })

  test("getProvidersForConfig gathers providers, models, and the default", async () => {
    const answer = (request: CapturedRequest) =>
      request.url.pathname === "/api/provider"
        ? json({ location: {}, data: [{ id: "openai", name: "OpenAI" }] })
        : request.url.pathname === "/api/model"
          ? json({ location: {}, data: [{ id: "openai/x", modelID: "x", providerID: "openai" }] })
          : json({ location: {}, data: { id: "openai/x", modelID: "x", providerID: "openai" } })
    responses.push(answer, answer, answer)
    const catalog = await opencodeClient.getProvidersForConfig("/repo/app")
    expect(catalog.providers).toEqual([{ id: "openai", name: "OpenAI" }])
    expect(catalog.models).toHaveLength(1)
    expect(catalog.default).toEqual({ id: "x", providerID: "openai" })
    // Without types OpenCode lists chat models only, and an image-only provider
    // would vanish from Settings → Providers.
    const modelList = requests.find((request) => request.url.pathname === "/api/model")
    expect(modelList?.url.searchParams.getAll("types")).toEqual(["chat", "image"])
  })

  test("getProvidersForConfig names the Zen provider OpenCode Zen, whatever Console workspace OpenCode puts in front", async () => {
    const providers = [
      { id: "opencode", integrationID: "opencode", name: "Personal OC / OpenCode" },
      { id: "opencode-go", integrationID: "opencode", name: "OpenCode Go" },
      { id: "console-google", integrationID: "opencode", name: "Personal OC / Google" },
    ]
    const answer = (request: CapturedRequest) =>
      request.url.pathname === "/api/provider"
        ? json({ location: {}, data: providers })
        : request.url.pathname === "/api/model"
          ? json({ location: {}, data: [] })
          : json({ location: {}, data: null })
    responses.push(answer, answer, answer)
    const catalog = await opencodeClient.getProvidersForConfig("/repo/zen")
    expect(catalog.providers?.map((provider: { name: string }) => provider.name)).toEqual(["OpenCode Zen", "OpenCode Go", "Personal OC / Google"])
  })

  for (const { label, variants } of [
    { label: "missing", variants: undefined },
    { label: "null", variants: null },
    { label: "keyed object", variants: { default: {} } },
  ]) {
    test(`a live model catalog with ${label} variants can be read by the chat renderer`, async () => {
      const model = { id: "opencode-go/glm-5.3-flash", modelID: "glm-5.3-flash", providerID: "opencode-go", variants }
      const answer = (request: CapturedRequest) =>
        request.url.pathname === "/api/provider"
          ? json({ location: {}, data: [{ id: "opencode-go", name: "OpenCode Go" }] })
          : request.url.pathname === "/api/model"
            ? json({ location: {}, data: [model] })
            : json({ location: {}, data: model })
      responses.push(answer, answer, answer)

      const catalog = await opencodeClient.getProvidersForConfig("/repo/app")
      expect(catalog.models[0]?.variants.map((variant: { id: string }) => variant.id) ?? []).toEqual([])
      expect(catalog.models[0]).toEqual({ ...model, variants: [] })
    })
  }

  test("a live model catalog keeps variant ids and settings from valid arrays", async () => {
    const variants = [{ id: "high", settings: { reasoningEffort: "high" } }, { id: "low", settings: {} }]
    const model = { id: "opencode-go/glm-5.3-flash", modelID: "glm-5.3-flash", providerID: "opencode-go", variants }
    const answer = (request: CapturedRequest) =>
      request.url.pathname === "/api/provider"
        ? json({ location: {}, data: [] })
        : request.url.pathname === "/api/model"
          ? json({ location: {}, data: [model] })
          : json({ location: {}, data: model })
    responses.push(answer, answer, answer)

    const catalog = await opencodeClient.getProvidersForConfig("/repo/app")
    expect(catalog.models[0]?.variants.map((variant: { id: string }) => variant.id)).toEqual(["high", "low"])
    expect(catalog.models[0]).toEqual(model)
  })

  test("loads an available model catalog with variants from a runtime without location plugins", async () => {
    const location = { directory: "/repo/app" }
    const variants = [{ id: "high", settings: { reasoningEffort: "high" } }, { id: "low", settings: {} }]
    const provider = { id: "anthropic", name: "Anthropic", activation: "enabled" }
    const model = { id: "anthropic/claude", modelID: "claude", providerID: "anthropic", enabled: true, variants }
    pluginList = () => json({ location, data: [] })
    const answer = (request: CapturedRequest) => {
      switch (request.url.pathname) {
        case "/api/debug/location": return json([])
        case "/api/model": return json({ location, data: [model] })
        case "/api/model/default": return json({ location, data: model })
        case "/api/provider": return json({ location, data: [provider] })
        default: return json({}, 404)
      }
    }
    responses.push(answer, answer, answer, answer)

    expect(await opencodeClient.getProvidersForConfig(location.directory)).toEqual({
      providers: [provider],
      models: [model],
      default: { id: "claude", providerID: "anthropic" },
    })
  }, 8_000)

  test("waits for native location plugins instead of publishing a partial cold model catalog", async () => {
    const location = { directory: "/repo/app" }
    const provider = { id: "anthropic", name: "Anthropic" }
    const model = { id: "anthropic/claude", modelID: "claude", providerID: "anthropic", variants: [] }
    const partialModel = { ...model, modelID: "early" }
    let activated = false
    let pluginReads = 0
    pluginList = () => {
      activated = ++pluginReads > 1
      return activated ? activatedPlugins() : json({ location, data: [] })
    }
    const answer = (request: CapturedRequest) => {
      const modelAtRead = activated ? model : partialModel
      switch (request.url.pathname) {
        case "/api/debug/location": return json([location])
        case "/api/model": return json({ location, data: [modelAtRead] })
        case "/api/model/default": return json({ location, data: modelAtRead })
        case "/api/provider": return json({ location, data: [provider] })
        default: return json({}, 404)
      }
    }
    responses.push(answer, answer, answer, answer)

    expect(await opencodeClient.getProvidersForConfig(location.directory)).toEqual({
      providers: [provider],
      models: [model],
      default: { id: "claude", providerID: "anthropic" },
    })
  })

  test("keeps polling native plugins while the location inventory request hangs", async () => {
    const location = { directory: "/repo/app" }
    const provider = { id: "anthropic", name: "Anthropic" }
    const model = { id: "anthropic/claude", modelID: "claude", providerID: "anthropic", variants: [] }
    let pluginReads = 0
    pluginList = () => ++pluginReads > 1 ? activatedPlugins() : json({ location, data: [] })
    const answer = (request: CapturedRequest) => {
      switch (request.url.pathname) {
        case "/api/debug/location": return HANG
        case "/api/model": return json({ location, data: [model] })
        case "/api/model/default": return json({ location, data: model })
        case "/api/provider": return json({ location, data: [provider] })
        default: return json({}, 404)
      }
    }
    responses.push(answer, answer, answer, answer)

    expect(await opencodeClient.getProvidersForConfig(location.directory)).toEqual({
      providers: [provider],
      models: [model],
      default: { id: "claude", providerID: "anthropic" },
    })
  }, 8_000)

  test("recovers from a failed native plugin retry while inventory hangs", async () => {
    const location = { directory: "/repo/app" }
    const provider = { id: "anthropic", name: "Anthropic" }
    const model = { id: "anthropic/claude", modelID: "claude", providerID: "anthropic", variants: [] }
    const partialModel = { ...model, modelID: "early" }
    let pluginReads = 0
    pluginList = () => {
      pluginReads += 1
      if (pluginReads === 1) return json({ location, data: [] })
      if (pluginReads === 2) return json({}, 500)
      return activatedPlugins()
    }
    const answer = (request: CapturedRequest) => {
      const modelAtRead = pluginReads > 2 ? model : partialModel
      switch (request.url.pathname) {
        case "/api/debug/location": return HANG
        case "/api/model": return json({ location, data: [modelAtRead] })
        case "/api/model/default": return json({ location, data: modelAtRead })
        case "/api/provider": return json({ location, data: [provider] })
        default: return json({}, 404)
      }
    }
    responses.push(answer, answer, answer, answer)

    expect(await opencodeClient.getProvidersForConfig(location.directory)).toEqual({
      providers: [provider],
      models: [model],
      default: { id: "claude", providerID: "anthropic" },
    })
  }, 8_000)

  test("keeps the model catalog unavailable when the location inventory read fails", onIdleClock(async () => {
    const location = { directory: "/repo/app" }
    const model = { id: "anthropic/claude", modelID: "claude", providerID: "anthropic", variants: [] }
    pluginList = () => json({ location, data: [] })
    const answer = (request: CapturedRequest) => {
      switch (request.url.pathname) {
        case "/api/debug/location": return json({}, 500)
        case "/api/model": return json({ location, data: [model] })
        case "/api/model/default": return json({ location, data: model })
        case "/api/provider": return json({ location, data: [] })
        default: return json({}, 404)
      }
    }
    responses.push(answer, answer, answer, answer)

    await expect(opencodeClient.getProvidersForConfig(location.directory)).rejects.toThrow()
    expect(requests.some((request) => request.url.pathname === "/api/model")).toBe(false)
  }), 8_000)

  test("stops reading plugins once they are denied and the inventory lists a native location", async () => {
    const location = { directory: "/repo/app" }
    let pluginReads = 0
    pluginList = () => ++pluginReads === 1 ? json({ location, data: [] }) : json({}, 403)
    const answer = (request: CapturedRequest) => request.url.pathname === "/api/debug/location" ? json([location]) : json({}, 404)
    responses.push(answer, answer, answer, answer)

    await expect(opencodeClient.getProvidersForConfig(location.directory)).rejects.toThrow()
    expect(pluginReads).toBeLessThanOrEqual(3)
    expect(requests.some((request) => request.url.pathname === "/api/model")).toBe(false)
  }, 8_000)

  test("the global video model setting uses the host catalog while a paired machine is selected", async () => {
    opencodeClient.setDirectory("/nodes/f0f00f5875a1/home/me/app")
    const location = { directory: "/repo/app" }
    pluginList = () => json({ location, data: [] })
    responses.push(json([]), json({ location, data: [{ id: "film", providerID: "studio", name: "Film" }] }))
    expect(await opencodeClient.listMediaModels("video")).toEqual([{ value: "studio/film", name: "Film", providerID: "studio" }])
    const read = requests.find(request => request.url.pathname === "/api/model")
    expect(read?.url.search).toContain("video")
    expect(read?.headers.has("x-opencode-directory")).toBe(false)
  })

  test("lists only image models from a pluginless backend", async () => {
    const location = { directory: "/repo/app" }
    const model = { id: "image", modelID: "image-real-name", providerID: "openai", name: "Image" }
    pluginList = () => json({ location, data: [] })
    responses.push((request: CapturedRequest) => request.url.pathname === "/api/debug/location" ? json([]) : json({}, 404))
    responses.push((request: CapturedRequest) => request.url.pathname === "/api/model" ? json({ location, data: [model] }) : json({}, 404))

    expect(await opencodeClient.listMediaModels("image")).toEqual([{ value: "openai/image", name: "Image", providerID: "openai" }])
    expect(requests.find((request) => request.url.pathname === "/api/model")?.url.search).toContain("image")
  }, 8_000)

  test("loads a pluginless catalog when inventory becomes empty during a stalled plugin retry", async () => {
    const location = { directory: "/repo/app" }
    const provider = { id: "anthropic", name: "Anthropic" }
    const variants = [{ id: "high", settings: { reasoningEffort: "high" } }]
    const model = { id: "anthropic/claude", modelID: "claude", providerID: "anthropic", variants }
    let releaseSecondPluginRead!: () => void
    const secondPluginRead = new Promise<void>((resolve) => {
      releaseSecondPluginRead = resolve
    })
    let pluginReads = 0
    pluginList = () => {
      if (++pluginReads === 1) return json({ location, data: [] })
      releaseSecondPluginRead()
      return HANG
    }
    const answer = async (request: CapturedRequest) => {
      switch (request.url.pathname) {
        case "/api/debug/location":
          await secondPluginRead
          return json([])
        case "/api/model": return json({ location, data: [model] })
        case "/api/model/default": return json({ location, data: model })
        case "/api/provider": return json({ location, data: [provider] })
        default: return json({}, 404)
      }
    }
    responses.push(answer, answer, answer, answer)

    expect(await opencodeClient.getProvidersForConfig(location.directory)).toEqual({
      providers: [provider],
      models: [model],
      default: { id: "claude", providerID: "anthropic" },
    })
  }, 8_000)

  test("a fresh provider read waits out the one in flight and reads again", async () => {
    const answer = (request: CapturedRequest) =>
      request.url.pathname === "/api/provider"
        ? json({ location: {}, data: [{ id: "openai", name: "OpenAI" }] })
        : request.url.pathname === "/api/model"
          ? json({ location: {}, data: [{ id: "openai/x", modelID: "x", providerID: "openai" }] })
          : json({ location: {}, data: { id: "openai/x", modelID: "x", providerID: "openai" } })
    responses.push(answer, answer, answer, answer, answer, answer)
    const before = requests.length

    const first = opencodeClient.getProvidersForConfig("/repo/app")
    const joined = opencodeClient.getProvidersForConfig("/repo/app")
    const fresh = opencodeClient.getProvidersForConfig("/repo/app", { fresh: true })
    const [firstCatalog, joinedCatalog, freshCatalog] = await Promise.all([first, joined, fresh])

    // One catalog read is four requests, the plugin wait included: the joined call adds none, the fresh one four more.
    expect(requests.length - before).toBe(8)
    expect(joinedCatalog).toBe(firstCatalog)
    expect(freshCatalog).not.toBe(firstCatalog)
  })

  test("fresh triggers arriving during a fresh read share one post-call replacement per directory", async () => {
    const answer = (request: CapturedRequest) => json({ location: {}, data:
      request.url.pathname === "/api/model/default" ? { modelID: "x", providerID: "openai" } : [] })
    responses.push(...Array.from({ length: 48 }, () => answer))
    const before = requests.length
    await Promise.all(["/repo/app", "/repo/other"].flatMap((directory) =>
      Array.from({ length: 8 }, () => opencodeClient.getProvidersForConfig(directory, { fresh: true }))))
    const reads = requests.slice(before)
    expect(reads).toHaveLength(16)
    for (const directory of ["/repo/app", "/repo/other"]) {
      for (const path of ["/api/plugin", "/api/model", "/api/model/default", "/api/provider"]) {
        expect(reads.filter((request) => request.url.pathname === path && request.headers.get("x-opencode-directory") === encodeURIComponent(directory))).toHaveLength(2)
      }
    }
  })
})

describe("providers of an isolated space", () => {
  const providerAnswer = (request: CapturedRequest) =>
    request.url.pathname.endsWith("/provider")
      ? json({ location: {}, data: [{ id: "lighthouse", name: "Lighthouse" }] })
      : request.url.pathname.endsWith("/model")
        ? json({ location: {}, data: [{ id: "lighthouse/q", modelID: "q", providerID: "lighthouse" }] })
        : json({ location: {}, data: { id: "lighthouse/q", modelID: "q", providerID: "lighthouse" } })

  test("are the host's in the project the space was made from, so a provider of that project's own config is there", async () => {
    const space = "/spaces/a1b2c3d4e5f6/app"
    useSpacesStore.getState().applyMarks([{ id: "a1b2c3d4e5f6", name: "One", state: "complete", projectDirectory: "/repo/app", directory: space }])
    try {
      responses.push(providerAnswer, providerAnswer, providerAnswer)
      const before = requests.length
      const catalog = await opencodeClient.getProvidersForConfig(space)
      expect(catalog.providers).toEqual([{ id: "lighthouse", name: "Lighthouse" }])
      const provider = requests.slice(before).find((request) => request.url.pathname.endsWith("/provider"))
      expect(provider?.url.pathname).toBe("/api/provider")
      expect(provider?.headers.get("x-opencode-directory")).toBe(encodeURIComponent("/repo/app"))
    } finally {
      useSpacesStore.getState().applyMarks([])
    }
  })

  test("of a stopped space come with the host's models, since its own server cannot answer", async () => {
    const space = "/spaces/a1b2c3d4e5f6/app"
    useSpacesStore.getState().applyJourney([{
      id: "a1b2c3d4e5f6", name: "One", placeId: "docker", machine: null, projectDirectory: "/repo/app", projectFolder: { path: "/repo/app", found: true },
      directory: space, state: "exited", stoppedIdle: false, step: null, failure: null, network: { mode: "allowlist", domains: [] },
      grants: [], access: null, needsAccess: [], accessFailures: [], damage: null, setup: null,
    }], useSpacesStore.getState().progressRevision)
    try {
      responses.push(providerAnswer, providerAnswer, providerAnswer)
      const before = requests.length
      const catalog = await opencodeClient.getProvidersForConfig(space)
      expect(catalog.models?.map((model: { modelID: string }) => model.modelID)).toEqual(["q"])
      expect(new Set(requests.slice(before).map((request) => request.headers.get("x-opencode-directory")))).toEqual(new Set([encodeURIComponent("/repo/app")]))
    } finally {
      useSpacesStore.getState().resetForRuntimeSwitch()
    }
  })

  test("are the host's, asked with no directory while the space's project is unknown, while models come from the space", async () => {
    const space = "/spaces/a1b2c3d4e5f6/app"
    const answer = (request: CapturedRequest) =>
      request.url.pathname.endsWith("/provider")
        ? json({ location: {}, data: [{ id: "anthropic", name: "Anthropic" }] })
        : request.url.pathname.endsWith("/model")
          ? json({ location: {}, data: [{ id: "anthropic/x", modelID: "x", providerID: "anthropic" }] })
          : json({ location: {}, data: { id: "anthropic/x", modelID: "x", providerID: "anthropic" } })
    responses.push(answer, answer, answer)
    const before = requests.length
    const catalog = await opencodeClient.getProvidersForConfig(space)
    expect(catalog.providers).toEqual([{ id: "anthropic", name: "Anthropic" }])
    const made = requests.slice(before)
    const provider = made.find((request) => request.url.pathname.endsWith("/provider"))
    const model = made.find((request) => request.url.pathname.endsWith("/model"))
    // The host refuses its provider routes across the boundary, and a space directory without the
    // prefix; the provider list names neither.
    expect(provider?.url.pathname).toBe("/api/provider")
    expect(provider?.headers.get("x-opencode-directory")).toBeNull()
    expect(provider?.url.searchParams.get("directory")).toBeNull()
    expect(model?.url.pathname.includes("/spaces/a1b2c3d4e5f6/") || model?.headers.get("x-opencode-directory") === encodeURIComponent(space)).toBe(true)
  })
})

describe("read timeouts (#2470)", () => {
  test("a hanging read fails after the timeout while a POST is left alone", async () => {
    const client = createRuntimeOpencodeClient({ baseUrl: "http://runtime.test/api", requestTimeoutMs: 20 })
    responses.push(HANG)
    // The raw client reports transport failures as ClientError("Transport") with the cause attached.
    const failure = await client.server.info().catch((error: Error) => error)
    expect(failure).toMatchObject({ reason: "Transport", cause: { message: "OpenCode request timed out after 20ms" } })

    let settled = false
    responses.push(HANG)
    void client.session.interrupt({ sessionID: "ses_1" }).then(
      () => {
        settled = true
      },
      () => {
        settled = true
      },
    )
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(settled).toBe(false)
  })

  test("a usage stats read outlasts the read timeout (#6366)", async () => {
    const client = createRuntimeOpencodeClient({ baseUrl: "http://runtime.test/api", requestTimeoutMs: 20 })
    const caller = new AbortController()
    let settled = false
    responses.push(HANG)
    const read = client.experimental.session.stats({}, { signal: caller.signal }).then(
      () => {
        settled = true
      },
      () => {
        settled = true
      },
    )
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(settled).toBe(false)
    // The caller's abort ends the hanging read so the test leaves nothing pending.
    caller.abort()
    await read
  })
})

describe("sendCommand context", () => {
  test("delivers attached context as non-resuming synthetic messages before the command", async () => {
    responses.push(agentList("build")) // agent check
    responses.push(new Response(null, { status: 204 })) // model switch
    responses.push(new Response(null, { status: 204 })) // agent switch
    responses.push(json({ data: { id: "msg_ctx" } })) // synthetic
    responses.push(new Response(null, { status: 204 })) // command
    await opencodeClient.sendCommand({
      id: "ses_1",
      model: { providerID: "p", modelID: "m" },
      agent: "build",
      command: "review",
      arguments: "src",
      context: [{ text: "quoted selection", description: "Selection" }],
    })
    const paths = requests.map((request) => request.url.pathname)
    expect(paths.at(-2)).toBe("/api/session/ses_1/synthetic")
    expect(paths.at(-1)).toBe("/api/session/ses_1/command")
    expect(requests.at(-2)?.body).toMatchObject({ text: "quoted selection", resume: false })
    expect(requests.at(-1)?.body).toMatchObject({ name: "review", text: "src" })
  })
})

describe("directory availability batching", () => {
  const answerPaths = (request: CapturedRequest) => {
    const paths = (request.body as { paths: string[] }).paths
    return json({
      results: paths.map((path) => path.endsWith("/gone")
        ? { path, isDirectory: false, reason: "not-found" }
        : { path, isDirectory: true }),
    })
  }
  const availabilityCalls = () =>
    requests.filter((request) => request.url.pathname === "/api/fs/directory-stats")

  test("coalesces probes admitted in one window into a single request", async () => {
    responses.push(answerPaths)
    const results = await Promise.all([
      opencodeClient.getDirectoryAvailability("/repo/one"),
      opencodeClient.getDirectoryAvailability("/repo/two"),
      opencodeClient.getDirectoryAvailability("/repo/gone"),
    ])
    expect(results).toEqual(["available", "available", "missing"])
    expect(availabilityCalls().length).toBe(1)
  })

  test("chunks more paths than the server accepts into multiple requests", async () => {
    responses.push(answerPaths, answerPaths)
    const directories = Array.from({ length: 250 }, (_, index) => `/repo/chunk-${index}`)
    const results = await Promise.all(
      directories.map((directory) => opencodeClient.getDirectoryAvailability(directory)),
    )
    expect(results.every((value) => value === "available")).toBe(true)
    const calls = availabilityCalls()
    expect(calls.length).toBe(2)
    for (const call of calls) {
      expect((call.body as { paths: string[] }).paths.length).toBeLessThanOrEqual(200)
    }
  })

  test("reports unknown without a request when the runtime changed before flush", async () => {
    const pending = [
      opencodeClient.getDirectoryAvailability("/repo/one"),
      opencodeClient.getDirectoryAvailability("/repo/two"),
    ]
    runtimeKey = "other"
    const results = await Promise.all(pending)
    expect(results).toEqual(["unknown", "unknown"])
    expect(availabilityCalls().length).toBe(0)
  })

  test("reports unknown when the runtime refuses the probe (VS Code 501)", async () => {
    responses.push(json({ error: "Directory availability probes are not supported in the VS Code runtime" }, 501))
    const results = await Promise.all([
      opencodeClient.getDirectoryAvailability("/repo/one"),
      opencodeClient.getDirectoryAvailability("/repo/two"),
    ])
    expect(results).toEqual(["unknown", "unknown"])
  })
})

describe("directory identities", () => {
  test("maps each answered path to its real path and file identity", async () => {
    responses.push(json({ results: [
      { path: "/home/me/link", isDirectory: true, realPath: "/home/me/project", fileId: "1:10" },
      { path: "/home/me/gone", isDirectory: false, reason: "not-found" },
    ] }))
    const identities = await opencodeClient.getDirectoryIdentities(["/home/me/link", "/home/me/gone"])
    expect([...identities]).toEqual([["/home/me/link", { realPath: "/home/me/project", fileId: "1:10" }], ["/home/me/gone", {}]])
  })

  test("resolves nothing when the runtime refuses the probe (VS Code 501)", async () => {
    responses.push(json({ error: "Directory availability probes are not supported in the VS Code runtime" }, 501))
    expect((await opencodeClient.getDirectoryIdentities(["/home/me/link"])).size).toBe(0)
  })
})

describe("a subagent transcript showing a message its parent stores", () => {
  const messageID = "msg_parent_owned"
  const wire = {
    id: messageID,
    type: "assistant",
    time: { created: 1000, completed: 1500 },
    agent: "build",
    model: { id: "gpt-5.6-luna", providerID: "openai" },
    finish: "stop",
    cost: 0,
    tokens: { input: 1, output: 2, reasoning: 0, cache: { read: 0, write: 0 } },
    content: [{
      type: "tool",
      id: "call_1",
      name: "bash",
      executed: true,
      time: { created: 1003, ran: 1004, completed: 1005 },
      state: { status: "completed", input: { command: "ls" }, content: [{ type: "text", text: "parent-owned output" }] },
    }],
  }
  const session = (id: string, parentID?: string) => json({ data: { ...sessionInfo, id, parentID } })
  const messageNotFound = () => json({ _tag: "MessageNotFoundError", message: "not found" }, 404)
  const messageURL = (sessionID: string) => `/api/session/${sessionID}/message/${messageID}`
  const paths = () => requests.map((r) => r.url.pathname)

  test("pins, references and existence checks read only the requested session", async () => {
    responses.push(messageNotFound(), session("ses_child", "ses_parent"), json({ data: wire }))
    expect(await opencodeClient.getSessionMessage("ses_child", messageID).catch((error: unknown) => error))
      .toMatchObject({ status: 404 })
    expect(paths()).toEqual([messageURL("ses_child")])
  })

  test("is read under the parent and stays the child's message", async () => {
    responses.push(messageNotFound(), session("ses_child", "ses_parent"), json({ data: wire }))
    const record = await opencodeClient.getToolContentMessage("ses_child", messageID, "/repo/app")
    expect(paths()).toEqual([messageURL("ses_child"), "/api/session/ses_child", messageURL("ses_parent")])
    expect(record.info).toMatchObject({ id: messageID, sessionID: "ses_child" })
    expect(record.parts.map((part: { sessionID: string }) => part.sessionID)).toEqual(["ses_child"])
    expect(JSON.stringify(record.parts)).toContain("parent-owned output")
  })

  test("is found through more than one ancestor", async () => {
    responses.push(
      messageNotFound(), session("ses_grandchild", "ses_child"),
      messageNotFound(), session("ses_child", "ses_parent"),
      json({ data: wire }),
    )
    const record = await opencodeClient.getToolContentMessage("ses_grandchild", messageID, "/repo/app")
    expect(paths().at(-1)).toBe(messageURL("ses_parent"))
    expect(record.info).toMatchObject({ sessionID: "ses_grandchild" })
  })

  test("a message the session stores itself takes exactly one read", async () => {
    responses.push(json({ data: wire }))
    const record = await opencodeClient.getToolContentMessage("ses_child", messageID, "/repo/app")
    expect(paths()).toEqual([messageURL("ses_child")])
    expect(record.info).toMatchObject({ sessionID: "ses_child" })
  })

  test("a message no ancestor has either still fails with the transcript's own 404", async () => {
    responses.push(messageNotFound(), session("ses_child", "ses_parent"), messageNotFound(), session("ses_parent"))
    const error = await opencodeClient.getToolContentMessage("ses_child", messageID, "/repo/app").catch((e: unknown) => e)
    expect(error).toBeInstanceOf(OpencodeApiError)
    expect(error).toMatchObject({ status: 404, operation: "session.message.get" })
    expect(paths()).toEqual([messageURL("ses_child"), "/api/session/ses_child", messageURL("ses_parent"), "/api/session/ses_parent"])
  })

  test("a server failure is not taken as absence and reads no other session", async () => {
    responses.push(json({ _tag: "UnknownError", message: "boom" }, 500))
    const error = await opencodeClient.getToolContentMessage("ses_child", messageID, "/repo/app").catch((e: unknown) => e)
    expect(error).toMatchObject({ status: 500 })
    expect(paths()).toEqual([messageURL("ses_child")])
  })

  test("a parent chain that loops back stops instead of reading again", async () => {
    responses.push(
      messageNotFound(), session("ses_child", "ses_parent"),
      messageNotFound(), session("ses_parent", "ses_child"),
    )
    const error = await opencodeClient.getToolContentMessage("ses_child", messageID, "/repo/app").catch((e: unknown) => e)
    expect(error).toMatchObject({ status: 404 })
    expect(paths()).toHaveLength(4)
  })

  test("a runtime switch during the lookup ends it", async () => {
    responses.push(messageNotFound(), () => {
      runtimeKey = "other-runtime"
      return session("ses_child", "ses_parent")
    })
    const error = await opencodeClient.getToolContentMessage("ses_child", messageID, "/repo/app").catch((e: unknown) => e)
    expect(error).toMatchObject({ status: 404 })
    expect(paths()).toEqual([messageURL("ses_child"), "/api/session/ses_child"])
  })

  test("a runtime switch during a successful ancestor read discards the result", async () => {
    responses.push(messageNotFound(), session("ses_child", "ses_parent"), () => {
      runtimeKey = "other-runtime"
      return json({ data: wire })
    })
    expect(await opencodeClient.getToolContentMessage("ses_child", messageID, "/repo/app").catch((error: unknown) => error))
      .toMatchObject({ status: 404 })
  })

  test("stops after 32 session reads with the first message 404", async () => {
    for (let index = 0; index < 32; index++) {
      responses.push(messageNotFound(), session(`ses_${index}`, `ses_${index + 1}`))
    }
    expect(await opencodeClient.getToolContentMessage("ses_0", messageID, "/repo/app").catch((error: unknown) => error))
      .toMatchObject({ status: 404, operation: "session.message.get" })
    expect(paths().filter((path) => path.includes("/message/"))).toHaveLength(32)
  })

  test("a non-404 ancestor failure stops without reading further", async () => {
    responses.push(messageNotFound(), session("ses_child", "ses_parent"), json({}, 500))
    expect(await opencodeClient.getToolContentMessage("ses_child", messageID, "/repo/app").catch((error: unknown) => error))
      .toMatchObject({ status: 500 })
    expect(paths()).toHaveLength(3)
  })

  test("missing parent metadata preserves the initial message 404", async () => {
    responses.push(messageNotFound(), json({ _tag: "SessionNotFoundError", message: "missing session" }, 404))
    expect(await opencodeClient.getToolContentMessage("ses_child", messageID, "/repo/app").catch((error: unknown) => error))
      .toMatchObject({ status: 404, operation: "session.message.get", detail: "not found" })
    expect(paths()).toHaveLength(2)
  })

  test("a parent metadata server failure propagates unchanged", async () => {
    responses.push(messageNotFound(), json({}, 500))
    expect(await opencodeClient.getToolContentMessage("ses_child", messageID, "/repo/app").catch((error: unknown) => error))
      .toMatchObject({ status: 500, operation: "session.get" })
    expect(paths()).toHaveLength(2)
  })
})

describe("stopBackgroundShells", () => {
  const shells = [
    { shellID: "sh_1", shellDirectory: "/repo/app", command: "sleep 100" },
    { shellID: "sh_2", shellDirectory: "/repo/app", command: "sleep 200" },
  ] as const

  const runningJobs = (...ids: string[]) => json({ data: ids.map((id) => ({ kind: "shell", id, sessionID: "ses_1", status: "running", title: id, shellID: id, command: id, time: { started: 1 } })) })
  const runningShells = (...ids: string[]) => json({ location: { directory: "/repo/app" }, data: ids.map((id) => ({
    id, status: "running", command: id, file: `/tmp/${id}.out`, metadata: { sessionID: "ses_1" }, time: { started: 1 },
  })) })

  test("an already-finished command is reported absent without a note, job read or removal", async () => {
    responses.push(runningShells())
    expect(await opencodeClient.stopBackgroundShells({ sessionID: "ses_1", sessionDirectory: "/repo/app", shells: [shells[0]] })).toEqual(["sh_1"])
    expect(requests.map((r) => `${r.method} ${r.url.pathname}`)).toEqual(["GET /api/shell"])
  })

  test("a mixed stop names only live shells in its note and returns only the absent ones", async () => {
    responses.push(runningShells("sh_1"), runningJobs("sh_1"), json({ id: "syn_1" }), noContent())
    expect(await opencodeClient.stopBackgroundShells({ sessionID: "ses_1", sessionDirectory: "/repo/app", shells })).toEqual(["sh_2"])
    expect(requests.map((r) => `${r.method} ${r.url.pathname}`)).toEqual([
      "GET /api/shell", "GET /api/experimental/job", "POST /api/session/ses_1/synthetic", "POST /api/experimental/job/sh_1/cancel",
    ])
    expect(requests[2].body).toMatchObject({ metadata: { openchamberShellCancellation: { shellIDs: ["sh_1"] } } })
  })

  test("a pending refresh cannot make a newly started command absent to Stop", async () => {
    let finishRefresh: (response: Response) => void = () => undefined
    responses.push(() => new Promise<Response>((resolve) => { finishRefresh = resolve }), runningShells("sh_1"), runningJobs("sh_1"), json({ id: "syn_1" }), noContent())
    const refresh = opencodeClient.listRunningShells("/repo/app")
    await settle()
    const stop = opencodeClient.stopBackgroundShells({ sessionID: "ses_1", sessionDirectory: "/repo/app", shells: [shells[0]] })
    await settle()
    const shellReads = requests.filter((request) => request.url.pathname === "/api/shell").length
    finishRefresh(runningShells())
    expect((await refresh).shells).toEqual([])
    const stopped = await stop
    expect(shellReads).toBe(2)
    expect(stopped).toEqual([])
    expect(requests.map((r) => `${r.method} ${r.url.pathname}`)).toEqual([
      "GET /api/shell", "GET /api/shell", "GET /api/experimental/job", "POST /api/session/ses_1/synthetic", "POST /api/experimental/job/sh_1/cancel",
    ])
    expect(requests[3].body).toMatchObject({ metadata: { openchamberShellCancellation: { shellIDs: ["sh_1"] } } })
  })

  test("concurrent stops for different commands share a directory preflight", async () => {
    let finishList: (response: Response) => void = () => undefined
    responses.push(() => new Promise<Response>((resolve) => { finishList = resolve }), runningJobs("sh_1", "sh_2"), runningJobs("sh_1", "sh_2"), json({ id: "syn_1" }), json({ id: "syn_2" }), noContent(), noContent())
    const first = opencodeClient.stopBackgroundShells({ sessionID: "ses_1", sessionDirectory: "/repo/app", shells: [shells[0]] })
    const second = opencodeClient.stopBackgroundShells({ sessionID: "ses_1", sessionDirectory: "/repo/app", shells: [shells[1]] })
    await settle()
    expect(requests.filter((request) => request.url.pathname === "/api/shell")).toHaveLength(1)
    finishList(runningShells("sh_1", "sh_2"))
    expect(await Promise.all([first, second])).toEqual([[], []])
    expect(requests.filter((request) => request.url.pathname === "/api/session/ses_1/synthetic")).toHaveLength(2)
    expect(requests.filter((request) => request.url.pathname === "/api/experimental/job/sh_1/cancel")).toHaveLength(1)
    expect(requests.filter((request) => request.url.pathname === "/api/experimental/job/sh_2/cancel")).toHaveLength(1)
  })

  test("a newly seen command invalidates an older stop preflight", async () => {
    let finishOlderStop: (response: Response) => void = () => undefined
    responses.push(() => new Promise<Response>((resolve) => { finishOlderStop = resolve }), runningShells("sh_2"), runningJobs("sh_2"), json({ id: "syn_2" }), noContent(), runningJobs("sh_1"), json({ id: "syn_1" }), noContent())
    const older = opencodeClient.stopBackgroundShells({ sessionID: "ses_1", sessionDirectory: "/repo/app", shells: [shells[0]] })
    await settle()
    expect(requests.filter((request) => request.url.pathname === "/api/shell")).toHaveLength(1)
    opencodeClient.invalidateShellStopList("/repo/app/")
    const newer = opencodeClient.stopBackgroundShells({ sessionID: "ses_1", sessionDirectory: "/repo/app", shells: [shells[1]] })
    await settle()
    expect(requests.filter((request) => request.url.pathname === "/api/shell")).toHaveLength(2)
    expect(await newer).toEqual([])
    finishOlderStop(runningShells("sh_1"))
    expect(await older).toEqual([])
    expect(requests.filter((request) => request.url.pathname === "/api/shell")).toHaveLength(2)
    expect(requests.filter((request) => request.url.pathname === "/api/session/ses_1/synthetic")).toHaveLength(2)
  })

  test("a failed shell preflight keeps the command unknown and posts nothing", async () => {
    responses.push(json({}, 500))
    const error = await opencodeClient.stopBackgroundShells({ sessionID: "ses_1", sessionDirectory: "/repo/app", shells }).catch((failure: Error) => failure)
    expect(error).toMatchObject({ operation: "shell.list", status: 500 })
    expect(requests.map((r) => `${r.method} ${r.url.pathname}`)).toEqual(["GET /api/shell"])
  })

  test("a failed directory does not block a live command in another directory", async () => {
    const list = (request: CapturedRequest) => request.headers.get("x-opencode-directory") === encodeURIComponent("/repo/app")
      ? json({}, 500) : runningShells("sh_2")
    responses.push(list, list, runningJobs("sh_2"), json({ id: "syn_1" }), noContent())
    const error = await opencodeClient.stopBackgroundShells({
      sessionID: "ses_1",
      sessionDirectory: "/repo/app",
      shells: [shells[0], { ...shells[1], shellDirectory: "/repo/other" }],
    }).catch((failure: Error) => failure)
    expect(error).toMatchObject({ operation: "shell.list", status: 500 })
    expect(requests.filter((request) => request.url.pathname === "/api/shell").map((request) => request.headers.get("x-opencode-directory")))
      .toEqual([encodeURIComponent("/repo/app"), encodeURIComponent("/repo/other")])
    const notes = requests.filter((request) => request.url.pathname === "/api/session/ses_1/synthetic")
    expect(notes).toHaveLength(1)
    expect(notes[0].body).toMatchObject({ metadata: { openchamberShellCancellation: { shellIDs: ["sh_2"] } } })
    expect(requests.filter((request) => request.url.pathname === "/api/experimental/job/sh_2/cancel")).toHaveLength(1)
    expect(requests.some((request) => request.url.pathname === "/api/shell/sh_1")).toBe(false)
  })

  test("a missing location is not an unsupported shell list and posts nothing", async () => {
    responses.push(json({ _tag: "LocationNotFoundError", message: "missing directory" }, 404))
    const error = await opencodeClient.stopBackgroundShells({ sessionID: "ses_1", sessionDirectory: "/repo/app", shells }).catch((failure: Error) => failure)
    expect(error).toMatchObject({ operation: "shell.list", tag: "LocationNotFoundError" })
    expect(requests.map((r) => `${r.method} ${r.url.pathname}`)).toEqual(["GET /api/shell"])
  })

  test("a server without a shell list keeps the existing live stop path", async () => {
    responses.push(json({ _tag: "NotFoundError", message: "no route" }, 404), runningJobs(), json({ id: "syn_1" }), noContent())
    expect(await opencodeClient.stopBackgroundShells({ sessionID: "ses_1", sessionDirectory: "/repo/app", shells: [shells[0]] })).toEqual([])
    expect(requests.map((r) => `${r.method} ${r.url.pathname}`)).toEqual([
      "GET /api/shell", "GET /api/experimental/job", "POST /api/session/ses_1/synthetic", "DELETE /api/shell/sh_1",
    ])
  })

  test("a shell disappearing after preflight is absent even when removal reports 404", async () => {
    responses.push(runningShells("sh_1"), runningJobs(), json({ id: "syn_1" }), json({ _tag: "ShellNotFoundError", message: "gone" }, 404))
    expect(await opencodeClient.stopBackgroundShells({ sessionID: "ses_1", sessionDirectory: "/repo/app", shells: [shells[0]] })).toEqual(["sh_1"])
    expect(requests.map((r) => `${r.method} ${r.url.pathname}`)).toEqual([
      "GET /api/shell", "GET /api/experimental/job", "POST /api/session/ses_1/synthetic", "DELETE /api/shell/sh_1",
    ])
  })

  test("tells the agent first, then cancels an agent's command and removes one the user ran", async () => {
    responses.push(runningShells("sh_1", "sh_2"), runningJobs("sh_1"), json({ id: "syn_1" }), noContent(), noContent())
    await opencodeClient.stopBackgroundShells({ sessionID: "ses_1", sessionDirectory: "/repo/app", shells })
    expect(requests.map((r) => `${r.method} ${r.url.pathname}`)).toEqual([
      "GET /api/shell",
      "GET /api/experimental/job",
      "POST /api/session/ses_1/synthetic",
      "POST /api/experimental/job/sh_1/cancel",
      "DELETE /api/shell/sh_2",
    ])
    expect(requests[3].url.searchParams.get("quiet")).toBe("true")
  })

  test("removes every command on an OpenCode without a job list", async () => {
    responses.push(runningShells("sh_1"), new Response(null, { status: 404 }), json({ id: "syn_1" }), noContent())
    await opencodeClient.stopBackgroundShells({ sessionID: "ses_1", sessionDirectory: "/repo/app", shells: [shells[0]] })
    expect(requests.map((r) => `${r.method} ${r.url.pathname}`)).toEqual([
      "GET /api/shell",
      "GET /api/experimental/job",
      "POST /api/session/ses_1/synthetic",
      "DELETE /api/shell/sh_1",
    ])
  })

  test("removes an agent's command on an OpenCode without job cancel", async () => {
    responses.push(runningShells("sh_1"), runningJobs("sh_1"), json({ id: "syn_1" }), new Response(null, { status: 404 }), noContent())
    await opencodeClient.stopBackgroundShells({ sessionID: "ses_1", sessionDirectory: "/repo/app", shells: [shells[0]] })
    expect(requests.map((r) => `${r.method} ${r.url.pathname}`)).toEqual([
      "GET /api/shell",
      "GET /api/experimental/job",
      "POST /api/session/ses_1/synthetic",
      "POST /api/experimental/job/sh_1/cancel",
      "DELETE /api/shell/sh_1",
    ])
  })

  test("sends no note when the runtime changes while the job list is read", async () => {
    responses.push(runningShells("sh_1", "sh_2"), () => {
      runtimeKey = "other"
      return runningJobs("sh_1")
    })
    await expect(
      opencodeClient.stopBackgroundShells({ sessionID: "ses_1", sessionDirectory: "/repo/app", shells }),
    ).rejects.toThrow("runtime changed")
    expect(requests.map((r) => r.url.pathname)).toEqual(["/api/shell", "/api/experimental/job"])
  })

  // The kills would reach the new server: the note stays on the old one.
  test("removes nothing when the runtime changes while the note is on its way", async () => {
    responses.push(runningShells("sh_1", "sh_2"), runningJobs("sh_1"), () => {
      runtimeKey = "other"
      return json({ id: "syn_1" })
    })
    await expect(
      opencodeClient.stopBackgroundShells({ sessionID: "ses_1", sessionDirectory: "/repo/app", shells }),
    ).rejects.toThrow("runtime changed")
    expect(requests.map((r) => r.url.pathname)).toEqual(["/api/shell", "/api/experimental/job", "/api/session/ses_1/synthetic"])
  })
})
