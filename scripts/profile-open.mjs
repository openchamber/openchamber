#!/usr/bin/env node
/**
 * Opens one long session as the first switch after a page load, many times,
 * and checks every painted frame after the reveal: how far the messages on
 * screen moved and how far the viewport sat from the end.
 *
 * `profile:switch` samples in `requestAnimationFrame`, before that frame's
 * resize observers. A chat that pins its end in a resize observer reads there
 * as displaced although the displaced state is never painted. This probe takes
 * the same reading in the frame callback (`early`) and again after the frame's
 * layout and resize observers (`painted`), and judges only `painted`.
 */

import { mkdir, readFile, writeFile } from "node:fs/promises"
import { execFileSync, spawn } from "node:child_process"
import { join, resolve } from "node:path"
import process from "node:process"

import { acquireMacHeavyJob } from "./lib/mac-check-coordination.mjs"
import { CdpClient, createPageTarget, evaluateValue, findPageTarget, launchChrome, reservePort, resolveChrome, resolveProfileDir, wait } from "./perf/cdp.mjs"
import { percentile, round } from "./perf/metrics.mjs"
import { expandProjects, settlePage } from "./perf/scenario.mjs"

const HELP = `Usage: bun run profile:open -- --session <id> --park <id> [options]

Opens a session as the first switch after a page load and reports what every
painted frame after the reveal showed.

Options:
  --url <url>             OpenChamber URL (default: http://127.0.0.1:4799)
  --session <id>          The long session to open (required)
  --park <id>             Session shown while the page loads (required)
  --repeat <n>            Cold opens (default: 10)
  --warm-up <n>           Opens before those, not counted, so the window knows
                          the sizes it saves between reloads (default: 0)
  --settle <seconds>      Longest wait after load before the click (default: 12);
                          0 clicks as soon as the row exists
  --hover <ms>            Rest the pointer on the row before pressing (default: 400)
  --window <ms>           How long after the reveal to watch (default: 1500)
  --direct                Load the page straight onto the session, no click
  --cpu-throttle <rate>   Slow the page's CPU
  --stream <ids>          Keep these sessions streaming (fixture provider; needs --dir)
  --stream-model <model>  Model for --stream (default: perf/agent-40tools-300cps)
  --unread <model>        Before each open, while another session is shown, let
                          the long session answer one prompt with this fixture
                          model, so it opens with an unread reply (needs --dir)
  --dir <path>            Project directory of the streamed sessions
  --inject-script <file>  Positive control, run in the page before it loads
  --writes                Record every scroll write with its stack (attribution)
  --attach-port <port>    Use the page of a running browser or desktop window
                          over its debugging port. Reloads it. Refuses to run
                          while someone is typing (--idle)
  --idle <seconds>        With --attach-port, input idle time required before
                          each open (default: 120)
  --budget-shift <px>     Fail when an open moved more than this after the reveal
  --output <directory>    Artifact directory (default: artifacts/open-profile-<time>)
  --help                  Show this help
`

const parseArgs = (argv) => {
  const options = {
    url: "http://127.0.0.1:4799", session: null, park: null, repeat: 10, warmUp: 0, settle: 12, hover: 400, window: 1500,
    direct: false, cpuThrottle: 1, stream: [], streamModel: "perf/agent-40tools-300cps", dir: null, unread: null,
    injectScript: null, writes: false, attachPort: null, idle: 120, budgetShift: null, output: null,
  }
  const values = {
    "--url": (value) => { options.url = value },
    "--session": (value) => { options.session = value },
    "--park": (value) => { options.park = value },
    "--repeat": (value) => { options.repeat = Number(value) },
    "--warm-up": (value) => { options.warmUp = Number(value) },
    "--settle": (value) => { options.settle = Number(value) },
    "--hover": (value) => { options.hover = Number(value) },
    "--window": (value) => { options.window = Number(value) },
    "--cpu-throttle": (value) => { options.cpuThrottle = Number(value) },
    "--stream": (value) => { options.stream = value.split(",").filter(Boolean) },
    "--stream-model": (value) => { options.streamModel = value },
    "--unread": (value) => { options.unread = value },
    "--dir": (value) => { options.dir = resolve(value) },
    "--inject-script": (value) => { options.injectScript = resolve(value) },
    "--attach-port": (value) => { options.attachPort = Number(value) },
    "--idle": (value) => { options.idle = Number(value) },
    "--budget-shift": (value) => { options.budgetShift = Number(value) },
    "--output": (value) => { options.output = value },
  }
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    if (flag === "--help") { console.log(HELP); process.exit(0) }
    if (flag === "--direct") options.direct = true
    else if (flag === "--writes") options.writes = true
    else if (values[flag]) values[flag](argv[++index])
    else throw new Error(`Unknown option: ${flag}`)
  }
  if (!options.session || !options.park) throw new Error("--session and --park are required")
  if (options.session === options.park) throw new Error("--park must be another session")
  const sends = options.stream.length > 0 || options.unread
  if (sends && !options.dir) throw new Error("--stream and --unread need --dir")
  if (sends && options.attachPort) throw new Error("--stream and --unread send prompts, so they never run against an attached window")
  for (const model of [options.streamModel, options.unread]) if (model && !model.startsWith("perf/")) throw new Error("Only fixture models (perf/...) can be prompted")
  if (!Number.isInteger(options.repeat) || options.repeat < 1) throw new Error("--repeat must be a positive integer")
  if (!Number.isInteger(options.warmUp) || options.warmUp < 0) throw new Error("--warm-up must be a whole number")
  return options
}

