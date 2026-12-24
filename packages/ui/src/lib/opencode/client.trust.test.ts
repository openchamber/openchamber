import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test"
import { createRuntimeOpencodeClient } from "./client"
import { configureRuntimeUrlResolver, getRuntimeUrlResolver, setRuntimeUrlResolver } from "../runtime-url"
import { forgetOpenCodeTrustDeclines, getOpenCodeTrustSnapshot, isOpenCodeTrustPaused, requestOpenCodeTrust, settleOpenCodeTrust, subscribeOpenCodeTrust } from "../opencodeTrust"

const previous = getRuntimeUrlResolver()
beforeEach(() => {
  configureRuntimeUrlResolver({ apiBaseUrl: "https://trust.test" })
})
afterEach(() => {
  setRuntimeUrlResolver(previous)
})

const refusal = (directory: string) => Response.json(
  { error: "paused", code: "opencode_trust_required", directory },
  { status: 403 },
)

const assessment = (directory: string, trusted: boolean) => Response.json({
  directory,
  trusted,
  fingerprint: "fp-1",
  items: [{ kind: "plugin", source: ".opencode/plugins/probe.js", name: "", detail: "" }],
})

const nextPrompt = () => new Promise<NonNullable<ReturnType<typeof getOpenCodeTrustSnapshot>>>((resolve) => {
  const current = getOpenCodeTrustSnapshot()
  if (current) return resolve(current)
  const unsubscribe = subscribeOpenCodeTrust(() => {
    const request = getOpenCodeTrustSnapshot()
    if (!request) return
    unsubscribe()
    resolve(request)
  })
})

