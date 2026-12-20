import { beforeEach, describe, expect, test } from "bun:test"

import type { Session } from "@/lib/opencode/model"
import { switchRuntimeEndpoint } from "@/lib/runtime-switch"
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import {
  hideSessionsUntilSettled,
  showSessionMetadata,
  showSessionTitle,
  usePendingSessionRemovalStore,
  withoutPendingRemovals,
} from "./session-optimistic-edits"

const session = (id: string, patch: Partial<Session> = {}): Session => ({
  id, projectID: "project", directory: "/repo", title: id, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
  metadata: {},
  ...patch,
})

const shown = (id: string): Session | undefined => useGlobalSessionsStore.getState().entityById.get(id)
const tracked = { openchamber: { work: { state: "open" } } }
const done = { openchamber: { work: { state: "done" } } }

describe("row edits shown before the server answers", () => {
  beforeEach(() => {
    switchRuntimeEndpoint({ apiBaseUrl: "https://edits.test", runtimeKey: "edits-test" })
    useGlobalSessionsStore.getState().resetForRuntimeSwitch()
    useGlobalSessionsStore.getState().applySnapshot([session("a")], [])
  })

  test("Track shows at the click and takes the server's copy when it is saved", () => {
    const edit = showSessionMetadata(shown("a")!, tracked)
    expect(shown("a")?.metadata).toEqual(tracked)

    const server = { ...tracked, other: true }
    expect(edit.confirm(server)?.metadata).toEqual(server)
    expect(shown("a")?.metadata).toEqual(server)
  })

  test("a refused Track goes back to what the row showed before", () => {
    const edit = showSessionMetadata(shown("a")!, tracked)
    edit.fail()
    expect(shown("a")?.metadata).toEqual({})
  })

  test("Track then Done: a refused Track does not undo the Done still in flight", () => {
    const track = showSessionMetadata(shown("a")!, tracked)
    const markDone = showSessionMetadata(shown("a")!, done)

    track.fail()
    expect(shown("a")?.metadata).toEqual(done)

    markDone.confirm(done)
    expect(shown("a")?.metadata).toEqual(done)
  })

  test("Track then Done saved with answers out of order: the row keeps Done", () => {
    const track = showSessionMetadata(shown("a")!, tracked)
    const markDone = showSessionMetadata(shown("a")!, done)
    markDone.confirm(done)
    track.confirm(tracked)
    expect(shown("a")?.metadata).toEqual(done)
  })

  test("when both overlapping writes are refused the row shows the state before the first", () => {
    const track = showSessionMetadata(shown("a")!, tracked)
    const markDone = showSessionMetadata(shown("a")!, done)
    markDone.fail()
    expect(shown("a")?.metadata).toEqual(done)
    track.fail()
    expect(shown("a")?.metadata).toEqual({})
  })

  test("a change the server sent meanwhile stays when the write is refused", () => {
    const edit = showSessionMetadata(shown("a")!, tracked)
    const fromServer = { openchamber: { work: { state: "done", by: "another device" } } }
    useGlobalSessionsStore.getState().upsertSession({ ...shown("a")!, metadata: fromServer })

    edit.fail()
    expect(shown("a")?.metadata).toEqual(fromServer)
  })

  test("a change the server sent between two refused writes is what the row goes back to", () => {
    const track = showSessionMetadata(shown("a")!, tracked)
    const fromServer = { openchamber: { goal: "set by the agent" } }
    useGlobalSessionsStore.getState().upsertSession({ ...shown("a")!, metadata: fromServer })
    const markDone = showSessionMetadata(shown("a")!, done)
    track.fail()
    markDone.fail()
    expect(shown("a")?.metadata).toEqual(fromServer)
  })

  test("a change the server sent after a saved write is kept when the other write is refused", () => {
    const track = showSessionMetadata(shown("a")!, tracked)
    const markDone = showSessionMetadata(shown("a")!, done)
    markDone.confirm(done)
    const fromServer = { openchamber: { work: { state: "done" }, goal: "set by the agent" } }
    useGlobalSessionsStore.getState().upsertSession({ ...shown("a")!, metadata: fromServer })
    track.fail()
    expect(shown("a")?.metadata).toEqual(fromServer)
  })

  test("a refused rename puts the old title back, a saved one keeps the new title", () => {
    const refused = showSessionTitle(shown("a")!, "New name")
    expect(shown("a")?.title).toBe("New name")
    refused.fail()
    expect(shown("a")?.title).toBe("a")

    const saved = showSessionTitle(shown("a")!, "Newer name")
    saved.confirm("Newer name")
    expect(shown("a")?.title).toBe("Newer name")
  })

  test("two renames answered out of order: the row and the returned record keep the newer title", () => {
    const first = showSessionTitle(shown("a")!, "First")
    const second = showSessionTitle(shown("a")!, "Second")
    second.confirm("Second")
    expect(first.confirm("First")?.title).toBe("Second")
    expect(shown("a")?.title).toBe("Second")
  })

  test("a write that settles after a server switch touches nothing on the new server", () => {
    const edit = showSessionTitle(shown("a")!, "New name")
    switchRuntimeEndpoint({ apiBaseUrl: "https://edits-b.test", runtimeKey: "edits-test-b" })
    useGlobalSessionsStore.getState().resetForRuntimeSwitch()
    useGlobalSessionsStore.getState().applySnapshot([session("a", { title: "Other server" })], [])

    edit.fail()
    expect(shown("a")?.title).toBe("Other server")
  })
})

describe("rows hidden while an archive or delete is in flight", () => {
  test("a row stays hidden until every hold on it is released", () => {
    const list = [session("a"), session("b")]
    const releaseDelete = hideSessionsUntilSettled(["a"])
    const releaseBatch = hideSessionsUntilSettled(["a", "b"])
    expect(withoutPendingRemovals(list, usePendingSessionRemovalStore.getState().ids).map((entry) => entry.id)).toEqual([])

    releaseBatch()
    releaseBatch()
    expect(withoutPendingRemovals(list, usePendingSessionRemovalStore.getState().ids).map((entry) => entry.id)).toEqual(["b"])

    releaseDelete()
    expect(withoutPendingRemovals(list, usePendingSessionRemovalStore.getState().ids)).toBe(list)
  })
})
