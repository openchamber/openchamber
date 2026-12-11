import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test"
import { opencodeClient } from "@/lib/opencode/client"
import type { Message, Session } from "@/lib/opencode/model"
import { switchRuntimeEndpoint } from "@/lib/runtime-switch"
import { getRevertIgnoredConfirmation, settleRevertIgnoredConfirmation } from "./revert-ignored-confirmation"
import { revertTurns, stageRevertRemovingFolders } from "./revert-stage"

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

  test("deletes ignored folders with files only after the person confirms", async () => {
    answer = () => Response.json({ removed: [], needsConfirmation: ["/repo/exports"], checkedAt: 5000 })
    const asked = async (confirmed: boolean) => {
      const done = stageRevertRemovingFolders("s", "u2", [{ since: 1, until: null }], "/repo", ok)
      for (let tick = 0; tick < 50 && !getRevertIgnoredConfirmation(); tick++) await Promise.resolve()
      expect(getRevertIgnoredConfirmation()?.folders).toEqual(["exports"])
      settleRevertIgnoredConfirmation(confirmed)
      await done
    }
    await asked(false)
    expect(folderRequests().map((call) => JSON.parse(call.body).removeIgnored)).toEqual([undefined])
    await asked(true)
    expect(folderRequests().map((call) => JSON.parse(call.body).removeIgnored)).toEqual([undefined, undefined, ["/repo/exports"]])
    expect(JSON.parse(folderRequests()[2].body).files).toEqual([])
    expect(JSON.parse(folderRequests()[2].body).turns).toEqual([{ since: 1, until: 5000 }])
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
