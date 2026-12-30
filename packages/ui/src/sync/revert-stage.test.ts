import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test"
import { opencodeClient } from "@/lib/opencode/client"
import type { Message, Session } from "@/lib/opencode/model"
import { switchRuntimeEndpoint } from "@/lib/runtime-switch"
import { planRevertTree, revertTurns, stageRevertRemovingFolders } from "./revert-stage"

type Call = { url: URL; body: string }
const originalWindow = globalThis.window
const originalFetch = globalThis.fetch
let calls: Call[] = []
let answer: () => Response | Promise<Response> = () => Response.json({ removed: [] })

const network: typeof fetch = async (input, init) => {
  const request = new Request(input instanceof Request ? input : new URL(String(input), "https://origin.test"), init)
  calls.push({ url: new URL(request.url), body: await request.text() })
  return answer()
}
Object.defineProperty(globalThis, "window", {
  configurable: true,
  writable: true,
  value: Object.assign(new EventTarget(), { location: { origin: "https://origin.test", href: "https://origin.test/" }, fetch: network }),
})
globalThis.fetch = network

// OpenCode 2.4.4's `session.revert.stage` answer after a turn that created feature/a.txt and changed README.md.
const staged: NonNullable<Session["revert"]> = {
  messageID: "u2",
  snapshot: "tree",
  files: [
    { file: "README.md", patch: "", additions: 1, deletions: 1, status: "modified" },
    { file: "feature/a.txt", patch: "", additions: 0, deletions: 1, status: "deleted" },
    { file: "deep/x/y.txt", patch: "", additions: 0, deletions: 1, status: "deleted" },
  ],
}
let stage: ReturnType<typeof spyOn<typeof opencodeClient, "stageRevert">>
const ok = () => {}
const turns = [{ since: 1, until: 2 }]
const folderRequests = () => calls.filter((call) => call.url.pathname === "/api/fs/reverted-folders/remove")

beforeEach(() => {
  calls = []
  answer = () => Response.json({ removed: [] })
  switchRuntimeEndpoint({ apiBaseUrl: "https://origin.test", runtimeKey: "lab" })
  stage = spyOn(opencodeClient, "stageRevert").mockResolvedValue(staged)
})
afterEach(() => stage.mockRestore())
afterAll(() => {
  globalThis.fetch = originalFetch
  Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value: originalWindow })
})

describe("stageRevertRemovingFolders", () => {
  test("sends the deleted files and the reverted turns for the session's folder", async () => {
    expect(await stageRevertRemovingFolders("s", "u2", [{ since: 1234, until: 5678 }], "/repo/app", ok)).toBe(staged)
    expect(stage.mock.calls).toEqual([["s", "u2", { directory: "/repo/app" }]])
    const [request] = folderRequests()
    expect(folderRequests().length).toBe(1)
    expect(request.url.searchParams.get("directory")).toBe("/repo/app")
    expect(JSON.parse(request.body)).toEqual({ files: ["feature/a.txt", "deep/x/y.txt"], turns: [{ since: 1234, until: 5678 }] })
  })

  test("asks even when nothing was deleted, since the turn may have made folders without files", async () => {
    stage.mockResolvedValueOnce({ ...staged, files: [staged.files![0]] })
    await stageRevertRemovingFolders("s", "u2", turns, "/repo", ok)
    expect(folderRequests().map((call) => JSON.parse(call.body).files)).toEqual([[]])
  })

  test("sends nothing without a folder or after the runtime changed", async () => {
    await stageRevertRemovingFolders("s", "u2", turns, null, ok)
    const changed = () => { throw new Error("Runtime changed while staging the revert.") }
    await expect(stageRevertRemovingFolders("s", "u2", turns, "/repo", changed)).rejects.toThrow("Runtime changed")
    expect(folderRequests()).toEqual([])
  })

  test("a failed folder request leaves the revert as staged", async () => {
    answer = () => new Response(null, { status: 500 })
    expect(await stageRevertRemovingFolders("s", "u2", turns, "/repo", ok)).toBe(staged)
    answer = () => Promise.reject(new TypeError("Failed to fetch"))
    expect(await stageRevertRemovingFolders("s", "u2", turns, "/repo", ok)).toBe(staged)
    expect(folderRequests().length).toBe(2)
  })
})

