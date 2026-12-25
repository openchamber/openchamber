#!/usr/bin/env node
/**
 * How smooth the chat's own animations are: a tool arriving alone or in a
 * burst, a group forming, growing, rolling and closing, a sent message, a
 * reply starting and a turn ending.
 *
 * On a stand it sends real prompts from the composer to the fixture model that
 * brings one kind of change at a time (`perf/motion-wait900ms-300cps`), and
 * places each case by the time the provider answered it. With `--attach` it
 * sends nothing: it watches the transcript a running app shows and reports the
 * animations that happen in it.
 */

import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import process from "node:process"

import { acquireMacHeavyJob } from "./lib/mac-check-coordination.mjs"
import { FORCE_ACCESSIBILITY_ARGS } from "./perf/accessibility.mjs"
import { CdpClient, createPageTarget, evaluateValue, findPageTarget, launchChrome, reservePort, resolveChrome, resolveProfileDir, wait } from "./perf/cdp.mjs"
import { caseWindows, formatCases, gapsIn, installMotionProbe, MOTION_PROBE_GLOBAL, observedWindows, placeSnaps, placeTravel, summarizeCases } from "./perf/motion-probe.mjs"
import { settlePage } from "./perf/scenario.mjs"

const HELP = `Usage: bun run profile:chat-motion -- [options]

Stand (needs profile:serve):
  --url <url>              OpenChamber URL (default: http://127.0.0.1:4799)
  --fixture-port <port>    Fixture provider port (default: 4798)
  --dir <path>             Project directory of the sessions
  --session <id>           Send into this session (default: a new one)
  --grow <turns>           First add this many agent turns with the page open
  --turns <n>              Measured turns, one repeat of every case each (default: 20)
  --step-ms <900|2500>     Pause before each step; the long one leaves a loaded
                           page time to show a step before the next (default: 900)
  --rhythm <name>          Measure a streamed reply instead: even, recorded, opening or
                           paragraphs (how its pieces arrive)
  --read-up                Scroll up during every reply; the text must hold still
  --parallel <n>           Other sessions streaming meanwhile (default: 0)
  --cpu-throttle <rate>    Slow the page's CPU (default: 1)
  --desktop                Take the desktop app's paths in the chat
  --chrome <path>          Chrome executable (default: the installed one)
  --force-accessibility    Launch Chrome with its accessibility tree on

Live app:
  --attach <port>          Watch the app on this debugging port; sends nothing
  --watch <seconds>        How long to watch (default: 120)

  --geometry               Also track the last prompt's position every frame
  --trace                  Save a timeline trace and a CPU profile (attribution only)
  --inject-script <file>   Run a script before the page loads (stand only)
  --output <directory>     Default: artifacts/chat-motion-<time>
  --help                   Show this help`

const parseArgs = (argv) => {
  const options = {
    url: "http://127.0.0.1:4799", fixturePort: 4798, dir: null, session: null, grow: 0, turns: 20, stepMs: 900, parallel: 0, cpuThrottle: 1, forceAccessibility: false,
    attach: null, watch: 120, geometry: false, trace: false, desktop: false, injectScript: null, chrome: null, rhythm: null, readUp: false, output: null,
  }
  const numbers = { "--fixture-port": "fixturePort", "--grow": "grow", "--turns": "turns", "--step-ms": "stepMs", "--parallel": "parallel", "--cpu-throttle": "cpuThrottle", "--attach": "attach", "--watch": "watch" }
  const strings = { "--url": "url", "--dir": "dir", "--session": "session", "--inject-script": "injectScript", "--chrome": "chrome", "--rhythm": "rhythm", "--output": "output" }
  const flags = { "--geometry": "geometry", "--trace": "trace", "--read-up": "readUp", "--desktop": "desktop", "--force-accessibility": "forceAccessibility" }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (value === "--help") { console.log(HELP); process.exit(0) }
    else if (numbers[value]) {
      options[numbers[value]] = Number(argv[++index])
      if (!Number.isFinite(options[numbers[value]])) throw new Error(`${value} takes a number`)
    } else if (strings[value]) options[strings[value]] = argv[++index]
    else if (flags[value]) options[flags[value]] = true
    else throw new Error(`Unknown option: ${value}`)
  }
  if (options.attach === null && !options.dir) throw new Error("--dir is required on a stand")
  if (options.rhythm) options.geometry = true
  return options
}

