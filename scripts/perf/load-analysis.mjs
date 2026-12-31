/**
 * Pure analysis for `profile:load`: which main-thread tasks overran a frame
 * and what the time inside them went to.
 *
 * The trace says how long each task took and what native work it held; the CPU
 * profile, on the same monotonic clock, says which application code ran.
 */

import { percentile, round } from "./metrics.mjs"

const NATIVE = [
  ["style", new Set(["UpdateLayoutTree", "ScheduleStyleRecalculation", "ParseAuthorStyleSheet"])],
  ["layout", new Set(["Layout", "IntersectionObserverController::computeIntersections", "HitTest"])],
  ["paint", new Set(["PrePaint", "Paint", "Layerize", "Commit", "UpdateLayerTree", "CompositeLayers"])],
  ["gc", new Set(["MinorGC", "MajorGC", "V8.GCScavenger", "V8.GCFinalizeMC", "V8.GCIncrementalMarking"])],
]

// Deepest application frame wins, by source path.
const AREAS = [
  ["sidebar", /components\/session\/|components\/layout\/(Sidebar|sidebar)/],
  ["subagent rows", /subagent|session-children|childSession/i],
  ["chat", /components\/chat\/|components\/ui\/markdown|lib\/markdown/],
  ["size morph", /morph|useSize|animatedHeight/i],
  ["sync events", /src\/sync\/|lib\/opencode\//],
  ["stores", /src\/stores\//],
]

export const areaOf = (source) => {
  if (!source) return null
  for (const [area, pattern] of AREAS) if (pattern.test(source)) return area
  if (/react-dom|scheduler/.test(source)) return null
  if (source.startsWith("nm:")) return null
  return source.replace(/^.*?src\//, "").split("/").slice(0, 2).join("/")
}

/** The page's main thread: the `CrRendererMain` that ran the most tasks. */
const mainThreadOf = (events) => {
  const named = new Set(events.filter((event) => event.name === "thread_name" && event.args?.name === "CrRendererMain").map((event) => `${event.pid}:${event.tid}`))
  const counts = new Map()
  for (const event of events) {
    if (event.name !== "RunTask") continue
    const key = `${event.pid}:${event.tid}`
    if (named.has(key)) counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return [...counts].sort((left, right) => right[1] - left[1])[0]?.[0] ?? null
}

/** Time inside `task` covered by the outermost events of each native kind. */
const nativeTime = (inner) => {
  const totals = {}
  for (const [kind, names] of NATIVE) {
    let micros = 0
    let coveredUntil = -Infinity
    for (const event of inner) {
      if (!names.has(event.name)) continue
      const end = event.ts + event.dur
      if (end <= coveredUntil) continue
      micros += end - Math.max(event.ts, coveredUntil)
      coveredUntil = end
    }
    totals[kind] = micros / 1000
  }
  return totals
}

const TRIGGERS = ["TimerFire", "FireAnimationFrame", "FireIdleCallback", "WebSocketReceive", "EventDispatch", "RunMicrotasks"]

/** Every main-thread task over `minMs`, with its trigger and native split. */
export const longTasks = (events, { minMs = 16.7 } = {}) => {
  const main = mainThreadOf(events)
  if (!main) return { found: false, seconds: 0, busyMs: 0, tasks: [] }
  const onMain = events.filter((event) => event.ph === "X" && `${event.pid}:${event.tid}` === main).sort((left, right) => left.ts - right.ts || right.dur - left.dur)
  const runs = onMain.filter((event) => event.name === "RunTask")
  const first = runs[0].ts
  const last = runs.at(-1).ts + runs.at(-1).dur
  const tasks = []
  let cursor = 0
  for (const run of runs) {
    if (run.dur / 1000 <= minMs) continue
    while (cursor < onMain.length && onMain[cursor].ts < run.ts) cursor += 1
    const inner = []
    for (let index = cursor; index < onMain.length && onMain[index].ts < run.ts + run.dur; index += 1) if (onMain[index] !== run) inner.push(onMain[index])
    tasks.push({
      ts: run.ts,
      atSeconds: round((run.ts - first) / 1e6),
      ms: run.dur / 1000,
      cpuMs: Number.isFinite(run.tdur) ? run.tdur / 1000 : null,
      trigger: inner.find((event) => TRIGGERS.includes(event.name))?.name ?? "task",
      native: nativeTime(inner),
      elements: inner.reduce((total, event) => total + (event.name === "UpdateLayoutTree" ? event.args?.elementCount ?? 0 : 0), 0),
    })
  }
  return { found: true, seconds: (last - first) / 1e6, busyMs: runs.reduce((total, run) => total + run.dur, 0) / 1000, tasks }
}

/** Resolves every node of a CPU profile to `{ name, source, line }`, root first. */
const stacksOf = (profile, mapPosition) => {
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]))
  const parents = new Map()
  for (const node of profile.nodes) for (const child of node.children ?? []) parents.set(child, node.id)
  const cache = new Map()
  const stackOf = (id) => {
    const known = cache.get(id)
    if (known) return known
    const { callFrame } = nodes.get(id)
    const position = callFrame.url ? mapPosition(callFrame.url, callFrame.lineNumber + 1, callFrame.columnNumber) : null
    const parent = parents.get(id)
    const stack = [...(parent === undefined ? [] : stackOf(parent)), { name: callFrame.functionName || "(anonymous)", source: position?.source ?? null, line: position?.line ?? null }]
    cache.set(id, stack)
    return stack
  }
  return stackOf
}

/**
 * Splits the sampled time inside the given tasks by area and by function.
 * Native names (`(program)`, GC) keep their own rows: the trace explains them.
 */
export const attributeTasks = (profile, tasks, mapPosition = () => null) => {
  const stackOf = stacksOf(profile, mapPosition)
  const areas = new Map()
  const functions = new Map()
  const self = new Map()
  const add = (map, key, ms) => map.set(key, (map.get(key) ?? 0) + ms)
  let clock = profile.startTime
  let cursor = 0
  for (let index = 0; index < profile.samples.length; index += 1) {
    clock += profile.timeDeltas[index]
    const ms = (profile.timeDeltas[index + 1] ?? 0) / 1000
    while (cursor < tasks.length && tasks[cursor].ts + tasks[cursor].ms * 1000 < clock) cursor += 1
    const task = tasks[cursor]
    if (!task) break
    if (clock < task.ts) continue
    const stack = stackOf(profile.samples[index])
    const leaf = stack.at(-1)
    let area = null
    if (leaf.name === "(garbage collector)") area = "garbage collection"
    else if (leaf.name === "(program)") area = "native"
    else if (leaf.name === "(idle)") continue
    for (let depth = stack.length - 1; depth >= 0 && !area; depth -= 1) area = areaOf(stack[depth].source)
    area ??= stack.some((frame) => /react-dom/.test(frame.source ?? "")) ? "react" : "other script"
    add(areas, area, ms)
    task.areas ??= {}
    task.areas[area] = (task.areas[area] ?? 0) + ms
    const seen = new Set()
    for (const frame of stack) {
      const key = frame.source ? `${frame.name} ${frame.source}:${frame.line}` : frame.name
      if (!seen.has(key)) add(functions, key, ms)
      seen.add(key)
    }
    add(self, leaf.source ? `${leaf.name} ${leaf.source}:${leaf.line}` : leaf.name, ms)
  }
  const sorted = (map) => [...map].sort((left, right) => right[1] - left[1]).map(([key, ms]) => ({ key, ms: round(ms) }))
  return { areas: sorted(areas), functions: sorted(functions), self: sorted(self) }
}

/** The figures two runs are compared by. */
export const summarizeLoad = ({ found, seconds, busyMs, tasks }) => {
  if (!found) return null
  const minutes = seconds / 60
  const durations = tasks.map((task) => task.ms)
  const cpu = tasks.map((task) => task.cpuMs).filter((value) => value !== null)
  const native = {}
  for (const task of tasks) for (const [kind, ms] of Object.entries(task.native)) native[kind] = (native[kind] ?? 0) + ms
  return {
    seconds: round(seconds),
    mainBusyPercent: round((busyMs / (seconds * 1000)) * 100),
    over16PerMinute: round(durations.length / minutes),
    // Thread CPU time leaves out the time a busy machine kept the thread waiting.
    over16CpuPerMinute: cpu.length === tasks.length ? round(cpu.filter((value) => value > 16.7).length / minutes) : null,
    over50PerMinute: round(durations.filter((value) => value > 50).length / minutes),
    over50Cpu: cpu.length === tasks.length ? cpu.filter((value) => value > 50).length : null,
    longestMs: round(durations.reduce((max, value) => Math.max(max, value), 0)),
    longestCpuMs: cpu.length ? round(cpu.reduce((max, value) => Math.max(max, value), 0)) : null,
    p95Ms: durations.length ? percentile(durations, 0.95) : 0,
    longTaskMsPerMinute: round(durations.reduce((total, value) => total + value, 0) / minutes),
    nativeMsPerMinute: Object.fromEntries(Object.entries(native).map(([kind, ms]) => [kind, round(ms / minutes)])),
  }
}
