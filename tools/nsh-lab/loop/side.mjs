// Plays scenarios in one app, on that app's own server. play.mjs starts one of these per side and tells it what to play.
//   node side.mjs FILE KIND OPTIONS
// One JSON line on stdin per play: {"name", "attempt", "done", "alone", "more"}. The answer is one line that begins with MARK.
// Whatever else comes out is the scenario's own.
import { readFileSync, writeFileSync } from "node:fs"
import { loadavg } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import process from "node:process"
import { createInterface } from "node:readline"
import { launch, MARK, oneLine, openSide, readState, wait } from "./driver.mjs"
import { summarize } from "./motion.mjs"
import { engines, meter } from "./timing.mjs"

const [file, kind, given] = process.argv.slice(2)
const { theme, touch, out, now, held, profile, timing } = JSON.parse(given)
const state = readState()
const CHAT = { react: { sel: '[data-scrollbar="chat"]' }, nsh: { sel: "#transcript, [data-testid=transcript]" } }

/** Faults on the way to the server, for one app's page: late, failed or broken answers, and streams cut off. */
const network = (port) => {
  const call = async (path, body) => {
    const response = await fetch(`http://127.0.0.1:${port}/__loop/${path}`, { method: "POST", body: JSON.stringify(body ?? {}) })
    if (!response.ok) throw new Error(`${path}: ${await response.text()}`)
    return response.json()
  }
  return {
    unanswered: async (id = state.sessions.main) => {
      const match = `/session/${id}/message`
      const answer = await fetch(`http://127.0.0.1:${state.server}/api${match}`)
      if (!answer.ok) throw Error(`History: ${answer.status}`)
      const body = await answer.json()
      const user = body.data.findIndex((m) => m.type === "user")
      if (user < 2 || body.data[0].type !== "idle" || body.data[0].outcome !== "succeeded") throw Error("Need a completed turn")
      body.data.splice(1, user - 1)
      await call("fault", { match, method: "GET", status: 200, body })
      return body.data[1].text
    },
    /** rule: { match: "part of the path", method?, status?, body?, delay?, drop?, times? } */
    fault: (rule) => call("fault", rule),
    cut: (seconds = 0) => call("cut", { seconds }),
    /** One event on the main stream: { type, data } of OpenCode, { type, properties } of OpenChamber. Returns { count } of sockets told. */
    say: (event) => call("say", event),
    clear: () => call("clear"),
    log: () => call("log"),
    reset: async () => { await call("reset"); Object.assign(state, readState()) },
  }
}

/** What is wrong with the app's own server, asked past the proxy and its faults, or undefined. OpenCode sometimes stops answering, and then a step waits
 * in vain for what the page never got: that reads like a fault of the app. */
const fault = async () => {
  for (const path of ["/health", "/api/opencode/health", "/api/session?limit=1"]) {
    const problem = await fetch(`http://127.0.0.1:${readState().server}${path}`, { signal: AbortSignal.timeout(5000) })
      .then(async (answer) => { await answer.arrayBuffer(); return answer.ok ? undefined : `answered ${answer.status}` })
      .catch((failure) => failure.name === "TimeoutError" ? "did not answer in 5 s" : `did not answer: ${failure.cause?.code ?? failure.message}`)
    if (problem) return `${path} ${problem}`
  }
}

/** Frames of one motion as Chrome painted them. */
const film = async (side, ms, action) => {
  const { client } = side.page, pictures = []
  const take = ({ data, metadata, sessionId }) => { pictures.push([metadata.timestamp * 1000, data]); void client.send("Page.screencastFrameAck", { sessionId }).catch(() => undefined) }
  client.on("Page.screencastFrame", take)
  await client.send("Page.startScreencast", { format: "jpeg", quality: 70, everyNthFrame: 1 })
  await wait(120)
  await action()
  await wait(ms + 150)
  await client.send("Page.stopScreencast")
  return pictures
}

/** The same on a held clock: a picture of every second frame, at the time the page has. */
const stills = async (side, action) => {
  const pictures = []
  let frame = 0
  side.onFrame = async (at) => {
    if (frame++ % 2) return
    const { data } = await side.page.client.send("Page.captureScreenshot", { format: "jpeg", quality: 70, captureBeyondViewport: false })
    pictures.push([at, data])
  }
  try { return [await action(), pictures] } finally { side.onFrame = undefined }
}

/** The line of the scenario, or of a file beside it, where a step failed. */
const place = (failure) => {
  const folder = `${pathToFileURL(dirname(resolve(file))).href}/`
  const line = String(failure.stack).split("\n").find((text) => text.includes(folder))
  const found = line && /([^/]+\.mjs)[^:]*:(\d+):\d+/.exec(line)
  return found ? `${found[1]}:${found[2]}` : basename(file)
}