// What the desktop preload sets that decides the chat's own paths. Without the
// boot outcome the opaque start-up overlay never leaves and hides every paint.
const DESKTOP_SHELL = `window.__OPENCHAMBER_ELECTRON__ = { runtime: "electron" }; window.__OPENCHAMBER_PLATFORM__ = "darwin"; window.__OPENCHAMBER_DESKTOP_BOOT_OUTCOME__ = { target: "local", status: "ok" }`
const modelOf = (options) => options.rhythm ? `perf/rhythm-${options.rhythm}` : `perf/motion-wait${options.stepMs}ms-300cps`
const GROW_MODEL = "perf/agent-20reads-20000cps"
const LOAD_MODEL = "perf/agent-100tools-x5-300cps"
const EDITOR = `[...document.querySelectorAll('[data-composer-slot] [contenteditable="true"]')].find((node) => node.getClientRects().length > 0)`

const control = async (options, action, input) => {
  const response = await fetch(new URL("/api/openchamber/control", options.url), {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, input: { directory: resolve(options.dir), ...input } }),
  })
  const body = await response.json().catch(() => null)
  if (!response.ok) throw new Error(`${action} answered ${response.status}: ${JSON.stringify(body)?.slice(0, 300)}`)
  return body
}

const fixtureSteps = async (options, session) => {
  const steps = await fetch(`http://127.0.0.1:${options.fixturePort}/__perf/steps`).then((response) => response.json())
  return steps.filter((step) => step.session === session)
}

const markOf = ({ kind, phase, at }) => {
  if (phase === "end") return { kind: "turn-end", at }
  if (phase === "text") return { kind: kind === "answer" ? "text-start" : kind === "group-close" ? "group-close" : "note-start", at }
  return { kind: kind === "group-close" ? "burst" : kind, at }
}

/** Keeps `count` other sessions streaming until stopped. */
const startLoad = async (options, count) => {
  let running = true
  const sessions = await Promise.all(Array.from({ length: count }, (_, index) => control(options, "session.create", { title: `perf: load ${index + 1}` })))
  const loops = sessions.map(async ({ sessionId }) => {
    while (running) await control(options, "session.send", { sessionId, prompt: "Explain the next part.", model: LOAD_MODEL, wait: true, timeout: 300 }).catch((error) => { if (running) console.warn(`load: ${error.message}`); return wait(1000) })
  })
  return { sessions: sessions.map(({ sessionId }) => sessionId), stop: () => { running = false; return Promise.race([Promise.allSettled(loops), wait(60_000)]) } }
}

const send = async (client, text) => {
  const focused = await evaluateValue(client, `(() => { const editor = ${EDITOR}; editor?.focus(); return Boolean(editor) })()`)
  if (!focused) throw new Error("No composer on the page; nothing was sent.")
  await client.send("Input.insertText", { text })
  await wait(400)
  const at = await evaluateValue(client, `performance.timeOrigin + performance.now()`)
  await client.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 })
  await client.send("Input.dispatchKeyEvent", { type: "char", key: "Enter", code: "Enter", text: "\r", windowsVirtualKeyCode: 13 })
  await client.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 })
  return at
}

const toEnd = (client) => evaluateValue(client, `(() => { for (const node of document.querySelectorAll('[data-scrollbar="chat"]')) node.scrollTop = node.scrollHeight })()`)

/**
 * The session list pages in for about a minute on a large account, long after
 * the page looks ready, and re-renders the sidebar with every page.
 */
