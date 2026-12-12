import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test"

import { ChildStoreManager } from "./child-store"
import { applySessionEventToGlobalSessions } from "./session-event-router"
import { readVisitBaseline } from "./session-unread"
import { setSyncRefs } from "./sync-refs"
import { useSessionUIStore } from "./session-ui-store"
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import { useProjectsStore } from "@/stores/useProjectsStore"
import { opencodeClient } from "@/lib/opencode/client"
import type { Session } from "@/lib/opencode/model"
import { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } from "@/lib/runtime-switch"

/**
 * Unknown selections wait for session detail before publishing a directory.
 * Known registered projects still open synchronously, and a late resolution
 * cannot overwrite a confirmed selection or a newer navigation.
 */

const PARENT = "/repo"
const WORKTREE = "/repo/.worktrees/feature"
let SESSION_ID = "ses_directory_adoption"
let run = 0

const indexSessionIn = (
  manager: ChildStoreManager,
  directory: string,
  recordDirectory: string = directory,
): void => {
  const store = manager.ensureChild(directory, { bootstrap: false })
  store.setState({
    session: [{ id: SESSION_ID, directory: recordDirectory, title: "test" } as never],
  })
}

let manager: ChildStoreManager
const originalGetSessionUnscoped = opencodeClient.getSessionUnscoped
const originalProjects = useProjectsStore.getState().projects
let resolveDetail: (session: Session) => void
const record = (directory: string): Session => ({
  id: SESSION_ID, directory, projectID: "repo", title: "test", cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
})
const settle = async () => { for (let i = 0; i < 40; i += 1) await Promise.resolve() }

beforeEach(() => {
  SESSION_ID = `ses_directory_adoption_${++run}`
  manager = new ChildStoreManager()
  setSyncRefs({} as never, manager, PARENT)
  useSessionUIStore.getState().setCurrentSession(null)
  useProjectsStore.setState({ projects: [{ id: "repo", path: PARENT }, { id: "windows", path: "C:/repo" }] })
  const detail = new Promise<Session>((resolve) => { resolveDetail = resolve })
  opencodeClient.getSessionUnscoped = () => detail
})
afterEach(async () => {
  useSessionUIStore.getState().setCurrentSession(null)
  resolveDetail(record(WORKTREE))
  await settle()
  opencodeClient.getSessionUnscoped = originalGetSessionUnscoped
  useProjectsStore.setState({ projects: originalProjects })
})