const buildProbeSource = (sessionId, { windowMs, writes, direct }) => `(() => {
  const state = { t0: null, visibleAt: null, frames: [], writes: [], anchors: null, done: false, before: new Set() }
  const rendered = () => [...document.querySelectorAll('[data-message-id]')].filter((el) => el.checkVisibility())
  const rowOf = (el) => el.closest('[data-list-row]')?.getAttribute('data-list-row') ?? el.getAttribute('data-message-id')
  const opacityOf = (el) => {
    let opacity = 1
    for (let node = el; node && node !== document.documentElement; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity)
    return opacity
  }
  const scrollerOf = (el) => el.closest('.chat-scroll')
  const selected = () => ${direct ? "true" : `document.querySelector('[data-session-row="${sessionId}"]')?.getAttribute('aria-current') === 'page'`}
  const read = () => {
    const fresh = selected() ? rendered().filter((el) => !state.before.has(el.getAttribute('data-message-id'))) : []
    const scroller = fresh.length > 0 ? scrollerOf(fresh[0]) : null
    if (!scroller) return null
    const box = scroller.getBoundingClientRect()
    const shown = []
    for (const el of fresh) {
      const rect = el.getBoundingClientRect()
      if (rect.height > 0 && rect.bottom > box.top && rect.top < box.bottom) shown.push([rowOf(el), Math.round((rect.top - box.top) * 10) / 10])
    }
    const first = fresh.find((el) => { const rect = el.getBoundingClientRect(); return rect.height > 0 && rect.bottom > box.top && rect.top < box.bottom })
    return {
      top: Math.round(scroller.scrollTop), height: scroller.scrollHeight, client: scroller.clientHeight,
      gap: Math.round((scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop) * 10) / 10,
      rows: scroller.querySelectorAll('[data-list-row]').length,
      tail: [...scroller.querySelectorAll('[data-list-row]')].slice(-4).map((el) => [el.getAttribute('data-list-row'), Math.round(el.getBoundingClientRect().height * 10) / 10]),
      opacity: first ? Math.round(opacityOf(first) * 100) / 100 : null, shown,
      offsets: state.anchors ? state.anchors.map((key) => {
        const el = scroller.querySelector('[data-list-row="' + CSS.escape(key) + '"]')
        return el ? Math.round((el.getBoundingClientRect().top - box.top) * 10) / 10 : null
      }) : null,
    }
  }
  // Resize observers run in passes, each one able to change what the next
  // reads. A chain of nested boxes, deeper than anything in the app so it never
  // limits the app's own passes, resizes one box per pass; the reading taken at
  // its end is what the frame paints.
  const PASSES = 8
  const DEPTH = 200
  const root = document.createElement('div')
  root.style.cssText = 'position:fixed;left:-10px;top:0;width:1px;height:1px;overflow:hidden;pointer-events:none;contain:strict'
  const chain = []
  let parent = root
  for (let depth = 0; depth < DEPTH + PASSES; depth += 1) {
    const box = document.createElement('div')
    parent.appendChild(box)
    parent = box
    if (depth >= DEPTH) { box.style.cssText = 'position:absolute;width:1px;height:1px'; chain.push(box) }
  }
  document.documentElement.appendChild(root)
  let early = null
  let frameAt = 0
  let wide = false
  let armed = false
  const width = () => (wide ? '2px' : '1px')
  const recordPainted = () => {
    if (state.t0 === null || state.done) return
    const painted = read()
    const at = Math.round((frameAt - state.t0) * 10) / 10
    const visible = painted !== null && painted.shown.length > 0 && painted.opacity >= 0.99
    if (visible && state.visibleAt === null) {
      state.visibleAt = at
      state.anchors = painted.shown.map(([key]) => key)
      painted.offsets = painted.shown.map(([, offset]) => offset)
    }
    state.frames.push({ at, early, painted })
    if (state.visibleAt !== null && at - state.visibleAt >= ${Number(windowMs)}) state.done = true
  }
  const observer = new ResizeObserver((entries) => {
    if (!armed) return
    const index = Math.max(...entries.map((entry) => chain.indexOf(entry.target)))
    if (index + 1 < chain.length) chain[index + 1].style.width = width()
    else { armed = false; recordPainted() }
  })
  for (const box of chain) observer.observe(box)
  const tick = (now) => {
    if (state.done) { observer.disconnect(); return }
    if (state.t0 !== null) {
      frameAt = now
      early = read()
      wide = !wide
      armed = true
      chain[0].style.width = width()
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
  if (${writes ? "true" : "false"}) {
    const note = (node, kind, value, from) => {
      if (state.t0 === null || state.done || !node.classList?.contains('chat-scroll')) return
      const stack = (new Error().stack ?? '').split('\\n').slice(3, 9).map((line) => line.trim().replace(/https?:\\/\\/[^/]+/, ''))
      state.writes.push({ at: Math.round((performance.now() - state.t0) * 10) / 10, kind, value: Math.round(Number(value)), from: Math.round(from), height: node.scrollHeight, stack })
    }
    const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')
    Object.defineProperty(Element.prototype, 'scrollTop', { ...descriptor, set(value) {
      note(this, 'scrollTop', value, descriptor.get.call(this))
      descriptor.set.call(this, value)
    } })
    const scrollTo = Element.prototype.scrollTo
    Element.prototype.scrollTo = function (...args) { note(this, 'scrollTo', args[0]?.top ?? args[1], this.scrollTop); return scrollTo.apply(this, args) }
  }
  window.__openchamberOpenProbe = {
    start() { state.before = new Set(rendered().map((el) => el.getAttribute('data-message-id'))); state.t0 = performance.now() },
    startDirect() { state.t0 = 0 },
    done() { return state.done },
    result() { state.done = true; root.remove(); return { visibleAt: state.visibleAt, frames: state.frames, writes: state.writes, anchors: state.anchors } },
  }
  return true
})()`