const waitForQuietNetwork = async (client, quietMs = 8_000, limitMs = 240_000) => {
  let lastAt = Date.now()
  const stop = client.on("Network.requestWillBeSent", () => { lastAt = Date.now() })
  const deadline = Date.now() + limitMs
  while (Date.now() - lastAt < quietMs && Date.now() < deadline) await wait(500)
  stop()
  if (Date.now() >= deadline) console.warn(`The page kept requesting for ${limitMs / 1000} s; measuring anyway.`)
}

const waitForTurn = async (options, session, endsBefore) => {
  const deadline = Date.now() + 180_000
  while (Date.now() < deadline) {
    const ends = (await fixtureSteps(options, session)).filter((step) => step.phase === "end").length
    if (ends > endsBefore) return
    await wait(300)
  }
  throw new Error("The turn did not finish within 180 s.")
}

const TRACE_CATEGORIES = "devtools.timeline,disabled-by-default-devtools.timeline,disabled-by-default-v8.cpu_profiler,blink.user_timing"

const startTrace = async (client) => {
  await client.send("Tracing.start", { transferMode: "ReturnAsStream", categories: TRACE_CATEGORIES })
  return async () => {
    const done = client.once("Tracing.tracingComplete", 400_000)
    await client.send("Tracing.end")
    const { stream } = await done
    const chunks = []
    for (let eof = false; !eof;) {
      const chunk = await client.send("IO.read", { handle: stream, size: 8 * 1024 * 1024 })
      chunks.push(chunk.base64Encoded ? Buffer.from(chunk.data, "base64").toString() : chunk.data)
      eof = chunk.eof
    }
    await client.send("IO.close", { handle: stream })
    return JSON.parse(chunks.join("")).traceEvents
  }
}

const install = (client, options) => evaluateValue(client, `(${installMotionProbe})(${JSON.stringify(MOTION_PROBE_GLOBAL)}, ${options.geometry})`)
const readProbe = (client) => evaluateValue(client, `(() => { const read = globalThis[${JSON.stringify(MOTION_PROBE_GLOBAL)}].read(); globalThis[${JSON.stringify(MOTION_PROBE_GLOBAL)}].stop(); return read })()`)

const pinProbe = (client) => evaluateValue(client, `globalThis[${JSON.stringify(MOTION_PROBE_GLOBAL)}].pin()`)

/** Scrolls up with the wheel once the reply has begun, as a reader does, and says from when the text must hold still. */
const readUp = async (client, options, session, ends) => {
  const deadline = Date.now() + 60_000
  while ((await fixtureSteps(options, session)).filter((step) => step.phase === "piece" && step.at > ends).length < 3) {
    if (Date.now() > deadline) throw new Error("The reply did not start within 60 s.")
    await wait(100)
  }
  for (let step = 0; step < 6; step += 1) {
    await client.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 900, y: 450, deltaX: 0, deltaY: -120 })
    await wait(50)
  }
  await wait(600)
  await pinProbe(client)
  return evaluateValue(client, "performance.timeOrigin + performance.now()")
}

const streamWindows = (steps, sends, stills, origin) => sends.map((sent, index) => {
  const until = sends[index + 1]?.at ?? Number.POSITIVE_INFINITY
  const own = steps.filter((step) => step.at >= sent.at && step.at < until)
  const pieces = own.filter((step) => step.phase === "piece")
  const end = own.find((step) => step.phase === "end")?.at ?? pieces.at(-1)?.at
  const from = stills[index] ?? own[0]?.at
  return { kind: stills.length > 0 ? "reading above the reply" : "reply streaming", startAt: from - origin, endAt: (stills.length > 0 ? end - 50 : pieces.at(-1).at + 100) - origin, motions: 0, pieces: pieces.filter((piece) => piece.at >= from).length }
})

