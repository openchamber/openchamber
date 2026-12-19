import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import type { FormRequest, PermissionRequest, Session } from "@/lib/opencode/model"
import type { ProjectEntry } from "@/lib/api/types"
import { useGlobalSessionsStore } from "../stores/useGlobalSessionsStore"
import { useProjectsStore } from "../stores/useProjectsStore"
import { ChildStoreManager } from "./child-store"
import { resetGlobalBlockingRequests } from "./global-blocking-requests"
import { composerRequestReader } from "./pending-descendant-requests"

const session = (id: string, directory: string, parentID?: string): Session => ({
  id, directory, parentID, projectID: "p1", title: id, time: { created: 1, updated: 1 },
  cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
})

// SAFETY: the reader only reads id and sessionID from a pending permission.
const permission = { id: "perm_child", sessionID: "ses_child" } as PermissionRequest
// SAFETY: the reader only reads id and sessionID from a pending form.
const form = { id: "form_child", sessionID: "ses_child" } as FormRequest

describe("composer blocking requests for subagent descendants", () => {
  let manager: ChildStoreManager
  let originalProjects: ReturnType<typeof useProjectsStore.getState>

  beforeEach(() => {
    originalProjects = useProjectsStore.getState()
    // SAFETY: admission reads only id and path from a project entry.
    useProjectsStore.setState({ projects: [{ id: "p1", path: "/work/project" } as ProjectEntry] })
    useGlobalSessionsStore.getState().resetForRuntimeSwitch()
    manager = new ChildStoreManager()
  })

  afterEach(() => {
    manager.disposeAll()
    useProjectsStore.setState(originalProjects)
    useGlobalSessionsStore.getState().resetForRuntimeSwitch()
    resetGlobalBlockingRequests()
  })

  test("surfaces a child permission from the same directory store when the child record is only global", () => {
    const root = session("ses_root", "/work/project")
    const child = session("ses_child", "/work/project", "ses_root")
    const store = manager.ensureChild("/work/project", { bootstrap: false })
    store.setState({ session: [root], permission: { ses_child: [permission] }, form: { ses_child: [form] } })
    useGlobalSessionsStore.getState().applySnapshot([root, child], [])

    const requests = composerRequestReader(manager, store, "ses_root").read()

    expect(requests.permissions).toEqual([permission])
    expect(requests.forms).toEqual([form])
  })

  test("surfaces a child permission when the child record is in the local session list", () => {
    const root = session("ses_root", "/work/project")
    const child = session("ses_child", "/work/project", "ses_root")
    const store = manager.ensureChild("/work/project", { bootstrap: false })
    store.setState({ session: [root, child], permission: { ses_child: [permission] }, form: {} })
    useGlobalSessionsStore.getState().applySnapshot([root, child], [])

    const requests = composerRequestReader(manager, store, "ses_root").read()

    expect(requests.permissions).toEqual([permission])
  })
})