/** What the frames after the reveal showed, from one reading of each frame. */
const judge = (frames, visibleAt, pick) => {
  const after = frames.filter((frame) => frame.at >= visibleAt && frame[pick])
  let base = null
  let maxShift = 0
  let blindFrames = 0
  let movedFrames = 0
  let maxGap = 0
  let gapFrames = 0
  let maxTopJump = 0
  let lastMoveAt = null
  let previous = null
  for (const frame of after) {
    const reading = frame[pick]
    if (reading.offsets) {
      base ??= reading.offsets
      if (!reading.offsets.some((offset, index) => offset !== null && base[index] !== null)) blindFrames += 1
      const shift = reading.offsets.reduce((max, offset, index) => (offset === null || base[index] === null ? max : Math.max(max, Math.abs(offset - base[index]))), 0)
      maxShift = Math.max(maxShift, shift)
      const moved = previous?.offsets?.some((offset, index) => offset !== null && reading.offsets[index] !== null && Math.abs(offset - reading.offsets[index]) > 1) ?? false
      if (moved) { movedFrames += 1; lastMoveAt = round(frame.at - visibleAt, 0) }
    }
    if (previous) maxTopJump = Math.max(maxTopJump, Math.abs(reading.top - previous.top))
    if (reading.gap > 1) gapFrames += 1
    maxGap = Math.max(maxGap, reading.gap)
    previous = reading
  }
  return { frames: after.length, maxShift: round(maxShift), blindFrames, movedFrames, lastMoveAt, maxGap: round(maxGap), gapFrames, maxTopJump }
}

const CLI_PATH = resolve(import.meta.dirname, "../packages/web/bin/cli.js")

const sessionCli = (url, args) => new Promise((resolveRun, reject) => {
  const child = spawn(process.execPath, [CLI_PATH, "session", ...args, "--port", new URL(url).port, "--json"], { stdio: ["ignore", "pipe", "pipe"] })
  let stdout = ""
  child.stdout.on("data", (chunk) => { stdout += chunk })
  child.on("error", reject)
  child.on("close", (code) => {
    try { resolveRun(JSON.parse(stdout)) } catch { reject(new Error(`session ${args[0]} exited with ${code}: ${stdout.slice(0, 300)}`)) }
  })
})

