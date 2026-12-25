import { afterEach, expect, test } from "bun:test"
import type { Project } from "@/lib/opencode/model"
import { usableProjects, useGlobalSyncStore } from "./global-sync-store"

const project = (id: string, updated = 1): Project => ({ id, worktree: `/repo/${id}`, time: { created: 1, updated }, sandboxes: [] })

afterEach(() => useGlobalSyncStore.getState().actions.reset())

test("reading the same projects again keeps the list the sidebar was built from", () => {
  const { set } = useGlobalSyncStore.getState().actions
  set({ projects: usableProjects([project("a"), project("b")]) })
  const held = useGlobalSyncStore.getState().projects
  set({ projects: usableProjects([project("b"), project("a")]) })
  expect(useGlobalSyncStore.getState().projects).toBe(held)
  set({ projects: usableProjects([project("a"), project("b", 2)]) })
  expect(useGlobalSyncStore.getState().projects.map((item) => item.time.updated)).toEqual([1, 2])
})
