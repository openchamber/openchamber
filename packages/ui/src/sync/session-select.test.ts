import { afterEach, beforeEach, expect, test } from "bun:test"
import { Window } from "happy-dom"
import type { Session } from "@/lib/opencode/model"

const dom = new Window({ url: "http://localhost/" })
const frames: Array<() => void> = []
const nextTasks: Array<() => void> = []
Object.assign(globalThis, { window: dom, document: dom.document, localStorage: dom.localStorage, fetch: () => new Promise(() => undefined) })
Object.assign(dom, {
  requestAnimationFrame: (run: () => void) => frames.push(run),
  cancelAnimationFrame: (handle: number) => { frames[handle - 1] = () => undefined },
  setTimeout: (run: () => void) => nextTasks.push(run),
  clearTimeout: (handle: number) => { nextTasks[handle - 1] = () => undefined },
})

const { useSessionUIStore } = await import("./session-ui-store")
const { useGlobalSessionsStore } = await import("@/stores/useGlobalSessionsStore")
const { useUIStore } = await import("@/stores/useUIStore")
const { useGlobalSessionStatusStore } = await import("./global-session-status")
const { getHighlightedSessionId: highlighted, getPreviewedSessionId: previewed, isTranscriptCurrent, readTranscriptVersion, recordTranscript, retainTranscript, selectSession } = await import("./session-select")

const { registerTranscriptTail } = await import("./transcript-tail")

const initial = useSessionUIStore.getState()
let opened: string[]
let releaseTranscript = () => {}

const paint = () => {
  for (const run of frames.splice(0)) run()
  for (const run of nextTasks.splice(0)) run()
}

beforeEach(() => {
  opened = []
  releaseTranscript = retainTranscript("b")
  useSessionUIStore.setState({
    currentSessionId: "a",
    setCurrentSession: async (id) => {
      if (id) opened.push(id)
      useSessionUIStore.setState({ currentSessionId: id })
    },
  })
})
afterEach(() => {
  paint()
  releaseTranscript()
  useSessionUIStore.setState(initial, true)
  useGlobalSessionsStore.setState({ entityById: new Map() })
  useGlobalSessionStatusStore.setState({ activeSessionIds: new Set() })
})

test("a pressed row is highlighted before its session opens", () => {
  selectSession("b", "/project")
  expect(highlighted()).toBe("b")
  expect(opened).toEqual([])
  paint()
  expect(opened).toEqual(["b"])
  expect(highlighted()).toBe("b")
})

test("presses inside one frame open only the last session", () => {
  selectSession("b", "/project")
  selectSession("c", "/project")
  paint()
  expect(opened).toEqual(["c"])
})

test("pressing the open session again drops the pending one", () => {
  selectSession("b", "/project")
  selectSession("a", "/project")
  expect(highlighted()).toBe("a")
  paint()
  expect(opened).toEqual([])
})

test("a session opened by something else meanwhile wins over the press", () => {
  selectSession("b", "/project")
  void useSessionUIStore.getState().setCurrentSession("c")
  expect(highlighted()).toBe("c")
  paint()
  expect(opened).toEqual(["c"])
  expect(highlighted()).toBe("c")
})

const record = (time: Partial<Session["time"]> = {}): Session => ({
  id: "b", directory: "/project", projectID: "project", title: "b", cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1, ...time },
})
const hold = (session: Session) => useGlobalSessionsStore.setState({ entityById: new Map([[session.id, session]]) })
const runs = (...ids: string[]) => useGlobalSessionStatusStore.setState({ activeSessionIds: new Set(ids) })
const visitThenLeave = () => {
  hold(record())
  selectSession("b", "/project")
  paint()
  selectSession("a", "/project")
  paint()
}

test("a session nothing happened in since the last visit shows with the press and stays shown", () => {
  visitThenLeave()
  selectSession("b", "/project")
  expect(previewed()).toBe("b")
  paint()
  expect(previewed()).toBe("b")
  void useSessionUIStore.getState().setCurrentSession("c")
  void useSessionUIStore.getState().setCurrentSession("b")
  expect(previewed()).toBeNull()
})

test("a session that wrote or ran since it was shown is highlighted but not shown as it was", () => {
  const changes = [() => hold(record({ updated: 2 })), () => runs("b")]
  for (const change of changes) {
    runs()
    visitThenLeave()
    change()
    selectSession("b", "/project")
    expect(highlighted()).toBe("b")
    expect(previewed()).toBeNull()
    paint()
    selectSession("a", "/project")
    paint()
  }
})

test("a session left while it was running is not shown as it was after it stops", () => {
  hold(record())
  selectSession("b", "/project")
  paint()
  runs("b")
  selectSession("a", "/project")
  paint()
  runs()
  selectSession("b", "/project")
  expect(previewed()).toBeNull()
})

test("a hidden transcript brought up to date shows with the press, whether its session runs or stopped", () => {
  visitThenLeave()
  hold(record({ updated: 2 }))
  expect(isTranscriptCurrent("b")).toBe(false)
  recordTranscript("b", readTranscriptVersion("b"))
  selectSession("b", "/project")
  expect(previewed()).toBe("b")
  paint()
  selectSession("a", "/project")
  paint()
  runs("b")
  recordTranscript("b", readTranscriptVersion("b"))
  expect(isTranscriptCurrent("b")).toBe(false)
  const release = registerTranscriptTail("b", { catchUp: () => true, follow: () => () => {} })
  selectSession("b", "/project")
  expect(previewed()).toBe("b")
  release()
})

test("a running session that finished a reply since its transcript was refreshed is not shown as it was", () => {
  visitThenLeave()
  runs("b")
  hold(record({ idle: 5 }))
  recordTranscript("b", readTranscriptVersion("b"))
  hold(record({ idle: 9 }))
  selectSession("b", "/project")
  expect(highlighted()).toBe("b")
  expect(previewed()).toBeNull()
})

test("a session pressed right before the window stops painting still opens", async () => {
  selectSession("b", "/project")
  await new Promise((resolve) => { setTimeout(resolve, 150) })
  expect(opened).toEqual(["b"])
})

test("a running session is shown as it was only when its transcript takes in the text received since", () => {
  visitThenLeave()
  runs("b")
  recordTranscript("b", readTranscriptVersion("b"))
  for (const caughtUp of [false, true]) {
    const release = registerTranscriptTail("b", { catchUp: () => caughtUp, follow: () => () => {} })
    selectSession("b", "/project")
    expect(highlighted()).toBe("b")
    expect(previewed()).toBe(caughtUp ? "b" : null)
    selectSession("a", "/project")
    release()
  }
})

test("a session with other panels open shows together with them, not before", () => {
  const panels = useUIStore.getState().contextPanelByDirectory
  hold(record())
  useSessionUIStore.setState({ currentSessionDirectory: "/plain" })
  selectSession("b", "/project")
  paint()
  selectSession("a", "/plain")
  paint()
  useUIStore.getState().openContextSurface("/project", "diff")
  try {
    selectSession("b", "/project")
    expect(highlighted()).toBe("b")
    expect(previewed()).toBeNull()
    paint()
    expect(opened.at(-1)).toBe("b")
    expect(previewed()).toBe("b")
  } finally {
    useUIStore.setState({ contextPanelByDirectory: panels })
  }
})
