#!/usr/bin/env node
/**
 * Records a window while many agents work and says what broke the frames.
 *
 * On a stand, start the agents with `scripts/perf/load-agents.mjs` first.
 * `--attach <port>` records a window that is already open, such as the
 * installed app started with `--remote-debugging-port`: nothing is clicked,
 * sent, reloaded or left behind there.
 */

import { createWriteStream } from "node:fs"
import { mkdir, writeFile } from "node:fs/promises"
import { finished } from "node:stream/promises"
import { join, resolve } from "node:path"
import process from "node:process"

import { CdpClient, createPageTarget, evaluateValue, findPageTarget, launchChrome, reservePort, resolveChrome, resolveProfileDir, wait } from "./perf/cdp.mjs"
import { attributeTasks, longTasks, summarizeLoad } from "./perf/load-analysis.mjs"
import { round } from "./perf/metrics.mjs"
import { createProcessCpuSampler, openBrowserClient } from "./perf/process-cpu.mjs"
import { buildRenderProbeSource, printRenderProbe, readRenderProbe, RENDER_PROBE_GLOBAL, summarizeRenderProbe } from "./perf/render-probe.mjs"
import { expandProjects } from "./perf/scenario.mjs"
import { createSourceMapper } from "./perf/source-map.mjs"

const HELP = `Usage: bun run profile:load -- [options]

Options:
  --url <url>             Page to open (default: http://127.0.0.1:4799)
  --session <id>          Session to show, usually a working lead
  --attach <port>         Record the window open in this browser instead
  --seconds <n>           Recorded window (default: 60)
  --settle <seconds>      Wait after the app is up before recording (default: 25)
  --cpu-throttle <rate>   Slow the page's CPU this many times (default: 1)
  --sampler               Also sample the CPU, which names the code in each task
  --desktop               Give the page the desktop shell's globals, so it takes
                          the desktop paths (transcript retention in the chat)
  --replay                Start the recorded event stream over at the window's
                          start (--url is a dist-proxy.mjs with --replay)
  --turns <seconds>       With --replay, also start and end a turn this often in the
                          idle sessions on screen, to time how fast a status shows
  --by-time               Group the sidebar by time instead of by project
  --render-probe          Count renders per component; attribution only
  --dist <directory>      Build the page runs, to map positions to source files
  --save-trace            Keep trace.json and the CPU profile
  --output <directory>    Artifact directory
  --label <text>          Label stored in the summary
  --help                  Show this help`

const parseArgs = (argv) => {
  const options = { url: "http://127.0.0.1:4799", session: null, attach: null, seconds: 60, settle: 25, cpuThrottle: 1, sampler: false, desktop: false, replay: false, turns: 0, byTime: false, renderProbe: false, dist: null, saveTrace: false, output: null, label: null }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (value === "--help") { console.log(HELP); process.exit(0) }
    else if (value === "--url") options.url = argv[++index]
    else if (value === "--session") options.session = argv[++index]
    else if (value === "--attach") options.attach = Number(argv[++index])
    else if (value === "--seconds") options.seconds = Number(argv[++index])
    else if (value === "--turns") options.turns = Number(argv[++index])
    else if (value === "--settle") options.settle = Number(argv[++index])
    else if (value === "--cpu-throttle") options.cpuThrottle = Number(argv[++index])
    else if (value === "--sampler") options.sampler = true
    else if (value === "--replay") options.replay = true
    else if (value === "--desktop") options.desktop = true
    else if (value === "--by-time") options.byTime = true
    else if (value === "--render-probe") options.renderProbe = true
    else if (value === "--dist") options.dist = resolve(argv[++index])
    else if (value === "--save-trace") options.saveTrace = true
    else if (value === "--output") options.output = argv[++index]
    else if (value === "--label") options.label = argv[++index]
    else throw new Error(`Unknown option: ${value}`)
  }
  if (options.attach !== null && options.renderProbe) throw new Error("--render-probe needs a page load, which --attach never causes")
  return options
}

