#!/usr/bin/env node
/**
 * Frames of a session switch in a page that is already open.
 *
 * `profile:switch` launches its own browser and loads it. This probe attaches
 * to a running one over CDP, the stand's Chrome or the installed desktop app,
 * and only clicks sidebar rows, so the same command measures both. Every time
 * is taken in the page, from the release that makes the click (its event's own
 * timestamp) to the moment after the paint that shows the change.
 *
 *   node scripts/perf/switch-frames.mjs --port 9222 --sessions a,b,c --output <file>
 *
 * It never types, sends or scrolls, and opens the session that was open at the
 * start again when it ends. With --require-idle it stops as soon as the person
 * at the machine touches it.
 */

import { execFileSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import process from "node:process"

import { CdpClient, evaluateValue, findPageTarget, wait } from "./cdp.mjs"
import { percentile, round } from "./metrics.mjs"

const HELP = `Usage: node scripts/perf/switch-frames.mjs --port <port> --sessions <ids> [options]

Options:
  --port <port>        Debugging port of the running browser or desktop app
  --sessions <ids>     Comma-separated session ids, clicked in this order
  --repeat <n>         Passes through the list (default: 3)
  --gap <ms>           Wait between two switches (default: 2000)
  --rapid <ms>         Click the whole list with this gap, then watch the last
                       session; reports the acknowledgement of every click
  --control <n>        Windows without a click, for the page's own noise (default: 3)
  --hover <ms>         Rest the pointer on the row before the press (default: 0)
  --require-idle <s>   Stop unless the Mac's keyboard and mouse were untouched
                       for this many seconds
  --cpu-profile <file> Sample the page while it switches (adds load)
  --output <file>      Write every sample as JSON
  --help               Show this help`

const parseArgs = (argv) => {
  const options = { port: null, sessions: [], repeat: 3, gap: 2000, rapid: null, control: 3, hover: 0, requireIdle: null, cpuProfile: null, output: null }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (value === "--help") { console.log(HELP); process.exit(0) }
    else if (value === "--port") options.port = Number(argv[++index])
    else if (value === "--sessions") options.sessions = String(argv[++index]).split(",").filter(Boolean)
    else if (value === "--repeat") options.repeat = Number(argv[++index])
    else if (value === "--gap") options.gap = Number(argv[++index])
    else if (value === "--rapid") options.rapid = Number(argv[++index])
    else if (value === "--control") options.control = Number(argv[++index])
    else if (value === "--hover") options.hover = Number(argv[++index])
    else if (value === "--require-idle") options.requireIdle = Number(argv[++index])
    else if (value === "--cpu-profile") options.cpuProfile = argv[++index]
    else if (value === "--output") options.output = argv[++index]
    else throw new Error(`Unknown option: ${value}`)
  }
  if (!options.port || options.sessions.length < 2) throw new Error("Pass --port and at least two --sessions")
  return options
}

const idleSeconds = () => {
  const text = execFileSync("ioreg", ["-c", "IOHIDSystem", "-d", "4"], { encoding: "utf8" })
  const match = /"HIDIdleTime" = (\d+)/.exec(text)
  if (!match) throw new Error("Could not read how long the Mac has been idle")
  return Number(match[1]) / 1e9
}