const isBusy = async (options, id) => {
  const response = await fetch(`${options.url}/api/sessions/status`)
  const body = await response.json()
  const entry = (body.sessions ?? body)[id]
  return (entry?.type ?? entry?.status ?? entry?.status?.type) === "busy"
}

const prompt = async (options, id, model) => {
  for (let attempt = 0; ; attempt += 1) {
    const sent = await sessionCli(options.url, ["send", "--session", id, "--dir", options.dir, "--prompt", "Keep going with the next part.", "--model", model])
    if (sent?.status === "ok") return
    // A loaded machine answers after the CLI's own timeout; the prompt may have landed.
    await wait(2000)
    if (await isBusy(options, id)) return
    if (attempt === 4) throw new Error(`Could not prompt ${id}: ${JSON.stringify(sent).slice(0, 300)}`)
  }
}

const keepStreaming = (options) => Promise.all(options.stream.map(async (id) => {
  if (!(await isBusy(options, id))) await prompt(options, id, options.streamModel)
}))

const leaveUnread = async (options) => {
  if (!options.unread) return
  await prompt(options, options.session, options.unread)
  const deadline = Date.now() + 120_000
  await wait(1000)
  while (await isBusy(options, options.session)) {
    if (Date.now() > deadline) throw new Error("The long session did not finish its reply")
    await wait(300)
  }
}

const inputIdleSeconds = () => {
  const report = execFileSync("/usr/sbin/ioreg", ["-c", "IOHIDSystem", "-d", "4", "-r"], { encoding: "utf8" })
  const match = report.match(/"HIDIdleTime"\s*=\s*(\d+)/)
  if (!match) throw new Error("Could not read the input idle time")
  return Number(match[1]) / 1e9
}

const waitForIdleUser = async (options) => {
  if (!options.attachPort) return
  while (inputIdleSeconds() < options.idle) await wait(5000)
}

