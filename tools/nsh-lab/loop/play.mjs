// Plays scenarios in both apps, each on a server of its own, and prints what each did: `same` or `DIFF` per fact.
//   node play.mjs <file>.mjs [--only a,b] [--sides react,nsh] [--theme dark] [--held] [--profile]
// Sides: react, nsh (your checkout), tip (the branch tip without your edits), before (a fixed version).
// --held: the page's time stands still from the first recorded movement on and passes a frame at a time (README, "A held clock").
// --profile: each app plays by itself and leaves a CPU profile, which profile.mjs then reads. No verdict for a receipt.
// A file exports `scenarios`: [{ name, width?, height?, touch?, reducedMotion?, query?, run(side, ctx) }].
// side.mjs plays one app. The apps play at the same time, and one after the other where movement is recorded.
import { spawn } from "node:child_process"
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { cpus, loadavg } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import process from "node:process"
import { createInterface } from "node:readline"
import { fixedNow, launch, MARK, oneLine, openSide, wait, WORK } from "./driver.mjs"
import { compareMotion, frozen } from "./motion.mjs"

const argv = process.argv.slice(2)
const option = (name, usual) => { const index = argv.indexOf(`--${name}`); return index < 0 ? usual : argv[index + 1] }
const file = argv[0], sides = option("sides", "react,nsh").split(","), theme = option("theme", "dark")
const held = argv.includes("--held"), profile = argv.includes("--profile")
const only = option("only", "").split(",").filter(Boolean)
const out = join(WORK, "out", basename(file, ".mjs"))
const { scenarios } = await import(pathToFileURL(resolve(file)).href)
const picked = scenarios.filter((scenario) => !only.length || only.includes(scenario.name))
if (new Set(sides).size !== sides.length || sides.some((kind) => !["react", "nsh", "before", "tip"].includes(kind))) throw Error("Unknown or duplicate side")
if (!picked.length || only.some((name) => !picked.some((item) => item.name === name))) { console.error(`names: ${scenarios.map((scenario) => scenario.name).join(", ")}`); process.exit(2) }
if (argv.includes("--names")) { console.log(JSON.stringify(picked.map((scenario) => [scenario.name, !!scenario.touch]))); process.exit(0) }
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

const strip = async (films, box, file) => {
  const times = [0, 40, 80, 120, 160, 220, 300, 420]
  const pick = (frames, at) => (frames.findLast(([time]) => time <= at + 8) ?? frames[0])?.[1]
  const cell = (data) => `<div style="width:${box.w}px;height:${box.h}px;background:url(data:image/jpeg;base64,${data}) -${box.x}px -${box.y}px;background-size:${box.width}px"></div>`
  const html = `<body style="margin:0;background:#888;font:12px sans-serif"><table cellspacing=4><tr><td>${times.map((time) => `<td>${time} ms`).join("")}</tr>${Object.entries(films).map(([name, frames]) => `<tr><td>${name}${times.map((time) => `<td>${cell(pick(frames, time))}`).join("")}</tr>`).join("")}</table>`
  chrome ??= await launch()
  const { side, close } = await openSide(chrome.port, "strip")
  await side.page.client.send("Emulation.setDeviceMetricsOverride", { width: 60 + times.length * (box.w + 6), height: 30 + Object.keys(films).length * (box.h + 6), deviceScaleFactor: 1, mobile: false })
  await side.page.client.send("Runtime.evaluate", { expression: `document.documentElement.innerHTML=${JSON.stringify(html)}` })
  await wait(300)
  await side.shot(file)
  await close()
}

/** What an author needs to correct a step without playing the scenario again only to look around. */
const report = (kind, { at, here }) => {
  const list = (names, most) => `${names.slice(0, most).map((name) => JSON.stringify(name)).join(" ")}${names.length > most ? ` and ${names.length - most} more` : ""}`
  console.log(`  ${kind} stopped at ${at}. On its screen then:`)
  if (!here) return console.log("        nothing to read: the app was not open yet, or its page did not answer")
  if (here.near.length) console.log(`        near what was looked for: ${here.near.join("; ")}`)
  for (const [name, part] of [["open menu or dialog", here.open], ["page", here.page]]) {
    if (part?.controls.length) console.log(`        ${name}, controls: ${list(part.controls, 60)}`)
    if (part?.texts.length) console.log(`        ${name}, other text: ${list(part.texts, 40)}`)
  }
}

let chrome
/** Whether the scenario file, or a file beside it that it imports, records movement. */
const moves = (path, seen = new Set()) => {
  if (seen.has(path)) return false
  seen.add(path)
  const text = readFileSync(path, "utf8")
  return /\bmotion\b/.test(text) || [...text.matchAll(/["'](\.\/[^"']+\.mjs)["']/g)].some(([, name]) => moves(resolve(dirname(path), name), seen))
}
const alone = profile || moves(resolve(file))

