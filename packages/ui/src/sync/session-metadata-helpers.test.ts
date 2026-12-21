import { expect, spyOn, test } from "bun:test"
import { opencodeClient } from "@/lib/opencode/client"
import { readForkMessages, updateSessionMetadataFromCurrent } from "./session-metadata-helpers"

test("a machine metadata update compares raw ownership and keeps the projected parent in the sidebar record", async () => {
  const directory = "/nodes/a1b2c3d4e5f6/srv/project"
  const remoteOwner = { hub: "hub", hubLabel: "Laptop", sessionId: "ses_hint" }
  const raw = { openchamber: { kind: "operator-child", remoteOwner } }
  const view = { openchamber: { kind: "operator-child", parentID: "ses_hub" } }
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith("/metadata")) return Response.json({ metadata: raw })
    expect(String(url).endsWith("/metadata/compare-and-set")).toBe(true)
    expect(JSON.parse(String(init?.body))).toEqual({ expected: raw, patch: { starred: true } })
    return Response.json({ metadata: { ...raw, starred: true }, viewMetadata: { ...view, starred: true }, conflict: false })
  }
  try {
    const current = {
      id: "ses_child", parentID: "ses_hub", projectID: "project", directory, title: "Child", cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: 1, updated: 1 }, metadata: view,
    }
    const updated = await updateSessionMetadataFromCurrent(current, directory, (metadata) => ({ ...metadata, starred: true }), () => false, "required")
    expect(updated.metadata).toEqual({ ...view, starred: true })
    expect(updated.parentID).toBe("ses_hub")
  } finally {
    globalThis.fetch = originalFetch
  }
})

test("reads the fork transcript after a temporary OpenCode outage", async () => {
  const read = spyOn(opencodeClient, "getSessionMessages")
    .mockRejectedValueOnce(new Error("OpenCode API unavailable (503)"))
    .mockResolvedValueOnce({ items: [], cursor: {} })
  try {
    expect(await readForkMessages("ses_fork", "/repo", () => false)).toEqual([])
    expect(read).toHaveBeenCalledTimes(2)
  } finally {
    read.mockRestore()
  }
})

test("does not retry a fork transcript on a different runtime", async () => {
  let stale = false
  const read = spyOn(opencodeClient, "getSessionMessages").mockImplementation(async () => {
    stale = true
    throw new Error("OpenCode API unavailable (503)")
  })
  try {
    await expect(readForkMessages("ses_fork", "/repo", () => stale)).rejects.toThrow()
    expect(read).toHaveBeenCalledTimes(1)
  } finally {
    read.mockRestore()
  }
})
