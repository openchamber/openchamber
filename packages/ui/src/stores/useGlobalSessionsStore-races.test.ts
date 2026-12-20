import { ensureChatsRootDirectory } from '@/lib/chatDirectories';
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import type { Session } from "@/lib/opencode/model"
import type { SessionPage } from "@/lib/opencode/client"

import { opencodeClient } from "@/lib/opencode/client"
import { flushPendingSessionWrites } from "@/sync/persist-cache"
import { useGlobalSessionsStore } from "./useGlobalSessionsStore"

// Every test starts from no pending global snapshot: a complete load of one
// test would otherwise seed the next test's store.
beforeEach(() => {
  flushPendingSessionWrites()
})

type Deferred<T> = {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason: unknown) => void
}

const deferred = <T>(): Deferred<T> => {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

let listRequest: Deferred<Session[]>

// The store issues one paginated request per load/refresh scope and splits
// active/archived client-side, so restored sessions (`time.archived`
// falsy-but-present) stay visible in the active list. The mock serves that
// single request.
const listSessionsPage = async (): Promise<SessionPage> => ({
  sessions: await listRequest.promise,
  cursor: {},
})
const originalListSessionsPage = opencodeClient.listSessionsPage

const session = (id: string, title = id, archived?: number): Session => ({
  id,
  projectID: 'project',
  directory: '',
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  title,
  time: { created: 1, updated: 1, ...(archived !== undefined ? { archived } : {}) },
})

describe("global session mutation reconciliation", () => {
  test("only a complete machine slice replaces its active and archived records", async () => {
    const id = 'a1b2c3d4e5f6';
    const directory = `/nodes/${id}/repo`;
    const held = { ...session('held'), directory };
    const archived = { ...session('archive', 'archive', 3), directory };
    useGlobalSessionsStore.getState().applySnapshot([held, session('gone-on-hub')], [archived]);
    for (const slice of ['unknown', 'partial', 'stale', undefined, 'complete']) {
      opencodeClient.listSessionsPage = async () => ({
        sessions: [], cursor: {}, nodes: slice && [{ id, reach: 'online', state: slice }],
      });
      await useGlobalSessionsStore.getState().loadSessions();
      const state = useGlobalSessionsStore.getState();
      expect(state.activeSessions.map((row) => row.id)).toEqual(slice === 'complete' ? [] : ['held']);
      expect(state.archivedSessions.map((row) => row.id)).toEqual(slice === 'complete' ? [] : ['archive']);
    }
  });
  beforeEach(() => {
    listRequest = deferred<Session[]>()
    opencodeClient.listSessionsPage = listSessionsPage
    useGlobalSessionsStore.getState().resetForRuntimeSwitch()
  })

  afterEach(() => {
    opencodeClient.listSessionsPage = originalListSessionsPage
  })

  test("keeps a session created after a full load starts", async () => {
    const loading = useGlobalSessionsStore.getState().loadSessions()
    useGlobalSessionsStore.getState().upsertSession(session("created"))

    listRequest.resolve([])
    await loading

    expect(useGlobalSessionsStore.getState().activeSessions.map((item) => item.id)).toEqual(["created"])
  })

  test("does not resurrect a session deleted after a full load starts", async () => {
    const stale = session("deleted")
    useGlobalSessionsStore.getState().applySnapshot([stale], [])
    const loading = useGlobalSessionsStore.getState().loadSessions()
    useGlobalSessionsStore.getState().removeSessions([stale.id])

    listRequest.resolve([stale])
    await loading

    expect(useGlobalSessionsStore.getState().activeSessions).toEqual([])
    expect(useGlobalSessionsStore.getState().archivedSessions).toEqual([])
  })

  test("keeps an archive mutation newer than both list requests", async () => {
    const stale = session("archived")
    useGlobalSessionsStore.getState().applySnapshot([stale], [])
    const loading = useGlobalSessionsStore.getState().loadSessions()
    useGlobalSessionsStore.getState().archiveSessions([stale.id], 10)

    listRequest.resolve([stale])
    await loading

    expect(useGlobalSessionsStore.getState().activeSessions).toEqual([])
    expect(useGlobalSessionsStore.getState().archivedSessions[0]?.time.archived).toBe(10)
  })

  test("keeps a newer title when an older response finishes last", async () => {
    const stale = session("updated", "Old")
    useGlobalSessionsStore.getState().applySnapshot([stale], [])
    const loading = useGlobalSessionsStore.getState().loadSessions()
    useGlobalSessionsStore.getState().upsertSession(session("updated", "New"))

    listRequest.resolve([stale])
    await loading

    expect(useGlobalSessionsStore.getState().activeSessions[0]?.title).toBe("New")
  })

  test("uses commit-time state when the load fails", async () => {
    const created = session("created")
    const loading = useGlobalSessionsStore.getState().loadSessions()
    useGlobalSessionsStore.getState().upsertSession(created)

    listRequest.reject(new Error("unavailable"))
    await loading

    expect(useGlobalSessionsStore.getState().activeSessions).toEqual([created])
    expect(useGlobalSessionsStore.getState().status).toBe("error")
  })

  test("retains active and archived sessions after pagination stalls, then recovers on a complete refresh", async () => {
    const active = session("active")
    const archived = session("archived", "archived", 5)
    useGlobalSessionsStore.getState().applySnapshot([active], [archived])
    let calls = 0
    opencodeClient.listSessionsPage = async () => {
      calls += 1
      return { sessions: [active], cursor: { next: "stalled" } }
    }

    const retained = await useGlobalSessionsStore.getState().loadSessions()

    expect(calls).toBe(2)
    expect(retained.activeSessions).toEqual([active])
    expect(retained.archivedSessions).toEqual([archived])
    expect(useGlobalSessionsStore.getState().status).toBe("error")

    opencodeClient.listSessionsPage = async () => ({ sessions: [active, archived], cursor: {} })
    await useGlobalSessionsStore.getState().loadSessions()

    expect(useGlobalSessionsStore.getState().status).toBe("ready")
    expect(useGlobalSessionsStore.getState().activeSessions).toEqual([active])
    expect(useGlobalSessionsStore.getState().archivedSessions).toEqual([archived])
  })

  test("retains directory sessions when its pagination cannot establish completeness", async () => {
    const active = { ...session("active"), directory: "/source" }
    const archived = { ...session("archived", "archived", 5), directory: "/source" }
    useGlobalSessionsStore.getState().applySnapshot([active], [archived])
    opencodeClient.listSessionsPage = async () => ({ sessions: [active], cursor: { next: "stalled" } })

    const retained = await useGlobalSessionsStore.getState().refreshSessionsForDirectories(["/source"])

    expect(retained.activeSessions).toEqual([active])
    expect(retained.archivedSessions).toEqual([archived])
  })

  test("splits a restored session into the active list", async () => {
    const loading = useGlobalSessionsStore.getState().loadSessions()

    listRequest.resolve([session("active"), session("archived", "archived", 5), session("restored", "restored", 0)])
    await loading

    expect(useGlobalSessionsStore.getState().activeSessions.map((item) => item.id)).toEqual(["active", "restored"])
    expect(useGlobalSessionsStore.getState().archivedSessions.map((item) => item.id)).toEqual(["archived"])
    expect(useGlobalSessionsStore.getState().status).toBe("ready")
  })

  test("does not undo a move while refreshing the source directory", async () => {
    const source = { ...session("moved"), directory: "/source" } as Session
    const destination = { ...source, directory: "/destination" } as Session
    useGlobalSessionsStore.getState().applySnapshot([source], [])
    const refreshing = useGlobalSessionsStore.getState().refreshSessionsForDirectories(["/source"])
    useGlobalSessionsStore.getState().upsertSession(destination)

    listRequest.resolve([source])
    await refreshing

    expect(useGlobalSessionsStore.getState().sessionsByDirectory.get("/source")).toBe(undefined)
    expect(useGlobalSessionsStore.getState().sessionsByDirectory.get("/destination")?.[0]?.id).toBe("moved")
  })

  test("keeps a restore mutation newer than the directory refresh", async () => {
    const archived = { ...session("restored", "restored", 5), directory: "/source" } as Session
    useGlobalSessionsStore.getState().applySnapshot([], [archived])
    const refreshing = useGlobalSessionsStore.getState().refreshSessionsForDirectories(["/source"])
    useGlobalSessionsStore.getState().upsertSession({ ...archived, time: { ...archived.time, archived: 0 } })

    // The server still reports the pre-restore row for this directory.
    listRequest.resolve([archived])
    await refreshing

    expect(useGlobalSessionsStore.getState().activeSessions.map((item) => item.id)).toEqual(["restored"])
    expect(useGlobalSessionsStore.getState().archivedSessions).toEqual([])
  })
})

describe("live directory-store sessions offered to a load", () => {
  const work = (state: "open" | "done") => ({ openchamber: { work: { state } } })
  const inDirectory = (directory: string, base: Session, metadata?: Session["metadata"]): Session => {
    const placed: Session = { ...base, directory }
    if (metadata) placed.metadata = metadata
    return placed
  }

  beforeEach(() => {
    listRequest = deferred<Session[]>()
    opencodeClient.listSessionsPage = listSessionsPage
    useGlobalSessionsStore.getState().resetForRuntimeSwitch()
  })

  afterEach(() => {
    opencodeClient.listSessionsPage = originalListSessionsPage
  })

  test("a directory refresh keeps the known record over an older live copy", async () => {
    const closed = inDirectory("/repo", session("closed"), work("done"))
    useGlobalSessionsStore.getState().applySnapshot([closed], [])
    // Another directory's store still holds the session as it was before the
    // user marked it done.
    const liveCopy = inDirectory("/repo", session("closed"), work("open"))
    const refreshing = useGlobalSessionsStore.getState().refreshSessionsForDirectories(["/worktree"], [liveCopy])

    listRequest.resolve([])
    await refreshing

    expect(useGlobalSessionsStore.getState().activeSessions.map((item) => item.metadata)).toEqual([work("done")])
  })

  test("a directory refresh keeps the server's record over an older live copy", async () => {
    const liveCopy = inDirectory("/repo", session("closed"), work("open"))
    const refreshing = useGlobalSessionsStore.getState().refreshSessionsForDirectories(["/repo"], [liveCopy])

    listRequest.resolve([inDirectory("/repo", session("closed"), work("done"))])
    await refreshing

    expect(useGlobalSessionsStore.getState().activeSessions.map((item) => item.metadata)).toEqual([work("done")])
  })

  test("a failed load keeps the known record over an older live copy", async () => {
    const closed = inDirectory("/repo", session("closed"), work("done"))
    useGlobalSessionsStore.getState().applySnapshot([closed], [])
    const loading = useGlobalSessionsStore.getState().loadSessions([inDirectory("/repo", session("closed"), work("open"))])

    listRequest.reject(new Error("unavailable"))
    await loading

    expect(useGlobalSessionsStore.getState().activeSessions.map((item) => item.metadata)).toEqual([work("done")])
  })

  test("a live copy does not bring an archived session back", async () => {
    const archived = inDirectory("/repo", session("archived", "archived", 5))
    useGlobalSessionsStore.getState().applySnapshot([], [archived])
    const refreshing = useGlobalSessionsStore.getState().refreshSessionsForDirectories(
      ["/worktree"],
      [inDirectory("/repo", session("archived"))],
    )

    listRequest.resolve([])
    await refreshing

    expect(useGlobalSessionsStore.getState().activeSessions).toEqual([])
    expect(useGlobalSessionsStore.getState().archivedSessions.map((item) => item.id)).toEqual(["archived"])
  })

  test("a live session the list does not hold yet is added", async () => {
    const known = inDirectory("/repo", session("known"))
    useGlobalSessionsStore.getState().applySnapshot([known], [])
    const refreshing = useGlobalSessionsStore.getState().refreshSessionsForDirectories(
      ["/worktree"],
      [inDirectory("/other", session("unlisted"))],
    )

    listRequest.resolve([])
    await refreshing

    expect(useGlobalSessionsStore.getState().activeSessions.map((item) => item.id).sort()).toEqual(["known", "unlisted"])
  })

  test("a failed first load shows the live sessions", async () => {
    const loading = useGlobalSessionsStore.getState().loadSessions([inDirectory("/repo", session("live"))])

    listRequest.reject(new Error("unavailable"))
    await loading

    expect(useGlobalSessionsStore.getState().activeSessions.map((item) => item.id)).toEqual(["live"])
    expect(useGlobalSessionsStore.getState().status).toBe("error")
  })
})

describe("paginated global session load", () => {
  const PAGE_SIZE = 500
  let secondPage: Deferred<Session[]>
  let listCalls: number

  const firstPage = Array.from({ length: PAGE_SIZE }, (_, index) => ({
    ...session(`page1-${index}`),
    time: { created: 1, updated: 1000 - index },
  }) as Session)

  // Two pages: a full first page that names a cursor, then a short last page.
  const pagedListSessionsPage = async (options?: { cursor?: string }): Promise<SessionPage> => {
    listCalls += 1
    if (options?.cursor === undefined) return { sessions: firstPage, cursor: { next: "page-2" } }
    return { sessions: await secondPage.promise, cursor: {} }
  }

  const until = async (predicate: () => boolean): Promise<void> => {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      if (predicate()) return
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    throw new Error("condition never became true")
  }

  beforeEach(() => {
    secondPage = deferred<Session[]>()
    listCalls = 0
    opencodeClient.listSessionsPage = pagedListSessionsPage
    useGlobalSessionsStore.getState().resetForRuntimeSwitch()
  })

  afterEach(() => {
    opencodeClient.listSessionsPage = originalListSessionsPage
  })

  test("shows the first page before pagination finishes", async () => {
    const loading = useGlobalSessionsStore.getState().loadSessions()
    await until(() => useGlobalSessionsStore.getState().activeSessions.length > 0)

    const partial = useGlobalSessionsStore.getState()
    expect(partial.activeSessions).toHaveLength(PAGE_SIZE)
    expect(partial.status).toBe("loading")
    expect(partial.hasLoaded).toBe(false)
    expect(listCalls).toBe(2)

    const machine = "a1b2c3d4e5f6"
    opencodeClient.listSessionsPage = async () => ({
      sessions: [{ ...session("machine"), directory: `/nodes/${machine}/app` }], cursor: {}, nodes: [{ id: machine, state: "complete", reach: "online" }],
    })
    expect(await partial.refreshSessionHead({ machineId: machine })).toBe(true)
    expect(useGlobalSessionsStore.getState().entityById.has("machine")).toBe(true)
    secondPage.resolve([{ ...session("page2-0"), time: { created: 1, updated: 400 } } as Session])
    await loading

    const complete = useGlobalSessionsStore.getState()
    expect(complete.activeSessions).toHaveLength(PAGE_SIZE + 2)
    expect(complete.activeSessions.some((item) => item.id === "page2-0")).toBe(true)
    expect(complete.status).toBe("ready")
    expect(complete.hasLoaded).toBe(true)
  })

  test("keeps the persisted seed visible while pagination continues", async () => {
    const seeded = session("seeded")
    useGlobalSessionsStore.getState().upsertSession(seeded)

    const loading = useGlobalSessionsStore.getState().loadSessions()
    await until(() => useGlobalSessionsStore.getState().activeSessions.length > 1)

    expect(useGlobalSessionsStore.getState().activeSessions.some((item) => item.id === "seeded")).toBe(true)

    secondPage.resolve([])
    await loading
  })

  test("keeps an archive made between the first page and completion", async () => {
    const loading = useGlobalSessionsStore.getState().loadSessions()
    await until(() => useGlobalSessionsStore.getState().activeSessions.length > 0)

    useGlobalSessionsStore.getState().archiveSessions(["page1-0"], 42)

    secondPage.resolve([])
    await loading

    const state = useGlobalSessionsStore.getState()
    expect(state.activeSessions.some((item) => item.id === "page1-0")).toBe(false)
    expect(state.archivedSessions.map((item) => item.id)).toEqual(["page1-0"])
    expect(state.status).toBe("ready")
  })

  test("keeps the first page when a later page fails", async () => {
    const loading = useGlobalSessionsStore.getState().loadSessions()
    await until(() => useGlobalSessionsStore.getState().activeSessions.length > 0)

    secondPage.reject(new Error("unavailable"))
    await loading

    const state = useGlobalSessionsStore.getState()
    expect(state.activeSessions).toHaveLength(PAGE_SIZE)
    expect(state.status).toBe("error")
    expect(state.hasLoaded).toBe(false)
  })

  test("drops the pages when the runtime switches mid-load", async () => {
    const loading = useGlobalSessionsStore.getState().loadSessions()
    await until(() => useGlobalSessionsStore.getState().activeSessions.length > 0)

    useGlobalSessionsStore.getState().resetForRuntimeSwitch()
    secondPage.resolve([{ ...session("page2-0"), time: { created: 1, updated: 400 } } as Session])
    await loading

    const state = useGlobalSessionsStore.getState()
    expect(state.activeSessions).toEqual([])
    expect(state.archivedSessions).toEqual([])
    expect(state.hasLoaded).toBe(false)
    expect(state.status).toBe("idle")
  })
})

const originalHomeInfo = opencodeClient.getFilesystemHomeInfo;
opencodeClient.getFilesystemHomeInfo = async () => ({ home: '/home/user' });
await ensureChatsRootDirectory();
opencodeClient.getFilesystemHomeInfo = originalHomeInfo;