/** One app's player, inside the mount where the app's own server has its chats and project at the usual path. */
const player = (kind) => {
  const stand = join(WORK, "stands", argv.includes("--answers") ? "nsh" : kind), { pid } = JSON.parse(readFileSync(join(stand, "stand.json"), "utf8"))
  const given = JSON.stringify({ theme, touch: picked.every((scenario) => scenario.touch) && !argv.includes("--mouse"), out, now: fixedNow(), held, profile })
  const own = spawn("sudo", ["-n", "nsenter", `--mount=/proc/${pid}/ns/mnt`, "setpriv", "--reuid", String(process.getuid()), "--regid", String(process.getgid()), "--init-groups",
    "env", "-i", ...Object.entries({ ...process.env, LOOP_STAND: stand }).map(([key, value]) => `${key}=${value}`), "node", join(import.meta.dirname, "side.mjs"), resolve(file), kind, given], { stdio: ["pipe", "pipe", "inherit"] })
  let answer, said = []
  own.stdin.on("error", () => undefined) // Its end is reported below.
  createInterface({ input: own.stdout }).on("line", (line) => {
    if (line.startsWith(MARK)) answer?.({ ...JSON.parse(line.slice(MARK.length)), said: said.splice(0) })
    else if (line) said.push(line)
  })
  const gone = new Promise((done) => own.once("close", (code) => done({ notes: [], motions: {}, films: {}, messages: [], said: said.splice(0), error: `The player of ${kind} stopped with ${code}` })))
  return {
    play: (task) => Promise.race([new Promise((done) => { answer = done; own.stdin.write(`${oneLine(task)}\n`) }), gone]),
    end: () => { own.stdin.end(); return gone },
  }
}

/** `loop try` and `loop pair` keep what an app answered in this folder, as KIND.json with the app's pictures. An app that has answered does not play again.
 *  --record: one app plays, and its answer is kept with its errors too. --verdict: every app has answered, and this only compares.
 *  --mouse: this phone step belongs to a file with other steps, and those play in a Chrome with a mouse. */
const record = argv.includes("--record"), verdict = argv.indexOf("--verdict")
const answers = option("answers"), kept = (kind) => join(answers, `${kind}.json`)
const ofKind = (kind) => new RegExp(`\\.${kind}\\.(png|json|film)$`)
const recorded = (kind) => {
  const results = JSON.parse(readFileSync(kept(kind), "utf8"))
  const bring = (wanted) => { for (const name of readdirSync(join(answers, kind))) if (wanted(name)) cpSync(join(answers, kind, name), join(out, name)) }
  bring((name) => !name.endsWith(".film"))
  return {
    // The other app may move again, and `take` deletes the films each time.
    play: async ({ name, done }) => {
      const result = structuredClone(results[name])
      for (const label of done) { delete result.motions[label]; delete result.films[label] }
      const films = new Set(Object.values(result.films).map((film) => basename(film.name)))
      bring((file) => films.has(file))
      for (const film of Object.values(result.films)) film.name = join(out, basename(film.name))
      return result
    },
    end: async () => undefined,
  }
}
const heard = {}
/** Before `take`, which deletes the films. */
const keep = (kind, name, result) => {
  if (!answers || existsSync(kept(kind)) || kind !== "react" && !record) return
  const part = join(answers, `${kind}.part`)
  mkdirSync(part, { recursive: true })
  for (const file of readdirSync(out)) if (ofKind(kind).test(file)) cpSync(join(out, file), join(part, file))
  // A later try measured only the movement that the earlier one lost.
  const first = heard[name] ??= result
  for (const [label, summary] of Object.entries(result.motions)) if (summary) first.motions[label] = summary
  Object.assign(first.films, result.films)
}
const players = Object.fromEntries(sides.map((kind) => [kind, answers && existsSync(kept(kind)) ? recorded(kind) : player(kind)]))

let differs = 0, errors = 0, compared = 0
const began = Date.now(), broke = []
rmSync(join(out, "broke.json"), { force: true })
const differences = [], moved = []
const TRIES = 3
/** React starts on a new chat and deletes that chat's folder when the scenario's own chat opens. If it was still reading the
 * folder, it logs this and nothing else is wrong. A pair with a page error has no verdict, so the scenario starts over instead.
 * Not when another app failed too: starting over would hide that. What the unedited branch throws is no failure. */
