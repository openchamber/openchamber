import { afterEach, beforeEach, expect, test } from "bun:test"
import { Window } from "happy-dom"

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
const { getHighlightedSessionId: highlighted, selectSession } = await import("./session-select")

const initial = useSessionUIStore.getState()
let opened: string[]

const paint = () => {
  for (const run of frames.splice(0)) run()
  for (const run of nextTasks.splice(0)) run()
}

beforeEach(() => {
  opened = []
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
  useSessionUIStore.setState(initial, true)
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