const { scenarios } = await import(pathToFileURL(resolve(file)).href)
const chrome = await launch({ touch })
for (const name of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(name, () => { void chrome.stop().then(() => process.exit(130)) })

const play = async (scenario, { attempt, done, alone }, fresh) => {
  const notes = new Map(), motions = {}, films = {}, messages = []
  const gaps = []
  let error, stopped, server, watch, times, profiling = false
  const { side, close } = await openSide(chrome.port, kind)
  const note = (key, value) => { notes.set(key, value); return value }
  const shot = async (label) => (attempt > 1 || timing) && label !== "error" ? undefined : side.shot(join(out, `${scenario.name}.${label}.${kind}.png`))
  const net = network(state[kind])
  /** Records everything that moves under `root` (the chat unless told otherwise) while `action` plays.
   * With `contents: false` only the root's own place, size and look. */
  const motion = async (label, action, { root = CHAT[kind === "react" ? "react" : "nsh"], ms = 900, pictures = true, contents = true } = {}) => {
    if (!alone) throw new Error("This scenario records movement in a way the loop did not see, so both apps played at once. Write `motion` out in the file")
    if (done.includes(label)) { await action(); await side.pause(ms + 150); return }
    if (timing) {
      // Pictures and a look at every line in each frame would cost more than what is measured.
      const result = await side.record(root, ms, false, action)
      if (result.error) throw new Error(`${label}: ${result.error}`)
      gaps.push([label, summarize(result).gap])
      return
    }
    motions[label] ??= null // Named also when it fails, or a scenario that catches the error would pass without it.
    if (held) await side.hold()
    let point, frames, result
    const act = async () => { point = await action() }
    if (held) {
      const record = () => side.record(root, ms, contents, act)
      if (pictures) [result, frames] = await stills(side, record)
      else result = await record()
    } else result = await side.record(root, ms, contents, async () => { if (pictures) frames = await film(side, ms, act); else await act() })
    if (result.error) throw new Error(`${label}: ${result.error}`)
    if (pictures) {
      const name = join(out, `.${scenario.name}.${label}.${kind}.film`)
      writeFileSync(name, JSON.stringify(frames.map(([at, data]) => [Math.round(at - result.start), data])))
      films[label] = { name, point: point ?? null }
    }
    writeFileSync(join(out, `${scenario.name}.${label}.${kind}.json`), JSON.stringify(result.frames))
    motions[label] = { ...summarize(result), load: loadavg()[0] }
  }
  try {
    await fresh
    await net.clear()
    await scenario.setup?.({ state, sessions: state.sessions, kind, net })
    await side.prepare({ theme: scenario.theme ?? theme, viewport: { width: scenario.width ?? 1454, height: scenario.height ?? 841, deviceScaleFactor: 1 }, now, connection: state, touch: scenario.touch, locale: scenario.locale, reducedMotion: scenario.reducedMotion, held })
    const ran = timing && engines(side.page.client)
    if (timing) {
      watch = await meter(side.page.client)
      side.busy = watch.read
      side.neighbours = false // A chat read ahead hides how long opening it takes. React's page does not know the word.
    }
    const began = performance.now()
    await side.open(state, scenario.query ? scenario.query({ sessions: state.sessions, kind, state }) : `?session=${state.sessions.main}`)
    if (profile && attempt === 1) {
      await side.page.client.send("Profiler.enable")
      await side.page.client.send("Profiler.setSamplingInterval", { interval: 200 })
      await side.page.client.send("Profiler.start")
      profiling = true
    }
    await scenario.run(side, { sessions: state.sessions, state, kind, note, shot, motion, net, wait: (ms) => side.pause(ms), react: kind === "react" })
    if (timing) times = { seconds: (performance.now() - began) / 1000, busy: await watch.read(), gaps, steps: side.steps, engines: await ran() }
  } catch (failure) {
    error = String(failure.message).slice(0, 500)
    stopped = { at: place(failure), here: await side.here(failure.wanted).catch(() => undefined) }
    await shot("error").catch(() => undefined)
    server = await fault() // After the look at the screen: it can take 15 s.
    if (server) error = `THE SERVER of this app stopped answering: ${server}. The app is not the cause, unless it overloaded the server. The step: ${error}`
  } finally {
    if (profiling) {
      const taken = await side.page.client.send("Profiler.stop").catch((failure) => { console.error(`  no CPU profile of ${kind}: ${failure.message}`) })
      if (taken) writeFileSync(join(out, `${scenario.name}.${kind}.cpuprofile`), JSON.stringify(taken.profile))
    }
    await watch?.stop()
    await net.clear().catch(() => undefined)
    const unexpected = side.errors.filter((message) => !scenario.expectedConsole?.(message))
    if (unexpected.length || side.exceptions.length) messages.push(...[...new Set([...side.exceptions, ...unexpected])].slice(0, 6))
    if (side.late.length) console.error(`  held clock, ${kind}: did not wait over 3 s for ${[...new Set(side.late)].slice(0, 4).map((url) => url.replace(/^https?:\/\/[^/]+/, "").slice(0, 100)).join(", ")}`)
    await close()
  }
  return { notes: [...notes].map(([key, value]) => [key, JSON.stringify(value) ?? null]), motions, films, error, stopped, server, messages, timing: times }
}

// Each play starts from the same chats and files, so a used server is put back. That begins at once when another play
// follows, unless movement was recorded: the other app may still be moving, and a starting server would disturb it.
const reset = () => {
  const done = network(state[kind]).reset()
  done.catch(() => undefined) // The next play waits for it and shows the error.
  return done
}
let used = false, ready
for await (const line of createInterface({ input: process.stdin })) {
  const task = JSON.parse(line)
  if (used) ready ??= reset()
  used = true
  const result = await play(scenarios.find((scenario) => scenario.name === task.name), task, ready)
  process.stdout.write(`\n${MARK}${oneLine(result)}\n`)
  ready = task.more && !task.alone ? reset() : undefined
}
await chrome.stop()
process.exit(0)