const measureStand = async (options, output) => {
  using _coordination = { [Symbol.dispose]: await acquireMacHeavyJob("profile") }
  const session = options.session ?? (await control(options, "session.create", { title: "perf: chat motion" })).sessionId
  const profile = resolveProfileDir(null, "chat-motion")
  const port = await reservePort()
  const chrome = launchChrome({ chrome: resolveChrome(options.chrome), profileDir: profile.dir, port, headless: true, extraArgs: options.forceAccessibility ? FORCE_ACCESSIBILITY_ARGS : [] })
  let load = null
  try {
    const client = new CdpClient((await createPageTarget(port)).webSocketDebuggerUrl)
    await client.connect()
    await Promise.all([client.send("Page.enable"), client.send("Runtime.enable"), client.send("Performance.enable"), client.send("Network.enable", { maxTotalBufferSize: 0, maxResourceBufferSize: 0 })])
    await client.send("Network.setBypassServiceWorker", { bypass: true })
    await client.send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 1000, deviceScaleFactor: 2, mobile: false })
    if (options.desktop) await client.send("Page.addScriptToEvaluateOnNewDocument", { source: DESKTOP_SHELL })
    if (options.injectScript) await client.send("Page.addScriptToEvaluateOnNewDocument", { source: await readFile(resolve(options.injectScript), "utf8") })
    const url = new URL(options.url)
    url.searchParams.set("session", session)
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const loaded = client.once("Page.loadEventFired", 60_000)
      await client.send("Page.navigate", { url: url.toString() })
      await loaded
      await waitForQuietNetwork(client)
      await settlePage(client, 20)
      if (options.session === null || await evaluateValue(client, `Boolean(document.querySelector("[data-transcript]"))`)) break
      console.warn(`The link opened no session (attempt ${attempt}); loading the page again.`)
    }
    for (let turn = 1; turn <= options.grow; turn += 1) {
      await control(options, "session.send", { sessionId: session, prompt: `History turn ${turn}: explain the next part.`, model: GROW_MODEL, wait: true, timeout: 300 })
      await toEnd(client)
    }
    const warmEnds = (await fixtureSteps(options, session)).filter((step) => step.phase === "end").length
    await control(options, "session.send", { sessionId: session, prompt: "Look at the owner index.", model: modelOf(options), wait: true, timeout: 300 })
    await waitForTurn(options, session, warmEnds)
    if (options.parallel > 0) load = await startLoad(options, options.parallel)
    if (options.cpuThrottle > 1) await client.send("Emulation.setCPUThrottlingRate", { rate: options.cpuThrottle })
    await toEnd(client)
    await wait(3000)
    const records = await evaluateValue(client, `globalThis.__opencodeDebug?.getCachedMessageCount?.(${JSON.stringify(session)}) ?? null`)
    if (!(await install(client, options))) {
      await writeFile(join(output, "page.png"), Buffer.from((await client.send("Page.captureScreenshot", { format: "png" })).data, "base64"))
      throw new Error(`No transcript on the page; see ${join(output, "page.png")}`)
    }
    const endTrace = options.trace ? await startTrace(client) : null
    if (endTrace) await wait(3000)
    const sends = []
    const stills = []
    const from = Date.now()
    await wait(3000)
    for (let turn = 1; turn <= options.turns; turn += 1) {
      const ends = (await fixtureSteps(options, session)).filter((step) => step.phase === "end").length
      await toEnd(client)
      await wait(500)
      sends.push({ kind: "send", at: await send(client, `Turn ${turn}: check who else reads the owner index, and say whether it is safe to clear.`), immediate: true })
      if (options.readUp) stills.push(await readUp(client, options, session, sends.at(-1).at))
      await waitForTurn(options, session, ends)
      await wait(2500)
    }
    const recording = await readProbe(client)
    await writeFile(join(output, "recording.json"), JSON.stringify({ recording }))
    await writeFile(join(output, "page.png"), Buffer.from((await client.send("Page.captureScreenshot", { format: "png" })).data, "base64"))
    await load?.stop()
    if (options.cpuThrottle > 1) await client.send("Emulation.setCPUThrottlingRate", { rate: 1 })
    const events = endTrace ? await endTrace() : null
    const steps = (await fixtureSteps(options, session)).filter((step) => step.at >= from)
    const marks = [...sends, ...steps.map(markOf)].map((mark) => ({ ...mark, at: mark.at - recording.origin }))
    const windows = options.rhythm ? streamWindows(steps, sends, stills, recording.origin) : caseWindows(marks, recording)
    const quiet = [{ kind: "nothing moving", startAt: from - recording.origin + 200, endAt: sends[0].at - recording.origin - 600, motions: 0 }]
    if (events) await writeFile(join(output, "trace.json"), JSON.stringify({ traceEvents: events }))
    return { session, records, recording, windows, control: quiet, expected: options.rhythm ? sends.length : marks.length, loadSessions: load?.sessions ?? [] }
  } finally {
    await load?.stop()
    chrome.kill("SIGTERM")
    profile.removeAfter(chrome)
  }
}