const DESKTOP_GLOBALS = `globalThis.__OPENCHAMBER_ELECTRON__ = { runtime: "electron" }; globalThis.__OPENCHAMBER_PLATFORM__ = "darwin"; globalThis.__OPENCHAMBER_DESKTOP_BOOT_OUTCOME__ = { target: "local", status: "ok" }`

const GROUP_BY_TIME = `{
  const stored = JSON.parse(localStorage.getItem("session-display-mode") ?? "null") ?? { state: {}, version: 12 }
  localStorage.setItem("session-display-mode", JSON.stringify({ ...stored, state: { ...stored.state, sidebarGrouping: "time" } }))
}`

const PROBE = "__openchamberLoadProbe"

/**
 * Times what the user waits for: from the moment a frame with new text of the
 * shown session, or a session's new status, reaches the page to the DOM change
 * that shows it. Installed before application code so its socket listener runs
 * ahead of the app's.
 */
const latencyProbe = (sessionId) => `(() => {
  const shown = ${JSON.stringify(sessionId)}
  const state = globalThis.${PROBE} = { recording: false, frames: 0, bytes: 0, text: [], status: [] }
  let textSince = null
  const statusSince = new Map()
  const Native = globalThis.WebSocket
  globalThis.WebSocket = class extends Native {
    constructor(...args) {
      super(...args)
      this.addEventListener("message", ({ data }) => {
        if (!state.recording || typeof data !== "string") return
        state.frames += 1
        state.bytes += data.length
        if (textSince === null && shown && data.includes('"session.text.delta"') && data.includes(shown)) textSince = performance.now()
        if (!data.includes('"openchamber:session-status"')) return
        const { sessionID, sessionId, status } = JSON.parse(data).payload.properties
        const id = sessionID ?? sessionId
        const row = document.querySelector('[data-session-row="' + id + '"]')
        if (row && row.dataset.sessionActivity !== status && (status === "busy" || status === "idle")) statusSince.set(id, performance.now())
      })
    }
  }
  const start = () => {
    new MutationObserver((records) => {
      if (textSince === null || !records.some(({ target }) => (target.nodeType === 1 ? target : target.parentElement)?.closest("[data-message-id]"))) return
      state.text.push(performance.now() - textSince)
      textSince = null
    }).observe(document.body, { subtree: true, childList: true, characterData: true })
    new MutationObserver((records) => {
      for (const { target } of records) {
        const since = statusSince.get(target.dataset.sessionRow)
        if (since === undefined) continue
        state.status.push(performance.now() - since)
        statusSince.delete(target.dataset.sessionRow)
      }
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["data-session-activity"] })
  }
  if (document.body) start()
  else document.addEventListener("DOMContentLoaded", start)
})()`

/** Counts the gaps between animation frames, which is what an animation on screen would show. */
const recordFrames = (seconds) => `new Promise((resolveFrames) => {
  const gaps = []
  let startedAt = null
  let last = null
  const tick = (now) => {
    startedAt ??= now
    if (last !== null) gaps.push(now - last)
    last = now
    if (now - startedAt < ${seconds * 1000}) requestAnimationFrame(tick)
    else resolveFrames(JSON.stringify(gaps))
  }
  requestAnimationFrame(tick)
})`

const spread = (values) => {
  if (!values?.length) return null
  const sorted = [...values].sort((left, right) => left - right)
  const at = (share) => round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))])
  return { count: sorted.length, medianMs: at(0.5), p95Ms: at(0.95), maxMs: at(1) }
}