describe("adoptAuthoritativeSessionDirectory", () => {
  test("opens a globally indexed Windows worktree session before its child store bootstraps", () => {
    const sessionId = "ses_windows_global_directory"
    useGlobalSessionsStore.getState().upsertSession({
      id: sessionId,
      projectID: "windows-project",
      directory: "c:\\repo\\.worktrees\\feature",
      title: "Worktree session",
      cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: 1, updated: 1 },
    })
    try {
      useSessionUIStore.getState().setCurrentSession(sessionId)

      expect(useSessionUIStore.getState().currentSessionDirectory).toBe("C:/repo/.worktrees/feature")
      expect(useSessionUIStore.getState().getDirectoryForSession(sessionId)).toBe("C:/repo/.worktrees/feature")
    } finally {
      useGlobalSessionsStore.getState().removeSessions([sessionId])
    }
  })

  test("a cold link waits for the directory without starting at the first unread reply", async () => {
    useSessionUIStore.getState().setCurrentSession(SESSION_ID)
    expect(useSessionUIStore.getState().currentSessionId).toBeNull()

    indexSessionIn(manager, WORKTREE)
    useSessionUIStore.getState().adoptAuthoritativeSessionDirectory()
    expect(useSessionUIStore.getState().currentSessionId).toBeNull()
    resolveDetail(record(WORKTREE))
    await settle()

    expect(useSessionUIStore.getState().currentSessionDirectory).toBe(WORKTREE)
    expect(readVisitBaseline(SESSION_ID)).toBeUndefined()
  })

  test("keeps a pin without its revert details when the session list is still loading", async () => {
    useSessionUIStore.getState().setCurrentSession(SESSION_ID)
    resolveDetail({
      ...record(WORKTREE),
      metadata: { openchamber: { pinned: { at: 1 } } },
      revert: { messageID: "msg_revert", snapshot: "gitsha", files: [] },
    })
    await settle()

    expect(useGlobalSessionsStore.getState().entityById.get(SESSION_ID)?.revert).toEqual({ messageID: "msg_revert" })
  })

  test("believes the session record over the store that merely holds it", () => {
    // A project's session list includes the sessions of its worktrees so the
    // sidebar can group them, so the parent store holds this session while the
    // session itself reports the worktree. Ownership comes from the record.
    indexSessionIn(manager, PARENT, WORKTREE)
    useSessionUIStore.getState().setCurrentSession(SESSION_ID)

    useSessionUIStore.getState().adoptAuthoritativeSessionDirectory()

    expect(useSessionUIStore.getState().currentSessionDirectory).toBe(WORKTREE)
  })

  test("does nothing while the owning directory is still unknown", () => {
    useSessionUIStore.getState().setCurrentSession(SESSION_ID)
    const before = useSessionUIStore.getState().currentSessionDirectory

    useSessionUIStore.getState().adoptAuthoritativeSessionDirectory()

    expect(useSessionUIStore.getState().currentSessionDirectory).toBe(before)
  })

  test("never rewrites a selection that was confirmed at selection time", () => {
    useSessionUIStore.getState().setCurrentSession(SESSION_ID, WORKTREE)
    expect(useSessionUIStore.getState().currentSessionDirectory).toBe(WORKTREE)

    // A different directory claiming the session must not move a confirmed
    // selection: the confirmed value outranks anything sync learns later.
    indexSessionIn(manager, PARENT)
    useSessionUIStore.getState().adoptAuthoritativeSessionDirectory()

    expect(useSessionUIStore.getState().currentSessionDirectory).toBe(WORKTREE)
  })

  test("a notification lookup cannot reopen a session after switching away and back", async () => {
    const runtime = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() }
    const fetch = spyOn(globalThis, "fetch").mockImplementation(async () => new Response(null, { status: 404 }))
    try {
      useSessionUIStore.getState().setCurrentSession(SESSION_ID)
      switchRuntimeEndpoint({ apiBaseUrl: "https://other.test" })
      switchRuntimeEndpoint(runtime)
      resolveDetail(record(WORKTREE))
      await settle()
      expect(useSessionUIStore.getState().currentSessionId).toBeNull()
      expect(useGlobalSessionsStore.getState().entityById.has(SESSION_ID)).toBe(false)
    } finally {
      fetch.mockRestore()
    }
  })

  for (const change of ["deleted", "archived"]) {
    test(`a late lookup cannot restore a session ${change} during the read`, async () => {
      useSessionUIStore.getState().setCurrentSession(SESSION_ID)
      applySessionEventToGlobalSessions(change === "deleted"
        ? { type: "session.deleted", properties: { sessionID: SESSION_ID } }
        : { type: "session.patched", properties: { sessionID: SESSION_ID, patch: { time: { archived: 2 } } } })
      resolveDetail(record(WORKTREE))
      await settle()
      expect(useSessionUIStore.getState().currentSessionId).toBeNull()
      expect(useGlobalSessionsStore.getState().entityById.has(SESSION_ID)).toBe(false)
    })
  }

  test("a late resolution is a no-op for a session that is no longer selected", async () => {
    useSessionUIStore.getState().setCurrentSession(SESSION_ID)
    indexSessionIn(manager, WORKTREE)
    useSessionUIStore.getState().setCurrentSession("ses_other", PARENT)

    // Whatever the new selection resolved to, a late adoption for the previous
    // session must not touch it.
    const before = useSessionUIStore.getState().currentSessionDirectory
    useSessionUIStore.getState().adoptAuthoritativeSessionDirectory(SESSION_ID)
    resolveDetail(record(WORKTREE))
    await settle()

    expect(useSessionUIStore.getState().currentSessionId).toBe("ses_other")
    expect(useSessionUIStore.getState().currentSessionDirectory).toBe(before)
  })
})