// Runs in the page. `watch(id)` arms one window; the press starts its clock.
const PAGE_PROBE = `(() => {
  if (window.__switchFrames) return true
  const visibleOpacity = (el) => {
    let value = 1
    for (let node = el; node && node !== document.documentElement; node = node.parentElement) value *= Number(getComputedStyle(node).opacity)
    return value
  }
  const main = () => document.querySelector('[data-chat-column="main"]')
  // A chat just left is only clipped until it leaves the accessibility tree.
  const shows = (el) => el.checkVisibility() && !el.closest('[style*="clip-path"]')
  const scroller = () => [...(main()?.querySelectorAll('[data-transcript]') ?? [])].find((el) => shows(el)) ?? null
  // Rows painted inside the chat viewport, top to bottom.
  const painted = () => {
    const node = scroller()
    if (!node) return []
    const view = node.getBoundingClientRect()
    if (view.height <= 0 || visibleOpacity(node) < 0.99) return []
    const rows = []
    for (const el of node.querySelectorAll('[data-message-id]')) {
      const rect = el.getBoundingClientRect()
      if (rect.height > 0 && rect.bottom > view.top && rect.top < view.bottom) rows.push({ id: el.getAttribute('data-message-id'), slice: el.getAttribute('data-message-slice'), top: rect.top - view.top, height: rect.height })
    }
    return rows
  }
  const place = () => {
    const node = scroller()
    if (!node) return null
    const first = painted()[0] ?? null
    return { fromEnd: Math.round(node.scrollHeight - node.scrollTop - node.clientHeight), anchor: first && { id: first.id, slice: first.slice, top: Math.round(first.top) }, height: node.scrollHeight }
  }
  const emptyBecause = () => {
    const transcripts = [...(main()?.querySelectorAll('[data-transcript]') ?? [])]
    const node = scroller()
    return { transcripts: transcripts.length, visible: transcripts.filter(shows).length, opacity: node && visibleOpacity(node), height: node?.scrollHeight ?? null, top: node?.scrollTop ?? null, rows: node?.querySelectorAll('[data-message-id]').length ?? null, reveal: document.querySelector('[data-timeline-reveal]')?.getAttribute('data-timeline-reveal') ?? null }
  }
  const current = () => document.querySelector('[data-session-row][aria-current="page"]')?.getAttribute('data-session-row') ?? null
  const state = { run: null, foreign: 0, expected: false }
  addEventListener('pointerdown', (event) => {
    if (!state.expected) { state.foreign += 1; return }
    state.expected = false
  }, { capture: true, passive: true })
  addEventListener('pointerup', (event) => {
    if (state.run && state.run.t0 === null) state.run.t0 = event.timeStamp
  }, { capture: true, passive: true })
  addEventListener('keydown', () => { state.foreign += 1 }, { capture: true, passive: true })
  const tasks = []
  new PerformanceObserver((list) => { for (const entry of list.getEntries()) tasks.push({ at: entry.startTime, ms: entry.duration }) }).observe({ type: 'longtask' })
  // A task posted from the frame waits behind the page's own tasks, so a frame's end comes from the browser's record of it.
  const LONG_FRAME_MS = 50
  const longFrames = []
  new PerformanceObserver((list) => { for (const entry of list.getEntries()) longFrames.push({ from: entry.startTime, to: entry.startTime + entry.duration }) }).observe({ type: 'long-animation-frame' })
  const clicks = []
  new PerformanceObserver((list) => { for (const entry of list.getEntries()) if (entry.name === 'pointerup') clicks.push({ at: entry.startTime, ms: entry.duration }) }).observe({ type: 'event', durationThreshold: 16 })
  const channel = new MessageChannel()
  const afterPaint = []
  channel.port1.onmessage = () => afterPaint.shift()?.(performance.now())
  const paintedAt = ({ drawn, seen }) => Math.min(seen, longFrames.find((frame) => frame.from <= drawn && frame.to >= drawn)?.to ?? drawn + LONG_FRAME_MS)
  const tick = (stamp) => {
    const run = state.run
    if (!run || run.done) return
    requestAnimationFrame(tick)
    if (run.t0 === null) return
    run.frames.push(stamp)
    const active = current()
    const rows = painted()
    const ids = [...new Set(rows.map((row) => row.id))]
    const drawn = performance.now()
    const last = run.views.at(-1)
    const key = ids.join()
    const at = place()
    const moved = last?.place?.anchor?.top !== at?.anchor?.top || last?.place?.anchor?.slice !== at?.anchor?.slice
    if (!last || last.key !== key || last.active !== active || moved) {
      const view = { drawn, seen: Infinity, active, key, ids, place: at }
      if (ids.length === 0) view.empty = emptyBecause()
      run.views.push(view)
      afterPaint.push((now) => { view.seen = now })
      channel.port2.postMessage(0)
    }
  }
  window.__switchFrames = {
    watch(id) { state.run = { id, t0: null, frames: [], views: [], before: { active: current(), ids: [...new Set(painted().map((row) => row.id))], place: place() }, startedAt: performance.now(), done: false }; requestAnimationFrame(tick) },
    expectPress() { state.expected = true },
    start() { if (state.run) state.run.t0 = performance.now() },
    finish() {
      const run = state.run
      run.done = true
      const from = run.t0 ?? run.startedAt
      const views = run.views.map(({ key, drawn, seen, ...view }) => ({ at: paintedAt({ drawn, seen }) - from, ...view }))
      return { id: run.id, pressed: run.t0 !== null, ack: views.find((view) => view.active === run.id)?.at ?? null, nextPaint: clicks.find((click) => Math.abs(click.at - from) < 1)?.ms ?? null, before: run.before, views, after: { active: current(), ids: [...new Set(painted().map((row) => row.id))], place: place() },
        frames: run.frames.map((stamp) => stamp - from), tasks: tasks.filter((task) => task.at + task.ms >= from).map((task) => ({ at: task.at - from, ms: task.ms })) }
    },
    foreign: () => state.foreign,
    current,
  }
  return true
})()`

