import { afterEach, expect, test } from "bun:test"
import type { Session } from "@/lib/opencode/model"
import { opencodeClient } from "@/lib/opencode/client"
import { learnChildSessionsWindow, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import { useProjectsStore } from "@/stores/useProjectsStore"
import "./session-children-window"
import "./session-admission"
import { readDirectoryWindowChildren } from "./session-lineage-loader"

const session = (id: string, directory: string, parentID?: string): Session => ({
  id, directory, parentID, projectID: "project", title: id, time: { created: 1, updated: 1 },
  cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
})
const originalFetch = globalThis.fetch
const originalSupportsWindow = opencodeClient.supportsSessionWindow
const originalRead = opencodeClient.getSessionUnscoped

afterEach(() => {
  globalThis.fetch = originalFetch
  opencodeClient.supportsSessionWindow = originalSupportsWindow
  opencodeClient.getSessionUnscoped = originalRead
})

test("a reload loads a running child into the folder its chat reads, and no other", async () => {
  const outside = session("outside", "/elsewhere", "lead")
  const worktree = session("worktree", "/second", "lead")
  const nested = session("nested", "/elsewhere", "worktree")
  const link = (directory: string, parentID = "lead") => ({ parentID, directory, kind: null, archived: false })
  opencodeClient.supportsSessionWindow = async () => true
  opencodeClient.getSessionUnscoped = async (id) => ({ outside, nested }[id] ?? worktree)
  globalThis.fetch = async () => Response.json({ children: { outside: link("/elsewhere"), worktree: link("/second"), nested: link("/elsewhere", "worktree") } })
  await learnChildSessionsWindow()
  useProjectsStore.setState({ projects: [{ id: "kept", path: "/kept" }, { id: "second", path: "/second" }] })
  useGlobalSessionsStore.setState({ status: "ready" })
  useGlobalSessionsStore.getState().upsertSession(session("lead", "/kept"))
  const children = async (directory: string) => (await readDirectoryWindowChildren(directory, ["outside", "worktree", "nested"]))?.map(({ id }) => id).sort()
  expect(await children("/kept")).toEqual(["lead", "outside"])
  expect(await children("/second")).toEqual(["nested", "worktree"])
})