describe("OpenCode folder trust in the client", () => {
  test("asks once for a refused folder, saves the answer and sends the request again", async () => {
    const directory = "/repo/trusted"
    let trusted = false
    const calls: string[] = []
    const fetch = spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const request = input instanceof Request ? input : new Request(input.toString(), init)
      const url = new URL(request.url)
      calls.push(`${request.method} ${url.pathname}`)
      if (url.pathname === "/api/opencode/trust") {
        if (request.method === "POST") {
          expect(await request.json()).toEqual({ directory, fingerprint: "fp-1" })
          trusted = true
          return assessment(directory, true)
        }
        return assessment(directory, trusted)
      }
      return trusted ? Response.json({ data: [{ id: "build" }] }) : refusal(directory)
    })
    try {
      const client = createRuntimeOpencodeClient({ baseUrl: "https://trust.test/api", directory })
      const pending = client.agent.list()
      const prompt = await nextPrompt()
      expect(prompt.directory).toBe(directory)
      expect(prompt.items.map((item) => item.source)).toEqual([".opencode/plugins/probe.js"])

      expect(await settleOpenCodeTrust("trust")).toBe("saved")
      expect(getOpenCodeTrustSnapshot()).toBeNull()
      await pending
      expect(calls).toEqual([
        "GET /api/agent",
        "GET /api/opencode/trust",
        "GET /api/opencode/trust",
        "POST /api/opencode/trust",
        "GET /api/agent",
      ])
    } finally {
      fetch.mockRestore()
    }
  })

  test("asks before connecting a disabled MCP server and leaves the folder open when declined", async () => {
    const directory = "/repo/activation"
    let trusted = false
    const connects: boolean[] = []
    const fetch = spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const request = input instanceof Request ? input : new Request(input.toString(), init)
      const url = new URL(request.url)
      if (url.pathname === "/api/opencode/trust") {
        if (url.searchParams.get("activation") !== "true") return assessment(directory, true)
        if (request.method === "POST") trusted = true
        return assessment(directory, trusted)
      }
      connects.push(trusted)
      return trusted
        ? new Response(null, { status: 204 })
        : Response.json({ error: "paused", code: "opencode_trust_required", directory, activation: true }, { status: 403 })
    })
    try {
      const client = createRuntimeOpencodeClient({ baseUrl: "https://trust.test/api", directory })
      const declined = client.experimental.mcp.connect({ server: "probe" }).catch(() => "refused")
      await nextPrompt()
      await settleOpenCodeTrust("skip")
      expect(await declined).toBe("refused")
      expect(isOpenCodeTrustPaused(directory)).toBe(false)

      const accepted = client.experimental.mcp.connect({ server: "probe" })
      await nextPrompt()
      expect(await settleOpenCodeTrust("trust")).toBe("saved")
      await accepted
      expect(connects).toEqual([false, false, true])
    } finally {
      fetch.mockRestore()
    }
  })

  test("a declined folder stays closed for background reads and asks again for a new session", async () => {
    const directory = "/repo/declined"
    const fetch = spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = new URL(input instanceof Request ? input.url : input.toString())
      if (url.pathname === "/api/opencode/trust") return assessment(directory, false)
      return refusal(directory)
    })
    try {
      const client = createRuntimeOpencodeClient({ baseUrl: "https://trust.test/api", directory })
      const first = client.agent.list().catch(() => "refused")
      await nextPrompt()
      expect(await settleOpenCodeTrust("skip")).toBe("skipped")
      expect(await first).toBe("refused")

      // A background read after "Not this time" does not bring the prompt back.
      expect(await client.agent.list().catch(() => "refused")).toBe("refused")
      expect(getOpenCodeTrustSnapshot()).toBeNull()

      // Creating a session is the user asking for the folder: ask again.
      const create = client.session.create({ location: { directory } }).catch(() => "refused")
      await nextPrompt()
      await settleOpenCodeTrust("skip")
      expect(await create).toBe("refused")

      // So is moving a session into it.
      const move = client.session.move({ sessionID: "ses_1", directory }).catch(() => "refused")
      await nextPrompt()
      await settleOpenCodeTrust("skip")
      expect(await move).toBe("refused")
    } finally {
      fetch.mockRestore()
    }
  })

  test("asks once when identical worktrees wait for the same repository trust", async () => {
    const directories = Array.from({ length: 6 }, (_, index) => `/repo/worktree-${index + 1}`)
    const assessed = new Set<string>()
    const prompts: string[] = []
    let trusted = false
    let savedAnswers = 0
    let answerFollowingPrompts = false
    let markAssessed: () => void
    const allAssessed = new Promise<void>((resolve) => { markAssessed = resolve })
    const fetch = spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const request = input instanceof Request ? input : new Request(input.toString(), init)
      const url = new URL(request.url)
      const directory = decodeURIComponent(request.headers.get("x-opencode-directory") ?? "")
      if (url.pathname === "/api/opencode/trust") {
        if (request.method === "POST") {
          savedAnswers += 1
          trusted = true
          return assessment((await request.json()).directory, true)
        }
        const assessedDirectory = url.searchParams.get("directory") ?? ""
        assessed.add(assessedDirectory)
        if (assessed.size === directories.length) markAssessed()
        return assessment(assessedDirectory, trusted)
      }
      return trusted ? Response.json({ data: [{ id: "build" }] }) : refusal(directory)
    })
    const unsubscribe = subscribeOpenCodeTrust(() => {
      const prompt = getOpenCodeTrustSnapshot()
      if (!prompt) return
      prompts.push(prompt.directory)
      if (answerFollowingPrompts) void settleOpenCodeTrust("trust")
    })
    try {
      const pending = directories.map((directory) => createRuntimeOpencodeClient({
        baseUrl: "https://trust.test/api", directory,
      }).agent.list())
      await allAssessed
      await nextPrompt()
      // Finish every unexpected duplicate too, so the regression fails on the
      // observed prompt count instead of leaving requests waiting for a timer.
      answerFollowingPrompts = true
      expect(await settleOpenCodeTrust("trust")).toBe("saved")
      expect(await Promise.all(pending)).toHaveLength(directories.length)
      expect(prompts).toHaveLength(1)
      expect(savedAnswers).toBe(1)
    } finally {
      unsubscribe()
      fetch.mockRestore()
    }
  })

  test("a declined folder stays paused until the user trusts it again", async () => {
    const directory = "/repo/paused"
    let trusted = false
    const fetch = spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const request = input instanceof Request ? input : new Request(input.toString(), init)
      const url = new URL(request.url)
      if (url.pathname === "/api/opencode/trust") {
        if (request.method === "POST") {
          trusted = true
          return assessment(directory, true)
        }
        return assessment(directory, trusted)
      }
      return trusted ? Response.json({ data: [] }) : refusal(directory)
    })
    try {
      const client = createRuntimeOpencodeClient({ baseUrl: "https://trust.test/api", directory })
      const first = client.agent.list().catch(() => "refused")
      await nextPrompt()
      await settleOpenCodeTrust("skip")
      expect(await first).toBe("refused")
      expect(isOpenCodeTrustPaused(directory)).toBe(true)

      // Opening another folder forgets the decline but not the pause.
      forgetOpenCodeTrustDeclines()
      expect(isOpenCodeTrustPaused(directory)).toBe(true)

      const resumed = requestOpenCodeTrust(directory, { deliberate: true })
      await nextPrompt()
      expect(await settleOpenCodeTrust("trust")).toBe("saved")
      expect(await resumed).toBe(true)
      expect(isOpenCodeTrustPaused(directory)).toBe(false)
    } finally {
      fetch.mockRestore()
    }
  })

  test("a pause holds under the folder's own spelling and lifts when OpenCode answers for it", async () => {
    // The app opened the folder through a symlink; the server names its real path.
    const linked = "/link/repo"
    const resolved = "/real/repo"
    let trusted = false
    const fetch = spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const request = input instanceof Request ? input : new Request(input.toString(), init)
      const url = new URL(request.url)
      if (url.pathname === "/api/opencode/trust") return assessment(resolved, trusted)
      // Session lists pass the gate for a paused folder.
      if (url.pathname === "/api/session") return Response.json({ data: [] })
      return trusted ? Response.json({ data: [] }) : refusal(resolved)
    })
    try {
      const client = createRuntimeOpencodeClient({ baseUrl: "https://trust.test/api", directory: linked })
      const first = client.agent.list().catch(() => "refused")
      await nextPrompt()
      await settleOpenCodeTrust("skip")
      expect(await first).toBe("refused")
      expect(isOpenCodeTrustPaused(linked)).toBe(true)
      expect(isOpenCodeTrustPaused(resolved)).toBe(true)

      await client.session.list().catch(() => undefined)
      expect(isOpenCodeTrustPaused(linked)).toBe(true)

      // Trusted in another window: the next catalog read goes through.
      trusted = true
      await client.agent.list()
      expect(isOpenCodeTrustPaused(linked)).toBe(false)
      expect(isOpenCodeTrustPaused(resolved)).toBe(false)
    } finally {
      fetch.mockRestore()
    }
  })

  for (const [title, clientFolder, refused, pausesClientFolder] of [
    ["declining the folder a session sits in leaves the folder that asked for it open", "/repo/came-from", "/repo/moved-to", false],
    ["a session request about the client's own folder pauses that folder's spelling", "C:/repo/own", "C:\\repo\\own", true],
    ["a session request about a folder on another machine pauses the client's name for it", "/nodes/0f0f0f0f0f0f/home/u/repo", "/home/u/repo", true],
  ] as const) test(title, async () => {
    const fetch = spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = new URL(input instanceof Request ? input.url : input.toString())
      return url.pathname === "/api/opencode/trust" ? assessment(refused, false) : refusal(refused)
    })
    try {
      const client = createRuntimeOpencodeClient({ baseUrl: "https://trust.test/api", directory: clientFolder })
      const move = client.session.move({ sessionID: "ses_1", directory: refused }).catch(() => "refused")
      await nextPrompt()
      await settleOpenCodeTrust("skip")
      expect(await move).toBe("refused")
      expect(isOpenCodeTrustPaused(refused)).toBe(true)
      expect(isOpenCodeTrustPaused(clientFolder)).toBe(pausesClientFolder)
    } finally {
      fetch.mockRestore()
    }
  })

  test("callers that share one prompt each keep their spelling paused", async () => {
    const resolved = "/real/shared"
    const linked = "/link/shared"
    const fetch = spyOn(globalThis, "fetch").mockImplementation(async () => assessment(resolved, false))
    try {
      const first = requestOpenCodeTrust(resolved, { deliberate: false })
      const joined = requestOpenCodeTrust(resolved, { deliberate: false, alias: linked })
      await nextPrompt()
      await settleOpenCodeTrust("skip")
      expect(await first).toBe(false)
      expect(await joined).toBe(false)
      expect(isOpenCodeTrustPaused(resolved)).toBe(true)
      expect(isOpenCodeTrustPaused(linked)).toBe(true)
    } finally {
      fetch.mockRestore()
    }
  })

  test("reviewing a paused folder asks again while a background read is already checking it", async () => {
    const directory = "/repo/paused-busy"
    let holdCheck: Promise<void> | null = null
    let checkStarted = () => {}
    const fetch = spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = new URL(input instanceof Request ? input.url : input.toString())
      if (url.pathname !== "/api/opencode/trust") return refusal(directory)
      checkStarted()
      await holdCheck
      return assessment(directory, false)
    })
    const prompts: string[] = []
    const unsubscribe = subscribeOpenCodeTrust(() => {
      const prompt = getOpenCodeTrustSnapshot()
      if (prompt) prompts.push(prompt.directory)
    })
    try {
      const client = createRuntimeOpencodeClient({ baseUrl: "https://trust.test/api", directory })
      const first = client.agent.list().catch(() => "refused")
      await nextPrompt()
      await settleOpenCodeTrust("skip")
      expect(await first).toBe("refused")

      let releaseCheck = () => {}
      holdCheck = new Promise((resolve) => { releaseCheck = resolve })
      const started = new Promise<void>((resolve) => { checkStarted = resolve })
      const read = client.agent.list().catch(() => "refused")
      await started
      const review = requestOpenCodeTrust(directory, { deliberate: true })
      releaseCheck()

      // Without a prompt the review resolves on its own, so the race cannot hang.
      await Promise.race([nextPrompt(), review])
      expect(prompts).toEqual([directory, directory])
      await settleOpenCodeTrust("skip")
      expect(await review).toBe(false)
      expect(await read).toBe("refused")
    } finally {
      unsubscribe()
      fetch.mockRestore()
    }
  })
})
