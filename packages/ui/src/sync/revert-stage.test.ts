import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test"
import { opencodeClient } from "@/lib/opencode/client"
import type { Session } from "@/lib/opencode/model"
import { switchRuntimeEndpoint } from "@/lib/runtime-switch"
import { stageRevertRemovingFolders } from "./revert-stage"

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
  test("sends the deleted files and the turn's start for the session's folder", async () => {
    expect(await stageRevertRemovingFolders("s", "u2", 1234, "/repo/app", ok)).toBe(staged)
    expect(stage.mock.calls).toEqual([["s", "u2", { directory: "/repo/app" }]])
    const [request] = folderRequests()
    expect(folderRequests().length).toBe(1)
    expect(request.url.searchParams.get("directory")).toBe("/repo/app")
    expect(JSON.parse(request.body)).toEqual({ files: ["feature/a.txt", "deep/x/y.txt"], since: 1234 })
  })

  test("sends nothing without deleted files, without a folder, or after the runtime changed", async () => {
    stage.mockResolvedValueOnce({ ...staged, files: [staged.files![0]] })
    await stageRevertRemovingFolders("s", "u2", 1, "/repo", ok)
    await stageRevertRemovingFolders("s", "u2", 1, null, ok)
    const changed = () => { throw new Error("Runtime changed while staging the revert.") }
    await expect(stageRevertRemovingFolders("s", "u2", 1, "/repo", changed)).rejects.toThrow("Runtime changed")
    expect(folderRequests()).toEqual([])
  })

  test("a failed folder request leaves the revert as staged", async () => {
    answer = () => new Response(null, { status: 500 })
    expect(await stageRevertRemovingFolders("s", "u2", 1, "/repo", ok)).toBe(staged)
    answer = () => Promise.reject(new TypeError("Failed to fetch"))
    expect(await stageRevertRemovingFolders("s", "u2", 1, "/repo", ok)).toBe(staged)
    expect(folderRequests().length).toBe(2)
  })
})