const rowPoint = (client, id) => evaluateValue(client, `(() => {
  const row = [...document.querySelectorAll('[data-session-row=${JSON.stringify(id)}]')].find((el) => el.checkVisibility())
  if (!row) return null
  let rect = row.getBoundingClientRect()
  if (rect.top < 60 || rect.bottom > innerHeight - 40) { row.scrollIntoView({ block: 'center' }); rect = row.getBoundingClientRect() }
  const point = { x: rect.x + Math.min(70, rect.width / 2), y: rect.y + rect.height / 2 }
  return row.contains(document.elementFromPoint(point.x, point.y)) ? point : null
})()`)

const press = async (client, point) => {
  await evaluateValue(client, `window.__switchFrames.expectPress()`)
  await client.send("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", clickCount: 1 })
  await client.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", clickCount: 1 })
}

const spread = (values) => {
  const known = values.filter(Number.isFinite)
  return known.length === 0 ? null : { n: known.length, median: round(percentile(known, 0.5)), p95: round(percentile(known, 0.95)), max: round(Math.max(...known)) }
}

/**
 * Which session owns each message: what stayed on screen at the end of a
 * window that ended on that session. Built from every window, so a message
 * painted under the wrong session is recognised even on its first switch.
 */
const messageOwners = (samples) => {
  const owners = new Map()
  for (const sample of samples) if (sample.after.active === sample.id) for (const id of sample.after.ids) owners.set(id, sample.id)
  return owners
}

const judge = (sample, owners) => {
  const own = (view) => view.ids.length > 0 && view.ids.some((id) => !sample.before.ids.includes(id)) && view.ids.every((id) => (owners.get(id) ?? sample.id) === sample.id)
  const content = sample.views.find(own)
  const after = content ? sample.views.filter((view) => view.at >= content.at) : []
  const gaps = sample.frames.slice(1).map((stamp, index) => stamp - sample.frames[index])
  return {
    content: content?.at ?? null,
    // A frame with no message at all between the old chat and the new one.
    blankMs: sample.views.reduce((total, view, index) => total + (view.ids.length === 0 ? (sample.views[index + 1]?.at ?? view.at) - view.at : 0), 0),
    // How far a row already on screen moved after the session first showed.
    shift: content?.place?.anchor ? after.reduce((max, view) => (view.place?.anchor?.id === content.place.anchor.id && view.place.anchor.slice === content.place.anchor.slice ? Math.max(max, Math.abs(view.place.anchor.top - content.place.anchor.top)) : max), 0) : null,
    wrongAfterContent: after.filter((view) => view.ids.some((id) => owners.has(id) && owners.get(id) !== sample.id)).length,
    longestTask: sample.tasks.reduce((max, task) => Math.max(max, task.ms), 0),
    longestGap: gaps.reduce((max, gap) => Math.max(max, gap), 0),
    droppedFrames: gaps.reduce((total, gap) => total + Math.max(0, Math.round(gap / 16.67) - 1), 0),
    landed: sample.after.active === sample.id,
  }
}

/** How far the reader's row moved between leaving a session and coming back. */
const positionDrift = (left, back) => {
  if (!left || !back) return null
  if (left.fromEnd <= 40) return Math.max(0, back.fromEnd - 40)
  if (!left.anchor || !back.anchor) return null
  return left.anchor.id === back.anchor.id && left.anchor.slice === back.anchor.slice ? Math.abs(left.anchor.top - back.anchor.top) : Number.POSITIVE_INFINITY
}