const main = async () => {
  const options = parseArgs(process.argv.slice(2))
  using coordination = { [Symbol.dispose]: options.attachPort ? () => {} : await acquireMacHeavyJob("profile") }
  const output = resolve(options.output ?? join("artifacts", `open-profile-${new Date().toISOString().replace(/[:.]/g, "-")}`))
  await mkdir(output, { recursive: true })

  const profile = options.attachPort ? null : resolveProfileDir(null, "open")
  const port = options.attachPort ?? await reservePort()
  const chrome = options.attachPort ? null : launchChrome({ chrome: resolveChrome(null), profileDir: profile.dir, port, headless: true })
  let client
  let injected = []
  try {
    const target = options.attachPort ? await findPageTarget(port) : await createPageTarget(port)
    client = new CdpClient(target.webSocketDebuggerUrl)
    await client.connect()
    for (const domain of ["Page", "Runtime", "Performance"]) await client.send(`${domain}.enable`)
    await client.send("Network.enable", { maxTotalBufferSize: 0, maxResourceBufferSize: 0 })
    if (!options.attachPort) {
      await client.send("Network.setBypassServiceWorker", { bypass: true })
      await client.send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
    }
    if (options.cpuThrottle > 1) await client.send("Emulation.setCPUThrottlingRate", { rate: options.cpuThrottle })
    const inject = async (source) => { injected.push((await client.send("Page.addScriptToEvaluateOnNewDocument", { source })).identifier) }
    if (options.injectScript) await inject(await readFile(options.injectScript, "utf8"))
    const probeSource = buildProbeSource(options.session, { windowMs: options.window, writes: options.writes, direct: options.direct })
    if (options.direct) await inject(`document.addEventListener("DOMContentLoaded", () => { ${probeSource}; window.__openchamberOpenProbe.startDirect() })`)

    const base = options.attachPort ? await evaluateValue(client, "location.href") : options.url
    const load = async (sessionId) => {
      const url = new URL(base)
      url.searchParams.set("session", sessionId)
      const loaded = client.once("Page.loadEventFired", 60_000)
      await client.send("Page.navigate", { url: url.toString() })
      await loaded
    }
    if (!options.attachPort) {
      await load(options.park)
      await expandProjects(client)
    }

    const opens = []
    for (let index = -options.warmUp; index < options.repeat; index += 1) {
      await waitForIdleUser(options)
      await keepStreaming(options)
      await load(options.direct ? options.session : options.park)
      if (!options.direct) {
        const rowSource = `(() => {
          const row = document.querySelector('[data-session-row="${options.session}"]')
          if (!row) return null
          row.scrollIntoView({ block: "center" })
          const rect = row.getBoundingClientRect()
          return { x: rect.x + 60, y: rect.y + rect.height / 2, active: row.getAttribute("aria-current") === "page" }
        })()`
        if (options.settle > 0) await settlePage(client, options.settle)
        await leaveUnread(options)
        let box = null
        for (let attempt = 0; attempt < 300 && !box; attempt += 1) {
          box = await evaluateValue(client, rowSource)
          if (!box) await wait(50)
        }
        if (!box) throw new Error(`No sidebar row for ${options.session}`)
        if (box.active) throw new Error("The session was already open, so nothing cold would be measured")
        await keepStreaming(options)
        await evaluateValue(client, probeSource)
        await client.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: box.x, y: box.y })
        if (options.hover > 0) await wait(options.hover)
        box = await evaluateValue(client, rowSource) ?? box
        await evaluateValue(client, "window.__openchamberOpenProbe.start()")
        await client.send("Input.dispatchMouseEvent", { type: "mousePressed", x: box.x, y: box.y, button: "left", clickCount: 1 })
        await client.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: box.x, y: box.y, button: "left", clickCount: 1 })
      }
      const deadline = Date.now() + 25_000
      while (Date.now() < deadline && !(await evaluateValue(client, "window.__openchamberOpenProbe?.done() ?? false"))) await wait(150)
      const result = await evaluateValue(client, "window.__openchamberOpenProbe.result()")
      const painted = result.visibleAt === null ? null : judge(result.frames, result.visibleAt, "painted")
      const early = result.visibleAt === null ? null : judge(result.frames, result.visibleAt, "early")
      if (index >= 0) opens.push({ index, visibleAt: result.visibleAt, painted, early, ...result })
      console.log(`${index < 0 ? "warm-up" : `#${String(index).padStart(2)}`} visible=${result.visibleAt === null ? "never" : `${Math.round(result.visibleAt)}ms`} painted: shift=${painted?.maxShift}px moved=${painted?.movedFrames} lastMove=${painted?.lastMoveAt} gap=${painted?.maxGap}px/${painted?.gapFrames} top=${painted?.maxTopJump} | before observers: shift=${early?.maxShift}px gap=${early?.maxGap}px top=${early?.maxTopJump} | ${painted?.frames} frames`)
    }

    const shown = opens.filter((open) => open.painted)
    const times = shown.map((open) => open.visibleAt)
    const summary = {
      recordedAt: new Date().toISOString(), options, opens: opens.length, neverVisible: opens.length - shown.length,
      visibleMs: { median: round(percentile(times, 0.5)), p95: round(percentile(times, 0.95)) },
      shifted: shown.filter((open) => open.painted.maxShift > 1).length,
      offEnd: shown.filter((open) => open.painted.gapFrames > 0).length,
      displacedBeforeObservers: shown.filter((open) => open.early.maxShift > 1).length,
      blindFrames: shown.reduce((sum, open) => sum + open.painted.blindFrames, 0),
      maxShift: Math.max(0, ...shown.map((open) => open.painted.maxShift)),
      minFrames: Math.min(...shown.map((open) => open.painted.frames)),
    }
    await writeFile(join(output, "open-summary.json"), JSON.stringify({ ...summary, runs: opens }))
    console.log(`\n${summary.opens} cold opens: ${summary.shifted} shifted after the reveal (max ${summary.maxShift}px), ${summary.offEnd} painted away from the end, ${summary.displacedBeforeObservers} displaced only before resize observers or painted, ${summary.neverVisible} never visible. visible median ${summary.visibleMs.median}ms, p95 ${summary.visibleMs.p95}ms, at least ${summary.minFrames} frames watched.`)
    console.log(`Artifacts written to ${output}`)
    if (summary.blindFrames > 0) { console.error(`${summary.blindFrames} painted frames had none of the first messages left to compare, so their shift is unknown`); process.exitCode = 1 }
    if (summary.neverVisible > 0) { console.error("Some opens never became visible"); process.exitCode = 1 }
    if (options.budgetShift !== null && summary.maxShift > options.budgetShift) { console.error(`Budget exceeded: ${summary.maxShift}px over ${options.budgetShift}px`); process.exitCode = 1 }
  } finally {
    if (options.attachPort && client) {
      for (const identifier of injected) await client.send("Page.removeScriptToEvaluateOnNewDocument", { identifier }).catch(() => {})
      if (options.cpuThrottle > 1) await client.send("Emulation.setCPUThrottlingRate", { rate: 1 }).catch(() => {})
    }
    client?.close()
    chrome?.kill()
    profile?.removeAfter(chrome)
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
