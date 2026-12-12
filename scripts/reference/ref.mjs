#!/usr/bin/env node
/**
 * The reference stand's commands: start and stop the machine's stand, read a
 * state of the React app (from the cache when someone read it before), crop
 * one component out of a read, and compare a tree from the NSH side with it.
 */

import { spawn } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, openSync, readFileSync } from "node:fs"
import { request } from "node:http"
import { join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import process from "node:process"

import { wait } from "../perf/cdp.mjs"
import { compareTrees, formatHints } from "./compare.mjs"
import { cropCapture } from "./crop.mjs"
import { alive, paths, runningPid } from "./home.mjs"
import { DEFAULTS, REPO_ROOT, buildKey, captureDir, reactRevision, unitRevision } from "./key.mjs"

const HELP = `Usage: node scripts/reference/ref.mjs <command> [options]

  up [--max <n>] [--idle <minutes>] [--no-wait]
      Start the machine's reference stand in the background, or report the one
      already running. Waits until it is ready unless --no-wait. --max caps the
      namespaces (default 4), --idle stops an extra one unused this long (10).
  serve [--max <n>] [--idle <minutes>] [--chrome <path>]
      The same stand in the foreground, for the heavy-run queue's claim.
  down        Stop the stand.
  status      The stand's state, namespaces and memory, as JSON.
  screens     The named screens and their states.

  unit <name> [--out <dir>]
      Write a unit's React evidence for packages/nsh: react.{light,dark}.png
      and react.{light,dark}.layout.json in packages/nsh/units/<name>/ of this
      checkout, from its fixture page (unit:<name>, below).

  get <target> [--state <name>] [--theme <dark|light|theme id>] [--lang <code>]
      [--width <px>] [--height <px>] [--steps <file.json>]
      [--crop <selector> [--index <n>]]
      Read a state and print the paths of shot.png, tree.json, owners.json and
      meta.json as JSON. <target> is screen:<name>,
      scenario:<zone.feature.scenario>[@<step>] or unit:<name> (a unit's
      fixture page of packages/nsh, light or dark, with unit-layout.json). A read someone made before
      comes from the cache without the stand. --crop cuts one component out:
      owner=<component or file>, ax=<role>[<name>], text=<text>, testid=<id>.

  compare <reference tree.json> <nsh layout.json> [--json] [--absolute]
      [--width-tolerance <px>] [--skip <test-id regex>] [--pseudo <text regex>]
      Print what the NSH tree does differently, one hint per line; exit 1
      when there is any. Takes this tool's trees and packages/nsh's unit
      dumps (react.*.layout.json, tools/layout-dump) as they are.`

const parseArgs = (argv) => {
  const [command, ...rest] = argv
  const options = { command, positional: [], max: 4, idle: 10, wait: true, json: false, absolute: false, index: 0 }
  const numeric = new Set(["max", "idle", "width", "height", "index", "width-tolerance"])
  for (let index = 0; index < rest.length; index += 1) {
    const value = rest[index]
    if (value === "--help") options.command = "help"
    else if (value === "--no-wait") options.wait = false
    else if (value === "--json") options.json = true
    else if (value === "--absolute") options.absolute = true
    else if (value.startsWith("--")) {
      const name = value.slice(2)
      if (!["max", "idle", "chrome", "state", "theme", "lang", "width", "height", "steps", "crop", "index", "out", "width-tolerance", "skip", "pseudo"].includes(name)) throw new Error(`Unknown option: ${value}`)
      const next = rest[++index]
      if (next === undefined) throw new Error(`${value} needs a value`)
      options[name] = numeric.has(name) ? Number(next) : next
    } else options.positional.push(value)
  }
  return options
}

/** A JSON request to the running stand over its control socket. */
const call = (method, path, body, timeoutMs = 0) => new Promise((resolveCall, reject) => {
  const payload = body === undefined ? null : Buffer.from(JSON.stringify(body))
  // Without an agent: the global one gives an idle socket 5 s, and a read can take a minute.
  const outgoing = request({ socketPath: paths().socket, agent: false, method, path, headers: payload ? { "content-type": "application/json", "content-length": payload.length } : {}, timeout: timeoutMs || undefined }, (answer) => {
    const chunks = []
    answer.on("data", (chunk) => chunks.push(chunk))
    answer.on("end", () => {
      const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")
      if (answer.statusCode !== 200) reject(new Error(parsed.error ?? `The stand answered ${answer.statusCode}`))
      else resolveCall(parsed)
    })
  })
  outgoing.on("timeout", () => outgoing.destroy(new Error("The stand did not answer")))
  outgoing.on("error", reject)
  outgoing.end(payload ?? undefined)
})

const status = () => call("GET", "/status", undefined, 10_000).catch(() => null)

const up = async (options) => {
  let pid = runningPid()
  if (!pid) {
    const files = paths()
    mkdirSync(files.home, { recursive: true, mode: 0o700 })
    const out = openSync(files.log, "a")
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "serve", "--max", String(options.max), "--idle", String(options.idle), ...(options.chrome ? ["--chrome", options.chrome] : [])], { detached: true, stdio: ["ignore", out, out], env: process.env })
    child.unref()
    pid = child.pid
    console.error(`[reference] started pid ${pid}; log ${files.log}`)
  }
  let last = null
  do {
    const current = await status()
    if (current?.state === "ready" || !options.wait) return current ?? { pid, state: "starting" }
    if (current && current.state !== last) console.error(`[reference] ${current.state}`)
    last = current?.state ?? last
    // The new daemon writes the pid file only once its namespace on Linux is entered.
    if (!alive(pid)) throw new Error(`The reference stand exited while starting; see ${paths().log}`)
    await wait(1000)
  } while (true)
}