const watchApp = async (options) => {
  const client = new CdpClient((await findPageTarget(options.attach)).webSocketDebuggerUrl)
  await client.connect()
  const remove = () => evaluateValue(client, `(() => { globalThis[${JSON.stringify(MOTION_PROBE_GLOBAL)}]?.stop(); return delete globalThis[${JSON.stringify(MOTION_PROBE_GLOBAL)}] })()`)
  const interrupted = () => { void remove().finally(() => process.exit(130)) }
  process.once("SIGINT", interrupted)
  process.once("SIGTERM", interrupted)
  try {
    if (!(await install(client, options))) throw new Error("The app shows no transcript.")
    await wait(options.watch * 1000)
    const recording = await readProbe(client)
    const windows = observedWindows(recording)
    const quiet = []
    let from = recording.frames[0]
    for (const window of [...windows, { startAt: recording.frames.at(-1), endAt: 0 }]) {
      if (window.startAt - from > 1000) quiet.push({ kind: "nothing moving", startAt: from + 100, endAt: window.startAt - 100, motions: 0 })
      from = window.endAt
    }
    return { recording, windows, control: quiet, expected: windows.length }
  } finally {
    await remove().catch(() => undefined)
    client.close()
  }
}

const main = async () => {
  const options = parseArgs(process.argv.slice(2))
  const output = resolve(options.output ?? join("artifacts", `chat-motion-${new Date().toISOString().replace(/[:.]/g, "-")}`))
  await mkdir(output, { recursive: true })
  const { recording, windows, control: quiet, ...run } = options.attach === null ? await measureStand(options, output) : await watchApp(options)
  const rows = summarizeCases([...quiet, ...windows], recording)
  const worst = windows.map((window) => ({ ...window, gapMs: Math.max(0, ...gapsIn(recording.frames, window)) })).sort((left, right) => right.gapMs - left.gapMs).slice(0, 12)
  const summary = { recordedAt: new Date().toISOString(), options, ...run, placed: windows.length, rows, worst }
  await writeFile(join(output, "chat-motion.json"), JSON.stringify(summary, null, 2))
  await writeFile(join(output, "recording.json"), JSON.stringify({ recording, windows }))
  console.log(formatCases(rows, options.geometry))
  if (options.rhythm) {
    const spans = windows.map((window) => ({ ...window, snaps: placeSnaps(recording.places, window), travel: placeTravel(recording.places, window) }))
    const snaps = spans.flatMap((span) => span.snaps.map((snap) => snap.px)).sort((left, right) => right - left)
    console.log(`${spans.reduce((sum, span) => sum + span.pieces, 0)} pieces, ${snaps.length} snaps (frames that moved the text over 8 px further than the frames beside them), largest ${snaps.slice(0, 8).join(", ") || 0} px`)
    if (options.readUp) console.log(`Largest move of the text being read: ${Math.max(...spans.map((span) => span.travel.largestStepPx))} px`)
  }
  if (windows.length < run.expected) console.log(`${run.expected - windows.length} of ${run.expected} cases changed nothing in the transcript and are not counted.`)
  console.log(`Records in memory: ${run.records ?? "unknown"}. Saved to ${output}`)
  if (recording.frames.length < 60) throw new Error("The page produced almost no frames; the run measured nothing.")
}

main().then(() => process.exit(process.exitCode ?? 0), (error) => {
  console.error(`profile:chat-motion failed: ${error.message}`)
  process.exit(1)
})
