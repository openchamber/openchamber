import { describe, expect, test } from "bun:test"

import { areaOf, attributeTasks, longTasks, summarizeLoad } from "./load-analysis.mjs"

const MAIN = { pid: 1, tid: 1 }
const run = (ts, ms, cpuMs = ms) => ({ ...MAIN, ph: "X", name: "RunTask", ts: ts * 1000, dur: ms * 1000, tdur: cpuMs * 1000 })
const inner = (name, ts, ms, args) => ({ ...MAIN, ph: "X", name, ts: ts * 1000, dur: ms * 1000, args })
const named = { ...MAIN, ph: "M", name: "thread_name", args: { name: "CrRendererMain" } }

describe("longTasks", () => {
  test("reports only main-thread tasks over the limit, with their trigger and native split", () => {
    const found = longTasks([
      named,
      { ...run(0, 500), tid: 2 },
      run(10, 5),
      run(100, 40),
      inner("TimerFire", 101, 20),
      inner("UpdateLayoutTree", 121, 6, { elementCount: 900 }),
      inner("Layout", 128, 4),
      inner("MinorGC", 103, 2),
      run(1000, 10),
    ])
    expect(found.tasks).toHaveLength(1)
    expect(found.tasks[0]).toMatchObject({ ms: 40, trigger: "TimerFire", elements: 900, native: { style: 6, layout: 4, paint: 0, gc: 2 } })
  })

  test("counts nested native events once", () => {
    const { tasks } = longTasks([named, run(0, 30), inner("MajorGC", 1, 10), inner("V8.GCFinalizeMC", 2, 5)])
    expect(tasks[0].native.gc).toBe(10)
  })

  test("says when the trace holds no main thread instead of reading as quiet", () => {
    expect(longTasks([run(0, 30)]).found).toBe(false)
    expect(summarizeLoad(longTasks([run(0, 30)]))).toBeNull()
  })
})

test("summarizeLoad separates waiting for the machine from CPU time", () => {
  const summary = summarizeLoad(longTasks([named, run(0, 60, 12), run(100, 20, 20), run(59_999, 1)]))
  expect(summary).toMatchObject({ over16PerMinute: 2, over16CpuPerMinute: 1, over50PerMinute: 1, over50Cpu: 0, longestMs: 60, longestCpuMs: 20 })
})

describe("attributeTasks", () => {
  const frame = (id, functionName, url, children = []) => ({ id, callFrame: { functionName, url, lineNumber: 0, columnNumber: 0 }, children })
  const profile = {
    startTime: 0,
    nodes: [frame(1, "(root)", "", [2, 5]), frame(2, "flush", "sync", [3]), frame(3, "SessionNodeItem", "sidebar", [4]), frame(4, "jsx", "react"), frame(5, "(garbage collector)", "")],
    samples: [4, 4, 5, 2, 2],
    timeDeltas: [1000, 1000, 1000, 1000, 1000],
  }
  const mapPosition = (url) => ({ source: { sync: "ui/src/sync/event-pipeline.ts", sidebar: "ui/src/components/session/sidebar/Row.tsx", react: "nm:react/jsx-runtime.js" }[url], line: 1 })

  test("gives a sample to the deepest application code and leaves out other tasks", () => {
    const { areas, functions } = attributeTasks(profile, [{ ts: 0, ms: 3.5 }], mapPosition)
    expect(areas).toEqual([{ key: "sidebar", ms: 2 }, { key: "garbage collection", ms: 1 }])
    expect(functions).toContainEqual({ key: "flush ui/src/sync/event-pipeline.ts:1", ms: 2 })
  })
})

test("areaOf names the owner of a source file", () => {
  expect(areaOf("ui/src/components/session/sidebar/Row.tsx")).toBe("sidebar")
  expect(areaOf("ui/src/components/chat/work-status/subagentCost.ts")).toBe("subagent rows")
  expect(areaOf("nm:react-dom/client.js")).toBeNull()
})