const LEFT = /^\[bootstrap\] environment initialization failed for (\S+\/oc-data\/chats\/[\d-]+\/session-[\da-f-]+) OpencodeApiError: \S+ failed: Location not found: \1\s/
const lostRace = ({ react, ...others }) => react?.messages.length > 0 && react.error === undefined && react.messages.every((message) => LEFT.test(message))
  && Object.entries(others).every(([kind, { error, messages }]) => error === undefined && (kind === "tip" || !messages.length))
// `loop try` starts Chrome while the page is still being bundled, and writes this file when it is there.
if (option("wait")) {
  while (!existsSync(option("wait"))) await wait(50)
  if (readFileSync(option("wait"), "utf8") !== "go") {
    await Promise.all(Object.values(players).map(({ end }) => end()))
    process.exit(12)
  }
}
try {
  for (const [number, scenario] of picked.entries()) {
    const notes = {}, motions = {}, films = {}, stops = {}, before = errors
    // Only movement is measured again. The first try (without starts lost to React's race) alone decides everything else, or a second one could hide a difference.
    let pending = [], broken = ""
    const unmeasured = {} // What a play of its own (--record) lost in a later try.
    const again = () => {
      if (errors !== before || broken) return false
      pending = Object.keys(motions).filter((label) => frozen(motions[label]))
      return pending.length > 0
    }
    const take = (kind, attempt, result) => {
      for (const line of result.said) console.log(line)
      Object.assign(unmeasured, result.unmeasured)
      if (attempt === 1) notes[kind] = new Map(result.notes.map(([key, value]) => [key, value ?? undefined]))
      for (const [label, summary] of Object.entries(result.motions)) {
        const taken = motions[label] ??= {}
        if (!summary) continue
        // Both apps in one try, side by side in time.
        if (kind === sides[0]) for (const other of sides) delete taken[other]
        taken[kind] = summary
      }
      for (const [label, { name, point }] of Object.entries(result.films)) {
        const taken = films[label] ??= { point: null, sides: {} }
        taken.sides[kind] = JSON.parse(readFileSync(name, "utf8"))
        taken.point ??= point
        rmSync(name)
      }
      if (result.error !== undefined) {
        // The first try is complete without this one. Only what it was to measure again stays unmeasured.
        if (attempt > 1) broken ||= `try ${attempt} failed in ${kind}: ${result.error}`
        else {
          errors++
          differs = 1
          notes[kind].set("ERROR", JSON.stringify(result.error))
          broke.push({ scenario: scenario.name, side: kind, kind: "error", text: String(result.error).slice(0, 500) })
          if (result.stopped) stops[kind] = result.stopped
        }
      }
      if (result.messages.length) {
        // The unedited branch throws where the change is the cure. Its other notes and movements stand, and its row shows what it threw.
        if (kind === "tip") {
          if (attempt === 1) notes[kind].set("page errors", JSON.stringify(result.messages))
          return
        }
        if (attempt > 1) broken ||= `try ${attempt} had page errors in ${kind}: ${result.messages.join("; ").slice(0, 500)}`
        else {
          errors++
          notes[kind].set("page errors", JSON.stringify(result.messages))
          broke.push({ scenario: scenario.name, side: kind, kind: "page error", text: String(result.messages[0]).slice(0, 500) })
        }
      }
    }
    for (let attempt = 1; attempt === 1 || (attempt <= TRIES && again()); attempt++) {
      const measured = () => Object.keys(motions).filter((label) => Object.keys(motions[label]).length === sides.length && !frozen(motions[label]))
      const play = (kind) => players[kind].play({ name: scenario.name, attempt, done: attempt > 1 ? measured() : [], alone, more: number + 1 < picked.length })
      if (attempt > 1) {
        for (const kind of sides) { const result = await play(kind); keep(kind, scenario.name, result); take(kind, attempt, result) }
        continue
      }
      const earlier = new Set(readdirSync(out))
      for (let start = 1; ; start++) {
        const results = {}
        if (alone) for (const kind of sides) results[kind] = await play(kind)
        else await Promise.all(sides.map(async (kind) => { results[kind] = await play(kind) }))
        if (start < TRIES && lostRace(results)) {
          console.log(`React left a new chat's folder while it was reading it, so ${scenario.name} starts over in every app`)
          // Its pictures belong to no verdict.
          for (const name of readdirSync(out)) if (!earlier.has(name)) rmSync(join(out, name), { recursive: true })
          continue
        }
        for (const kind of sides) { keep(kind, scenario.name, results[kind]); take(kind, attempt, results[kind]) }
        break
      }
    }
    if (record && broken && heard[scenario.name]) heard[scenario.name].unmeasured = Object.fromEntries(pending.map((label) => [label, broken]))
    console.log(`\n# ${scenario.name}`)
    if (sides.every((kind) => notes[kind].size || Object.values(motions).some((motion) => motion[kind]))) compared++
    for (const key of new Set(sides.flatMap((kind) => [...notes[kind].keys()]))) {
      const shown = sides.map((kind) => notes[kind].get(key))
      if (shown.every((value) => value === shown[0])) { console.log(`  same  ${key}: ${shown[0]?.slice(0, 300)}`); continue }
      differs = 1
      differences.push([scenario.name, key, shown])
      console.log(`  DIFF  ${key}`)
      sides.forEach((kind, index) => console.log(`        ${kind.padEnd(5)} ${shown[index]?.slice(0, 600)}`))
    }
    for (const [kind, stopped] of Object.entries(stops)) report(kind, stopped)
    for (const [label, recorded] of Object.entries(motions)) {
      const lost = unmeasured[label] ?? (pending.includes(label) ? broken : "")
      if (!lost && sides.some((kind) => !recorded[kind])) {
        console.error(`Incomplete motion: ${label}`)
        broke.push({ scenario: scenario.name, side: sides.filter((kind) => !recorded[kind]).join(","), kind: "motion", text: label })
        errors++
        for (const other of sides.slice(1)) moved.push([scenario.name, label, sides[0], other, "not measured", ["incomplete"], ""])
        continue
      }
      const [first, ...others] = sides
      // Everybody would compare with this one for days.
      const poor = !others.length && answers && (lost || frozen(recorded))
      if (poor) { console.error(`React's movement was not measured: ${label}: ${poor}`); errors++ }
      for (const other of others) {
        const still = lost || frozen({ [first]: recorded[first], [other]: recorded[other] })
        const load = `${held ? "held clock, " : ""}server load ${Math.max(...sides.map((kind) => recorded[kind]?.load ?? 0), lost ? loadavg()[0] : 0).toFixed(0)} on ${cpus().length} cores`
        if (still) {
          // Not known to be the same, so the author has to say something about it before landing.
          differs = 1
          moved.push([scenario.name, label, first, other, "not measured", [still], load])
          console.log(`  not measured  motion ${label}: ${still}${lost ? "" : `, in each of ${TRIES} tries`}. That is no verdict on the movement (${load})`)
          continue
        }
        const { same, different, unsure, lines } = compareMotion(recorded[first], recorded[other], [first, other])
        if (different) differs = 1
        // Also when the two look alike: a jump and a glide do, if no frame was drawn in between.
        if (unsure) lines.push(`Unreliable: ${unsure} ${unsure === 1 ? "movement" : "movements"} fell into a gap without a frame`)
        moved.push([scenario.name, label, first, other, different ? "DIFF" : "same", lines, load])
        console.log(`  ${different ? "DIFF" : "same"}  motion ${label}: ${same} movements alike, ${different} not${unsure ? `, ${unsure} of all unreliable` : ""} (${[first, other].map((kind) => `${kind} ${recorded[kind].frames} frames, longest gap ${recorded[kind].gap} ms`).join("; ")}; ${load})`)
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
} finally {
  await Promise.all(Object.values(players).map(({ end }) => end()))
  await chrome?.stop()
}
if (sides.length === 1 && answers) {
  const whole = !errors && compared === picked.length && Object.keys(heard).length === picked.length
  const [kind] = sides
  if (whole || record && Object.keys(heard).length === picked.length) {
    rmSync(join(answers, kind), { recursive: true, force: true })
    renameSync(join(answers, `${kind}.part`), join(answers, kind))
    writeFileSync(`${kept(kind)}.part`, JSON.stringify(heard))
    renameSync(`${kept(kind)}.part`, kept(kind))
  }
  process.exit(whole ? 0 : 11)
}
if ((!answers || verdict > 0) && !profile && !errors && compared === picked.length && sides.includes("react") && sides.includes("nsh")) {
  const { tree, tip } = JSON.parse(readFileSync(join(WORK, "state.json"), "utf8"))
  writeFileSync(join(out, "pair.json"), JSON.stringify({ tree, tip, sides, scenarios: picked.map((s) => s.name), differs, differences, motion: moved, arguments: [basename(file), ...argv.slice(1, verdict > 0 ? verdict : undefined)] }))
}
if (errors || compared !== picked.length) {
  // Why a pair gave no verdict. The client keeps it in broke/, to count what stops people and which side failed (`loop pair --chance`).
  writeFileSync(join(out, "broke.json"), JSON.stringify({ sides, differences, motion: moved, causes: broke, playSeconds: Math.round((Date.now() - began) / 1000) }))
}
process.exit(errors || compared !== picked.length ? 11 : differs ? 10 : 0)