const print = (summary) => {
  const { load, frames, attribution, tasks } = summary
  console.log(`\n${summary.label ?? "load"}: ${load.seconds} s at ${summary.url}${summary.cpuThrottle > 1 ? `, CPU slowed ${summary.cpuThrottle}x` : ""}`)
  console.log(`  tasks >16.7 ms per minute   ${load.over16PerMinute} (${load.over16CpuPerMinute} by CPU time)`)
  console.log(`  tasks >50 ms per minute     ${load.over50PerMinute} (${load.over50Cpu} in the window by CPU time)`)
  console.log(`  longest task                ${load.longestMs} ms (${load.longestCpuMs} CPU), p95 of the long ones ${load.p95Ms} ms`)
  console.log(`  main thread busy            ${load.mainBusyPercent}%, ${load.longTaskMsPerMinute} ms per minute in long tasks`)
  console.log(`  renderer CPU                ${summary.rendererCpuPercent}% of a core`)
  console.log(`  frame gaps                  ${frames.perSecond}/s, over 25 ms ${frames.over25PerMinute}/min, over 50 ms ${frames.over50PerMinute}/min, longest ${frames.longestMs} ms`)
  console.log(`  native ms per minute in long tasks  ${JSON.stringify(load.nativeMsPerMinute)}`)
  if (summary.stream) console.log(`  stream                      ${summary.stream.framesPerSecond} frames/s; text shown after ${JSON.stringify(summary.stream.text)}, status after ${JSON.stringify(summary.stream.status)}`)
  const sent = Object.entries(summary.requests)
  if (sent.length) console.log(`  requests                    ${sent.slice(0, 8).map(([key, count]) => `${count} ${key}`).join(", ")}`)
  if (attribution) {
    console.log("\n  Time in long tasks by area (ms):")
    for (const { key, ms } of attribution.areas.slice(0, 16)) console.log(`  ${String(ms).padStart(9)}  ${key}`)
    console.log("\n  Inclusive by function:")
    for (const { key, ms } of attribution.functions.slice(0, 70)) console.log(`  ${String(ms).padStart(9)}  ${key}`)
    console.log("\n  Self:")
    for (const { key, ms } of attribution.self.slice(0, 30)) console.log(`  ${String(ms).padStart(9)}  ${key}`)
  }
  console.log("\n  Longest tasks:")
  for (const task of [...tasks].sort((left, right) => right.ms - left.ms).slice(0, 12)) {
    const parts = Object.entries({ ...task.native, ...task.areas }).filter(([, ms]) => ms >= 1).sort((left, right) => right[1] - left[1]).slice(0, 7)
    console.log(`  ${String(round(task.ms)).padStart(8)} ms at ${String(task.atSeconds).padStart(6)} s  ${task.trigger}, ${task.elements} elements  ${parts.map(([name, ms]) => `${name} ${round(ms)}`).join(", ")}`)
  }
}

