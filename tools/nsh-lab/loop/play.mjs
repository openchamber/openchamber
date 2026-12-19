// Plays scenarios in both apps on one server and prints what each did: `same` or `DIFF` per fact.
//   node play.mjs <file>.mjs [--only a,b] [--sides react,nsh] [--theme dark]
// Sides: react, nsh (your checkout), tip (the branch tip without your edits).
// A file exports `scenarios`: [{ name, width?, height?, touch?, query?, run(side, ctx) }].
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { basename, join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import process from "node:process"
import { fixedNow, launch, openSide, readState, wait, WORK } from "./driver.mjs"
import { compareMotion, summarize } from "./motion.mjs"

const argv = process.argv.slice(2)
const option = (name, usual) => { const index = argv.indexOf(`--${name}`); return index < 0 ? usual : argv[index + 1] }
const file = argv[0], sides = option("sides", "react,nsh").split(","), theme = option("theme", "dark")
const only = option("only", "").split(",").filter(Boolean)
const out = join(WORK, "out", basename(file, ".mjs"))
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const { scenarios } = await import(pathToFileURL(resolve(file)).href)
const state = readState(), now = fixedNow()
const picked = scenarios.filter((scenario) => !only.length || only.includes(scenario.name))
if (new Set(sides).size !== sides.length || sides.some((kind) => !["react", "nsh", "before", "tip"].includes(kind))) throw Error("Unknown or duplicate side")
if (!picked.length || only.some((name) => !picked.some((item) => item.name === name))) { console.error(`names: ${scenarios.map((scenario) => scenario.name).join(", ")}`); process.exit(2) }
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
    clear: () => call("clear"),
    log: () => call("log"),
    reset: async () => { await call("reset"); Object.assign(state, readState()) },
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

const strip = async (films, box, file) => {
  const times = [0, 40, 80, 120, 160, 220, 300, 420]
  const pick = (frames, at) => (frames.findLast(([time]) => time <= at + 8) ?? frames[0])?.[1]
  const cell = (data) => `<div style="width:${box.w}px;height:${box.h}px;background:url(data:image/jpeg;base64,${data}) -${box.x}px -${box.y}px;background-size:${box.width}px"></div>`
  const html = `<body style="margin:0;background:#888;font:12px sans-serif"><table cellspacing=4><tr><td>${times.map((time) => `<td>${time} ms`).join("")}</tr>${Object.entries(films).map(([name, frames]) => `<tr><td>${name}${times.map((time) => `<td>${cell(pick(frames, time))}`).join("")}</tr>`).join("")}</table>`
  const { side, close } = await openSide(chrome.port, "strip")
  await side.page.client.send("Emulation.setDeviceMetricsOverride", { width: 60 + times.length * (box.w + 6), height: 30 + Object.keys(films).length * (box.h + 6), deviceScaleFactor: 1, mobile: false })
  await side.page.client.send("Runtime.evaluate", { expression: `document.documentElement.innerHTML=${JSON.stringify(html)}` })
  await wait(300)
  await side.shot(file)
  await close()
}

let used = existsSync(join(WORK, "used-server"))
/** Each app starts from the same chats and files: the server is put back after whoever used it before. */
const fresh = async (net) => {
  if (used) await net.reset()
  used = true
  writeFileSync(join(WORK, "used-server"), "")
}

const chrome = await launch({ touch: picked.every((scenario) => scenario.touch) })
for (const name of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(name, () => { void chrome.stop().then(() => process.exit(130)) })
let differs = 0, errors = 0, compared = 0
const differences = []
try {
  for (const scenario of picked) {
    const notes = {}, motions = {}, films = {}
    for (const kind of sides) {
      const { side, close } = await openSide(chrome.port, kind)
      const log = notes[kind] = new Map()
      const note = (key, value) => { log.set(key, value); return value }
      const shot = (label) => side.shot(join(out, `${scenario.name}.${label}.${kind}.png`))
      const net = network(state[kind])
      /** Records everything that moves under `root` (the chat unless told otherwise) while `action` plays. */
      const motion = async (label, action, { root = CHAT[kind === "react" ? "react" : "nsh"], ms = 900, pictures = true } = {}) => {
        const recorded = side.evaluate(`window.__kit.record(${JSON.stringify(root)}, ${ms})`)
        let point
        const play = async () => { point = await action() }
        if (pictures) (films[label] ??= { point: null, sides: {} }).sides[kind] = await film(side, ms, play)
        else await play()
        const result = await recorded
        if (result.error) throw new Error(`${label}: ${result.error}`)
        if (pictures) films[label].sides[kind] = films[label].sides[kind].map(([at, data]) => [Math.round(at - result.start), data])
        if (pictures && point) films[label].point ??= point
        writeFileSync(join(out, `${scenario.name}.${label}.${kind}.json`), JSON.stringify(result.frames))
        ;(motions[label] ??= {})[kind] = summarize(result)
      }
      try {
        await fresh(net)
        await net.clear()
        await scenario.setup?.({ state, sessions: state.sessions, kind, net })
        await side.prepare({ theme: scenario.theme ?? theme, viewport: { width: scenario.width ?? 1454, height: scenario.height ?? 841, deviceScaleFactor: 1 }, now, connection: state, touch: scenario.touch, locale: scenario.locale })
        await side.open(state, scenario.query ? scenario.query({ sessions: state.sessions, kind, state }) : `?session=${state.sessions.main}`)
        await scenario.run(side, { sessions: state.sessions, state, kind, note, shot, motion, net, wait, react: kind === "react" })
      } catch (error) {
        errors++
        differs = 1
        log.set("ERROR", String(error.message).slice(0, 500))
        await shot("error").catch(() => undefined)
      } finally {
        await net.clear().catch(() => undefined)
        const unexpected = side.errors.filter((message) => !scenario.expectedConsole?.(message))
        if (unexpected.length || side.exceptions.length) {
          errors++
          log.set("page errors", [...new Set([...side.exceptions, ...unexpected])].slice(0, 6))
        }
        await close()
      }
    }
    console.log(`\n# ${scenario.name}`)
    if (sides.every((kind) => notes[kind].size || Object.values(motions).some((motion) => motion[kind]))) compared++
    for (const key of new Set(sides.flatMap((kind) => [...notes[kind].keys()]))) {
      const shown = sides.map((kind) => JSON.stringify(notes[kind].get(key)))
      if (shown.every((value) => value === shown[0])) { console.log(`  same  ${key}: ${shown[0]?.slice(0, 300)}`); continue }
      differs = 1
      differences.push([scenario.name, key, shown])
      console.log(`  DIFF  ${key}`)
      sides.forEach((kind, index) => console.log(`        ${kind.padEnd(5)} ${shown[index]?.slice(0, 600)}`))
    }
    for (const [label, recorded] of Object.entries(motions)) {
      if (sides.some((kind) => !recorded[kind])) {
        console.error(`Incomplete motion: ${label}`)
        errors++
        continue
      }
      const [first, ...others] = sides.filter((kind) => recorded[kind])
      for (const other of others) {
        const { same, different, lines } = compareMotion(recorded[first], recorded[other], [first, other])
        if (different) {
          differs = 1
          differences.push([scenario.name, label, first, other, lines])
        }
        console.log(`  ${different ? "DIFF" : "same"}  motion ${label}: ${same} movements alike, ${different} not (${recorded[first].frames} and ${recorded[other].frames} frames)`)
        for (const line of lines.slice(0, 60)) console.log(`        ${line}`)
      }
      const taken = films[label]
      if (taken?.point) {
        const width = scenario.width ?? 1454, height = scenario.height ?? 841, w = 420, h = 260
        const box = { width, w, h, x: Math.round(Math.max(0, Math.min(width - w, taken.point.x - 120))), y: Math.round(Math.max(0, Math.min(height - h, taken.point.y - 60))) }
        await strip(taken.sides, box, join(out, `${scenario.name}.${label}.strip.png`))
      }
    }
  }
} finally { await chrome.stop() }
if (!errors && compared === picked.length && sides.includes("react") && sides.includes("nsh")) {
  const { tree, tip } = JSON.parse(readFileSync(join(WORK, "state.json"), "utf8"))
  writeFileSync(join(out, "pair.json"), JSON.stringify({ tree, tip, sides, scenarios: picked.map((s) => s.name), differs, differences, arguments: [basename(file), ...argv.slice(1)] }))
}
process.exit(errors || compared !== picked.length ? 11 : differs ? 10 : 0)