const user = (id: string, created: number): Message => ({ id, sessionID: "s", role: "user", time: { created } })
const reply = (id: string, created: number, completed?: number): Message => ({ id, sessionID: "s", role: "assistant", time: completed === undefined ? { created } : { created, completed }, agent: "build", providerID: "p", modelID: "m" })

test("checks all snapshot paths after the exact cut, including the open revert's original restore paths", async () => {
  const boundary = { id: "context", sessionID: "s", role: "synthetic", time: { created: 20 }, text: "context" } as const
  const assistant = (id: string, file: string): Message => ({
    id, sessionID: "s", role: "assistant", time: { created: 20 },
    agent: "build", providerID: "p", modelID: "m", snapshot: { start: "tree", files: [file] },
  })
  const session = spyOn(opencodeClient, "getSession").mockResolvedValue({
    id: "s", projectID: "p", directory: "/repo/app", title: "s", cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 20 }, revert: staged,
  })
  const history = spyOn(opencodeClient, "getSessionMessages")
    .mockResolvedValueOnce({ items: [{ info: assistant("msg_000", "exports"), parts: [] }], cursor: { next: "older" } })
    .mockResolvedValueOnce({ items: [
      { info: assistant("msg_fff", "tracked.txt"), parts: [] },
      { info: boundary, parts: [] },
      { info: assistant("before", "unrelated.txt"), parts: [] },
    ], cursor: {} })
  try {
    const plan = await opencodeClient.readRevertRestorePaths("s", boundary.id, "/repo/app")
    expect(plan.directory).toBe("/repo/app")
    expect(plan.files.sort()).toEqual(["README.md", "deep/x/y.txt", "exports", "feature/a.txt", "tracked.txt"].sort())
  } finally {
    history.mockRestore()
    session.mockRestore()
  }
})

const childSession = (id: string, title: string): Session => ({
  id, projectID: "p", directory: "/repo/app", title, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
})

describe("planRevertTree", () => {
  test("lists a child with no user message after the cut, and one whose history could not be read", async () => {
    const history = spyOn(opencodeClient, "getSessionMessages")
      .mockResolvedValueOnce({ items: [{ info: user("u1", 100), parts: [] }], cursor: {} })
      .mockRejectedValueOnce(new Error("offline"))
    const restores = spyOn(opencodeClient, "readRevertRestorePaths").mockResolvedValue({ directory: "/repo/app", files: [] })
    const logged = spyOn(console, "error").mockImplementation(() => {})
    try {
      const plan = await planRevertTree(
        { sessionId: "s", messageId: "u2", directory: "/repo/app" },
        [
          { session: childSession("c1", "Review one"), directory: "/repo/app" },
          { session: childSession("c2", "Review two"), directory: "/repo/app" },
        ],
        200, ok, () => false, true,
      )
      expect(plan.plans).toEqual([])
      expect(plan.skipped).toEqual([
        { sessionId: "c1", title: "Review one", reason: "no-turn" },
        { sessionId: "c2", title: "Review two", reason: "failed" },
      ])
    } finally {
      history.mockRestore()
      restores.mockRestore()
      logged.mockRestore()
    }
  })
})

describe("revertTurns", () => {
  test("one span per reverted turn, so the time between turns is not the agent's", () => {
    const messages: Message[] = [
      user("u1", 100), reply("a1", 101, 200),
      user("u2", 1_000), reply("a2", 1_001, 2_000), reply("a3", 2_001, 2_500),
      user("u3", 9_000), reply("a4", 9_001, 9_500),
      { id: "i1", sessionID: "s", role: "idle", time: { created: 12_000 }, outcome: "succeeded" },
    ]
    expect(revertTurns(messages, 1_000)).toEqual([{ since: 1_000, until: 2_500 }, { since: 9_000, until: 9_500 }])
  })

  test("a turn still running when the revert stopped it runs until now", () => {
    expect(revertTurns([user("u2", 1_000), reply("a2", 1_001)], 1_000)).toEqual([{ since: 1_000, until: null }])
    expect(revertTurns([], 1_000)).toEqual([{ since: 1_000, until: 1_000 }])
  })
})