const main = async () => {
  const options = parseArgs(process.argv.slice(2))
  const attached = options.attach !== null
  const output = resolve(options.output ?? join("artifacts", `load-profile-${Date.now()}`))
  await mkdir(output, { recursive: true })
  const profileDir = attached ? null : resolveProfileDir(null, "load")
  const port = attached ? options.attach : await reservePort()
  const chrome = attached ? null : launchChrome({ chrome: resolveChrome(null), profileDir: profileDir.dir, port, headless: true })
  let client
  let browserClient
  try {
    const target = attached ? await findPageTarget(port) : await createPageTarget(port)
    client = new CdpClient(target.webSocketDebuggerUrl)
    await client.connect()
    browserClient = await openBrowserClient(port)
    await client.send("Performance.enable")
    if (!attached) {
      await client.send("Page.enable")
      await client.send("Network.enable", { maxTotalBufferSize: 0, maxResourceBufferSize: 0 })
      await client.send("Network.setBypassServiceWorker", { bypass: true })
      await client.send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
      const url = new URL(options.url)
      if (options.session) url.searchParams.set("session", options.session)
      if (options.desktop) await client.send("Page.addScriptToEvaluateOnNewDocument", { source: DESKTOP_GLOBALS })
      if (options.byTime) await client.send("Page.addScriptToEvaluateOnNewDocument", { source: GROUP_BY_TIME })
      let listedAt = 0
      client.on("Network.requestWillBeSent", ({ request }) => { if (/\/api\/(session|source-control\/binding)$/.test(request.url.split("?")[0])) listedAt = Date.now() })
      let loaded = client.once("Page.loadEventFired", 90_000)
      await client.send("Page.navigate", { url: url.toString() })
      await loaded
      await expandProjects(client)
      await client.send("Page.addScriptToEvaluateOnNewDocument", { source: latencyProbe(options.session) })
      if (options.renderProbe) await client.send("Page.addScriptToEvaluateOnNewDocument", { source: buildRenderProbeSource({}) })
      loaded = client.once("Page.loadEventFired", 90_000)
      await client.send("Page.reload", {})
      await loaded
      // A start-up cover that never leaves hides the page from the painter, so the row has to be on top.
      const ready = `(() => { const row = document.querySelector("[data-session-row]"); if (!row) return false; const box = row.getBoundingClientRect(); return row.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)) })() && ${options.session ? `!!document.querySelector("[data-message-id]")` : "true"}`
      const openedAt = Date.now()
      while (!(await evaluateValue(client, ready))) {
        if (Date.now() - openedAt > 240_000) throw new Error("The app did not finish starting within 240 s, so there is no steady state to measure.")
        await wait(1000)
      }
      console.log(`The app was up ${round((Date.now() - openedAt) / 1000)} s after the load event.`)
      await wait(options.settle * 1000)
      // Thousands of sessions keep paging in long after the app is up, and every
      // page of the list renders the sidebar. The agents' own reads never stop.
      while (Date.now() - listedAt < 10_000) {
        if (Date.now() - openedAt > 400_000) throw new Error("The session list never finished loading, so there is no steady state to measure.")
        await wait(1000)
      }
      if (options.cpuThrottle > 1) {
        await client.send("Emulation.setCPUThrottlingRate", { rate: options.cpuThrottle })
        await wait(3000)
      }
      const rows = await evaluateValue(client, `document.querySelectorAll('[data-session-activity="busy"]').length`)
      const messages = await evaluateValue(client, `document.querySelectorAll("[data-message-id]").length`)
      console.log(`Page ready: ${rows} working rows in the sidebar, ${messages} messages of the shown session.`)
      if (!rows) console.warn("WARNING: no working session is on screen; this window would measure an idle app.")
    }

    const requests = new Map()
    let recording = false
    if (!attached) {
      client.on("Network.requestWillBeSent", ({ request }) => {
        if (!recording || !request.url.startsWith("http")) return
        const key = `${request.method} ${new URL(request.url).pathname.replace(/ses_\w+/g, ":session")}`
        requests.set(key, (requests.get(key) ?? 0) + 1)
      })
    }
    const events = []
    client.on("Tracing.dataCollected", ({ value }) => { for (const event of value ?? []) events.push(event) })
    const cpu = createProcessCpuSampler({ browserClient, serverProcesses: [] })
    if (options.sampler) {
      await client.send("Profiler.enable")
      await client.send("Profiler.setSamplingInterval", { interval: 500 })
    }
    // Starting the sampler compiles its tables on the main thread, seconds on a
    // slowed page, so it starts well before the window.
    if (options.sampler) {
      await client.send("Profiler.start")
      await wait(3000)
    }
    if (options.replay) {
      const restart = new URL("/__load/restart", options.url)
      if (options.turns > 0) {
        const idle = JSON.parse(await evaluateValue(client, `JSON.stringify([...document.querySelectorAll('[data-session-activity="idle"]')].filter((row) => row.getBoundingClientRect().height > 0).map((row) => row.dataset.sessionRow))`))
        restart.searchParams.set("turns", String(options.turns))
        for (const id of new Set(idle)) restart.searchParams.append("session", id)
      }
      const answer = await fetch(restart)
      if (answer.status !== 204) throw new Error(`${options.url} replays nothing; start dist-proxy.mjs with --replay`)
    }
    await client.send("Tracing.start", { transferMode: "ReportEvents", categories: "devtools.timeline,disabled-by-default-devtools.timeline" })
    if (options.renderProbe) await evaluateValue(client, `globalThis[${JSON.stringify(RENDER_PROBE_GLOBAL)}]?.start()`)
    await evaluateValue(client, `if (globalThis.${PROBE}) globalThis.${PROBE}.recording = true`)
    await cpu.sample()
    recording = true
    const gaps = JSON.parse(await client.send("Runtime.evaluate", { expression: recordFrames(options.seconds), returnByValue: true, awaitPromise: true }, { timeoutMs: (options.seconds + 60) * 1000 }).then((answer) => answer.result.value))
    recording = false
    await cpu.sample()
    if (options.renderProbe) await evaluateValue(client, `globalThis[${JSON.stringify(RENDER_PROBE_GLOBAL)}]?.stop()`)
    const profile = options.sampler ? (await client.send("Profiler.stop")).profile : null
    if (options.sampler) await client.send("Profiler.disable")
    const complete = client.once("Tracing.tracingComplete", 180_000)
    await client.send("Tracing.end")
    await complete
    const stream = JSON.parse(await evaluateValue(client, `JSON.stringify(globalThis.${PROBE} ?? null)`))
    const renders = options.renderProbe ? JSON.parse(await readRenderProbe((expression) => evaluateValue(client, expression))) : null

    // A dropped stream makes the app read every list again, which no steady state does.
    const listReads = requests.get("GET /api/session") ?? 0
    if (listReads > 5) console.warn(`WARNING: the session list was read again during the window (${listReads} reads); discard this run.`)
    const sessionReads = requests.get("GET /api/session/:session") ?? 0
    if (sessionReads > 3) console.warn(`WARNING: ${sessionReads} sessions were read again during the window. The app was still replacing cached records; settle longer.`)
    const found = longTasks(events)
    if (!found.found) throw new Error("The trace holds no main-thread tasks, so nothing was measured.")
    const mapper = createSourceMapper(options.dist)
    const attribution = profile ? attributeTasks(profile, found.tasks, mapper.mapPosition) : null
    const minutes = options.seconds / 60
    const processCpu = cpu.summarize()
    const summary = {
      recordedAt: new Date().toISOString(),
      label: options.label,
      url: attached ? target.url : options.url,
      session: options.session,
      cpuThrottle: options.cpuThrottle,
      sampler: options.sampler,
      desktop: options.desktop,
      load: summarizeLoad(found),
      rendererCpuPercent: processCpu.processes.filter((entry) => /renderer/.test(entry.label)).reduce((highest, entry) => Math.max(highest, entry.averagePercent), 0),
      frames: {
        perSecond: round(gaps.length / options.seconds),
        over25PerMinute: round(gaps.filter((gap) => gap > 25).length / minutes),
        over50PerMinute: round(gaps.filter((gap) => gap > 50).length / minutes),
        longestMs: round(gaps.reduce((longest, gap) => Math.max(longest, gap), 0)),
      },
      stream: stream ? { framesPerSecond: round(stream.frames / options.seconds), kilobytesPerSecond: round(stream.bytes / options.seconds / 1024), text: spread(stream.text), status: spread(stream.status) } : null,
      requests: Object.fromEntries([...requests].sort((left, right) => right[1] - left[1])),
      processCpu,
      attribution: attribution ? { areas: attribution.areas, functions: attribution.functions.slice(0, 400), self: attribution.self.slice(0, 200) } : null,
      tasks: found.tasks,
    }
    await writeFile(join(output, "load-summary.json"), JSON.stringify(summary, null, 2))
    if (profile) await writeFile(join(output, "cpu-profile.cpuprofile"), JSON.stringify(profile))
    await writeFile(join(output, "screen.png"), Buffer.from((await client.send("Page.captureScreenshot", { format: "png" })).data, "base64"))
    if (renders) await writeFile(join(output, "render-probe.json"), JSON.stringify(renders))
    if (options.saveTrace) {
      const file = createWriteStream(join(output, "trace.json"))
      file.write('{"traceEvents":[\n')
      events.forEach((event, index) => file.write(`${index === 0 ? "" : ",\n"}${JSON.stringify(event)}`))
      file.end("\n]}")
      await finished(file)
    }
    print(summary)
    if (renders) printRenderProbe(summarizeRenderProbe(renders), { mapFrame: mapper.mapFrame })
    console.log(`\nSaved to ${output}`)
  } finally {
    client?.close()
    browserClient?.close()
    chrome?.kill("SIGTERM")
    profileDir?.removeAfter(chrome)
  }
}

main().catch((error) => {
  console.error(`Load profiling failed: ${error.message}`)
  process.exitCode = 1
})