const main = async () => {
  const options = parseArgs(process.argv.slice(2))
  const target = await findPageTarget(options.port)
  const client = new CdpClient(target.webSocketDebuggerUrl)
  await client.connect()
  const samples = []
  const controls = []
  let home = null
  const guard = async () => {
    if (options.requireIdle !== null && idleSeconds() < options.requireIdle) throw new Error("Someone is using the Mac; stopped")
    const foreign = await evaluateValue(client, `window.__switchFrames.foreign()`)
    if (foreign === null) throw new Error("The page was reloaded or its probe is gone; stopped")
    if (foreign > 0) throw new Error(`${foreign} input event(s) came from someone else; stopped`)
  }
  try {
    await client.send("Runtime.enable")
    if (await evaluateValue(client, PAGE_PROBE) !== true) throw new Error("The probe did not install in the page")
    home = await evaluateValue(client, `window.__switchFrames.current()`)
    await guard()
    for (let index = 0; index < options.control; index += 1) {
      await evaluateValue(client, `(window.__switchFrames.watch(null), window.__switchFrames.start())`)
      await wait(options.gap)
      controls.push(await evaluateValue(client, `window.__switchFrames.finish()`))
    }
    if (options.cpuProfile) {
      await client.send("Profiler.enable")
      await client.send("Profiler.setSamplingInterval", { interval: 250 })
      await client.send("Profiler.start")
    }
    const seen = new Set([home])
    for (let pass = 0; pass < options.repeat; pass += 1) {
      const clicked = []
      for (const [position, id] of options.sessions.entries()) {
        await guard()
        if (options.rapid === null && await evaluateValue(client, `window.__switchFrames.current()`) === id) continue
        const point = await rowPoint(client, id)
        if (!point) { console.warn(`${id} has no clickable row; skipped`); continue }
        await client.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point })
        if (options.hover > 0) await wait(options.hover)
        await evaluateValue(client, `window.__switchFrames.watch(${JSON.stringify(id)})`)
        await press(client, point)
        const last = position === options.sessions.length - 1
        await wait(options.rapid !== null && !last ? options.rapid : options.gap)
        const sample = await evaluateValue(client, `window.__switchFrames.finish()`)
        const visit = seen.has(id) ? "warm" : "cold"
        seen.add(id)
        clicked.push({ ...sample, visit, pass, rapid: options.rapid !== null && !last })
      }
      samples.push(...clicked)
    }
    if (options.cpuProfile) writeFileSync(options.cpuProfile, JSON.stringify((await client.send("Profiler.stop")).profile))
  } finally {
    const point = home ? await rowPoint(client, home).catch(() => null) : null
    if (point && (options.requireIdle === null || idleSeconds() >= 2)) await press(client, point)
    client.close()
  }

  const owners = messageOwners(samples)
  const leftAt = new Map()
  for (const sample of samples) {
    if (sample.before.active) leftAt.set(sample.before.active, sample.before.place)
    sample.drift = sample.visit === "warm" && !sample.rapid ? positionDrift(leftAt.get(sample.id), sample.after.place) : null
    Object.assign(sample, judge(sample, owners))
  }
  const summarize = (list) => ({
    switches: list.length,
    ack: spread(list.map((sample) => sample.ack)),
    content: spread(list.map((sample) => sample.content)),
    longestTask: spread(list.map((sample) => sample.longestTask)),
    longestGap: spread(list.map((sample) => sample.longestGap)),
    droppedFrames: spread(list.map((sample) => sample.droppedFrames)),
    blankMs: spread(list.map((sample) => sample.blankMs)),
    shift: spread(list.map((sample) => sample.shift)),
    drift: spread(list.map((sample) => sample.drift)),
    neverShown: list.filter((sample) => !sample.rapid && sample.content === null).length,
    wrong: list.filter((sample) => sample.wrongAfterContent > 0).length,
    movedAway: list.filter((sample) => !sample.landed).length,
  })
  const settled = samples.filter((sample) => !sample.rapid)
  const report = {
    control: summarize(controls.map((sample) => ({ ...sample, ...judge(sample, owners), landed: true, rapid: true }))),
    cold: summarize(settled.filter((sample) => sample.visit === "cold")),
    warm: summarize(settled.filter((sample) => sample.visit === "warm")),
    rapid: summarize(samples.filter((sample) => sample.rapid)),
  }
  for (const sample of samples) console.log(`${sample.visit} ${sample.id.slice(-6)}${sample.rapid ? " rapid" : ""} ack=${round(sample.ack ?? NaN, 0)} nextPaint=${sample.nextPaint} content=${round(sample.content ?? NaN, 0)} task=${round(sample.longestTask, 0)} gap=${round(sample.longestGap, 0)} dropped=${sample.droppedFrames} blank=${round(sample.blankMs, 0)} shift=${sample.shift} drift=${sample.drift} fromEnd=${sample.after.place?.fromEnd}`)
  console.log(JSON.stringify(report, null, 1))
  if (options.output) writeFileSync(options.output, JSON.stringify({ recordedAt: new Date().toISOString(), options, report, samples, controls }, null, 1))
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