const down = async () => {
  const pid = runningPid()
  if (!pid) return { stopped: false, reason: "not running" }
  await call("POST", "/shutdown", undefined, 10_000).catch(() => process.kill(pid, "SIGTERM"))
  const deadline = Date.now() + 120_000
  while (runningPid() && Date.now() < deadline) await wait(250)
  if (runningPid()) throw new Error(`The reference stand (pid ${pid}) did not stop within 120 s`)
  return { stopped: true, pid }
}

const get = async (options) => {
  const [target] = options.positional
  if (!target) throw new Error("get needs a target: screen:<name> or scenario:<zone.feature.scenario>[@<step>]")
  const params = {
    target,
    state: options.state ?? null,
    extra: options.steps ? JSON.parse(readFileSync(resolve(options.steps), "utf8")) : [],
    theme: options.theme ?? DEFAULTS.theme,
    lang: options.lang ?? DEFAULTS.lang,
    width: options.width,
    height: options.height,
  }
  const key = buildKey(params)
  const dir = captureDir((key.unit ? unitRevision(REPO_ROOT) : reactRevision()).rev, key)
  if (existsSync(join(dir, "meta.json"))) {
    const meta = JSON.parse(readFileSync(join(dir, "meta.json"), "utf8"))
    const result = { cached: true, dir, shot: join(dir, "shot.png"), tree: join(dir, "tree.json"), owners: join(dir, "owners.json"), meta: join(dir, "meta.json"), settled: meta.settled }
    if (meta.unit) result.unitLayout = join(dir, "unit-layout.json")
    return options.crop ? { ...result, crop: cropCapture(dir, options.crop, options.index) } : result
  }
  if (!runningPid()) throw new Error("Nobody has read this state yet and no reference stand runs. Start it: node scripts/reference/ref.mjs up")
  return call("POST", "/read", { ...params, checkout: REPO_ROOT, crop: options.crop ?? null, index: options.index })
}

/**
 * A unit's React evidence for packages/nsh: `react.{light,dark}.png` and
 * `react.{light,dark}.layout.json` in `units/<unit>/` of this checkout (or
 * `--out`), from reads of `unit:<unit>` in both schemes.
 */
const unit = async (options) => {
  const [name] = options.positional
  if (!name) throw new Error("unit needs a unit name, as registered in packages/nsh/reference/react/fixtures/index.ts")
  const out = resolve(options.out ?? join(REPO_ROOT, "packages/nsh/units", name))
  mkdirSync(out, { recursive: true })
  const written = {}
  for (const scheme of ["light", "dark"]) {
    const read = await get({ ...options, positional: [`unit:${name}`], theme: scheme, crop: undefined })
    copyFileSync(read.shot, join(out, `react.${scheme}.png`))
    copyFileSync(read.unitLayout, join(out, `react.${scheme}.layout.json`))
    written[scheme] = { cached: read.cached, png: join(out, `react.${scheme}.png`), layout: join(out, `react.${scheme}.layout.json`), tree: read.tree }
  }
  return { unit: name, out, ...written }
}

const compare = (options) => {
  const [referenceFile, nshFile] = options.positional
  if (!referenceFile || !nshFile) throw new Error("compare needs a reference tree.json and an NSH layout JSON")
  const read = (file) => JSON.parse(readFileSync(resolve(file), "utf8"))
  const skip = options.skip === undefined ? undefined : new RegExp(options.skip)
  const pseudo = options.pseudo === undefined ? undefined : new RegExp(options.pseudo)
  const result = compareTrees(read(referenceFile), read(nshFile), { absolute: options.absolute, widthPx: options["width-tolerance"], skip, pseudo })
  if (options.json) console.log(JSON.stringify(result, null, 1))
  else console.log(formatHints(result))
  return result.hints.length ? 1 : 0
}

const main = async () => {
  const options = parseArgs(process.argv.slice(2))
  const print = (value) => console.log(JSON.stringify({ ...value, ms: Math.round(process.uptime() * 1000) }, null, 1))
  switch (options.command) {
    case "up": print(await up(options)); return 0
    case "serve": return (await import("./daemon.mjs")).serve({ max: options.max, idleMinutes: options.idle, chrome: options.chrome })
    case "down": print(await down()); return 0
    case "status": print(await status() ?? { state: runningPid() ? "not answering" : "not running" }); return 0
    case "screens": console.log(JSON.stringify(JSON.parse(readFileSync(new URL("./screens.json", import.meta.url), "utf8")), null, 1)); return 0
    case "get": print(await get(options)); return 0
    case "unit": print(await unit(options)); return 0
    case "compare": return compare(options)
    default: console.log(HELP); return options.command === "help" || !options.command ? 0 : 2
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().then((code) => { process.exitCode = code }, (error) => {
    console.error(`[reference] ${error.message}`)
    process.exitCode = 2
  })
}
