#!/usr/bin/env node
/**
 * An OpenChamber server for perf captures that shares nothing with the user's
 * own app: its own HOME (OpenCode's sessions database), its own
 * OPENCHAMBER_DATA_DIR, an environment rebuilt from scratch so no
 * OPENCHAMBER_* / OPENCODE_* variable from the desktop app leaks in, no UI
 * password, and the fixture provider registered as the default model.
 *
 * As a command (`bun run profile:serve`) it starts the fixture provider and the
 * server, checks the served bundle, and runs until interrupted, then stops
 * exactly what it started. `profile:compare` uses the same functions.
 *
 * Layout under --root: `state/` (HOME and data dir; the server's whole
 * state), `project/` (the directory sessions belong to), and `seed/` (a
 * snapshot of `state/`, restored with --fresh). --fresh resets only
 * `state/home` and `state/oc-data`, and only once this tool has marked them
 * as its own; it refuses a symlinked `state/`.
 */

import { execFileSync, spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { cpSync, createWriteStream, existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { connect } from "node:net"
import { platform } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import process from "node:process"

import { wait } from "./cdp.mjs"
import { spawnProfileProcess } from "./profile-process.mjs"
import { acquireMacHeavyJob } from "../lib/mac-check-coordination.mjs"
import { AGENT_READ_FILES, agentReadFileContent, fixtureProviderConfig } from "./fixture-provider.mjs"

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..")
export const bloodRoot = process.env.OPENCHAMBER_HMR_BLOOD || process.env.OPENCHAMBER_DESKTOP_BLOOD_ROOT
export function bloodExecutable(name, root = bloodRoot) {
  if (!root) throw new Error("Set OPENCHAMBER_HMR_BLOOD to the absolute path of an unpacked Blood package")
  const file = join(root, "bin", process.platform === "win32" ? `${name}.exe` : name)
  if (resolve(file) !== file || !existsSync(file)) throw new Error(`Missing Blood executable: ${file}`)
  return file
}

// Use the UI session API. A managed server serving a UI does not grant
// the CLI's disposable session-work permissions.
export function profileSessions(port, directory) {
  if (!/^\d+$/.test(String(port)) || Number(port) < 1 || Number(port) > 65535) throw new Error("Invalid profile port")
  const origin = `http://127.0.0.1:${port}`
  const headers = { origin, "sec-fetch-site": "same-origin", "content-type": "application/json" }
  const signIn = async () => {
    const response = await fetch(`${origin}/auth/session`, { headers, redirect: "error", signal: AbortSignal.timeout(30000) })
    const cookie = response.headers.getSetCookie().find(line => line.startsWith(`oc_local_${port}=`))
    if (!response.ok || !cookie) throw new Error(`Expected a local profile server on port ${port}, got ${response.status}`)
    headers.cookie = cookie.split(";")[0]
  }
  let login
  const request = async (path, body, signal = AbortSignal.timeout(30000), retry = true) => {
    await (login ??= signIn())
    const response = await fetch(`${origin}/api/${path}`, {
      signal, redirect: "error", headers,
      method: body === undefined ? "GET" : "POST",
      body: JSON.stringify(body),
    })
    if (response.status === 401 && retry) {
      await response.body?.cancel()
      login = signIn()
      return request(path, body, signal, false)
    }
    if (!response.ok) throw Object.assign(new Error(`${path} answered ${response.status}`), { status: response.status })
    if (response.status !== 204) return response.json()
  }
  const messages = async (id, signal) => (await request(`session/${encodeURIComponent(id)}/message?limit=200`, undefined, signal)).data
  const busy = async (id, signal) => Boolean((await request("session/active", undefined, signal)).data[id])
  return {
    request, messages, busy,
    async create(title) {
      return (await request("session", { title, location: { directory } })).data.id
    },
    async send(id, text, { model, agent, waitForReply = false, timeout = 120 } = {}) {
      const signal = AbortSignal.timeout(timeout * 1000)
      const path = `session/${encodeURIComponent(id)}`
      if (model) {
        const [providerID, ...parts] = model.split("/")
        const [name, variant] = parts.join("/").split("#")
        if (!providerID || !name) throw new Error(`Invalid profile model ${model}`)
        await request(`${path}/model`, { model: { providerID, id: name, variant } }, signal)
      }
      if (agent) await request(`${path}/agent`, { agent }, signal)
      const receipt = (await request(`${path}/prompt`, { text }, signal)).data.id
      if (!receipt) throw new Error("No prompt id returned")
      if (!waitForReply) return receipt
      while (true) {
        const history = await messages(id, signal)
        const at = history.findIndex(message => message.id === receipt)
        if (at > 0 && history.slice(0, at).some(message => message.type === "assistant") && !await busy(id, signal)) return receipt
        await wait(250)
      }
    },
  }
}
const FIXTURE_SCRIPT = join(REPO_ROOT, "scripts/perf/fixture-provider.mjs")

const HELP = `Usage: bun run profile:serve -- [options]

Starts the fixture provider and an isolated OpenChamber server on a build, and
keeps them running until Ctrl-C, which stops both. Point the profile:*
commands at the printed URL with --dir <root>/project.

Options:
  --repo <checkout>        Checkout whose UI runs (default: this one)
  --dist <directory>       Built UI to serve (default: <repo>/dist;
                           the diagnostic build is <repo>/tmp/web-dist-diag)
  --root <directory>       State, project and seed directories
                           (default: .tmp/perf-serve)
  --fresh                  Restore state from <root>/seed before starting, or
                           start empty when there is no seed
  --port <port>            Server port (default: 4799)
  --fixture-port <port>    Fixture provider port (default: 4798); reused when
                           something already listens there
  --opencode-binary <path> OpenCode CLI (default: $OPENCODE_BINARY, else the
                           opencode on PATH, which the CLI's serve requires)
  --help                   Show this help`

const portInUse = (port) => new Promise((resolvePort) => {
  const socket = connect({ port, host: "127.0.0.1" })
  socket.once("connect", () => { socket.destroy(); resolvePort(true) })
  socket.once("error", () => resolvePort(false))
})

/**
 * The environment every perf child gets: the parent's, minus anything that
 * would point it at the user's app, plus the given overrides.
 */
export const isolatedEnv = (overrides = {}) => {
  const env = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (/^(OPENCHAMBER_|OPENCODE_|ELECTRON_)/.test(key)) continue
    env[key] = value
  }
  return { ...env, ...overrides }
}

const defaultOpencodeBinary = () => process.env.OPENCODE_BINARY || null

const waitForPort = async (port, timeoutMs, child) => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (child && child.exitCode !== null) return false
    if (await portInUse(port)) return true
    await wait(250)
  }
  return false
}

/** Child PIDs of a process, read before stopping it. */
const childPids = (pid) => {
  try {
    return execFileSync("pgrep", ["-P", String(pid)], { encoding: "utf8" }).split("\n").map(Number).filter(Boolean)
  } catch {
    return []
  }
}

const alive = (pid) => {
  try { process.kill(pid, 0); return true } catch { return false }
}

/** Stops a process tree this module started: the process group, then any child left. */
const stopTree = async (child) => {
  if (child.stopProfile) return child.stopProfile()
  if (!child.pid || child.exitCode !== null) return []
  if (platform() === "win32") {
    try {
      execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" })
    } catch (error) {
      if (alive(child.pid)) throw error
    }
    return []
  }
  const children = childPids(child.pid)
  try { process.kill(-child.pid, "SIGTERM") } catch { child.kill("SIGTERM") }
  for (let attempt = 0; attempt < 40 && alive(child.pid); attempt += 1) await wait(250)
  for (const pid of children) if (alive(pid)) process.kill(pid, "SIGTERM")
  return children
}

/** Starts the fixture provider unless one already listens on `port`. */
export const startFixture = async ({ port, logFile, verifyControl = false, onSpawn, launch = spawn }) => {
  if (await portInUse(port)) return { pid: null, reused: true, stop: async () => undefined }
  const child = launch(process.execPath, [FIXTURE_SCRIPT, String(port), ...(verifyControl ? ["--verify-control"] : [])], {
    detached: true,
    stdio: ["ignore", logFile ? "pipe" : "ignore", logFile ? "pipe" : "ignore"],
    env: isolatedEnv(),
  })
  onSpawn?.(child)
  if (logFile) {
    const log = createWriteStream(logFile)
    child.stdout.pipe(log)
    child.stderr.pipe(log)
  }
  if (!(await waitForPort(port, 15_000, child))) {
    await stopTree(child)
    throw new Error(`The fixture provider did not start on port ${port}${logFile ? `; see ${logFile}` : ""}.`)
  }
  return { pid: child.targetPid ?? child.pid, reused: false, stop: () => stopTree(child) }
}

/** The main chunk a build's index.html loads, or null. */
const builtMainChunk = (dist) => {
  const file = join(dist, "index.html")
  if (!existsSync(file)) return null
  return readFileSync(file, "utf8").match(/src="(\/assets\/main-[^"]+)"/)?.[1] ?? null
}

/** The main chunk the running server serves, bypassing every cache. */
const servedMainChunk = async (url) => {
  const response = await fetch(new URL("/", url), { headers: { "cache-control": "no-cache" } })
  return (await response.text()).match(/src="(\/assets\/main-[^"]+)"/)?.[1] ?? null
}

const writeSettings = (state, project) => {
  const file = join(state, "oc-data", "settings.json")
  if (existsSync(file)) return
  const id = `path_${Buffer.from(project).toString("base64url")}`
  const now = Date.now()
  writeFileSync(file, JSON.stringify({
    homeDirectory: join(state, "home"),
    projects: [{ id, path: project, label: basename(project), addedAt: now, lastOpenedAt: now, sidebarCollapsed: false }],
    activeProjectId: id,
    lastDirectory: project,
    defaultModel: "perf/stream-300cps",
  }, null, 2))
}

/**
 * Creates the project directory as its own Git repository, so OpenCode does
 * not resolve it to a repository that happens to contain it.
 */
export const ensureProject = (project) => {
  mkdirSync(project, { recursive: true })
  if (!existsSync(join(project, ".git"))) execFileSync("git", ["init", "-q"], { cwd: project })
  for (const file of AGENT_READ_FILES) {
    mkdirSync(dirname(join(project, file)), { recursive: true })
    writeFileSync(join(project, file), agentReadFileContent(file))
  }
}

const STATE_OWNED_ENTRIES = ["home", "oc-data"]
// Written into `state` when this tool created its home and data, so a reset
// can tell them apart from directories that only share their names.
const STATE_MARKER = ".openchamber-isolated-state"

/** Records that `state`'s home and data belong to this tool. */
export const markStateOwned = (state) => {
  mkdirSync(state, { recursive: true })
  // Removing first replaces a planted link instead of writing through it.
  rmSync(join(state, STATE_MARKER), { force: true })
  writeFileSync(join(state, STATE_MARKER), "Home and data created by scripts/perf/isolated-server.mjs; --fresh may reset them.\n")
}

const lstatOrNull = (path) => {
  try {
    return lstatSync(path)
  } catch (error) {
    if (error?.code === "ENOENT") return null
    throw error
  }
}

/**
 * Throws, before anything is deleted, unless resetting `state` can only touch
 * what this tool created: `state` must be a real directory, and an existing
 * home or data directory needs the ownership marker.
 */
const assertStateResettable = (state) => {
  const stats = lstatOrNull(state)
  if (!stats) return
  if (stats.isSymbolicLink()) {
    throw new Error(`Refusing to reset ${state}: it is a symbolic link, and the reset would delete inside its target. Point --root at a directory whose state/ is a real directory.`)
  }
  if (!stats.isDirectory()) throw new Error(`Refusing to reset ${state}: it is not a directory.`)
  if (lstatOrNull(join(state, STATE_MARKER))?.isFile()) return
  const foreign = STATE_OWNED_ENTRIES.map((entry) => join(state, entry)).filter((path) => lstatOrNull(path))
  if (foreign.length > 0) {
    throw new Error(`Refusing to reset ${foreign.join(" and ")}: nothing shows this tool created ${foreign.length > 1 ? "them" : "it"}. Remove ${foreign.length > 1 ? "them" : "it"} yourself if the contents can go, or pass another --root.`)
  }
}

/**
 * Empties the isolated home and data, then copies `seed`'s home and data back
 * over them when there is a seed. Nothing else under `state` or `seed` is
 * touched. The marker goes with the directories it vouched for and returns
 * only with ones this tool puts back, so a directory that appears at the same
 * path later is not taken for the tool's.
 */
export const restoreState = (state, seed) => {
  assertStateResettable(state)
  for (const entry of STATE_OWNED_ENTRIES) rmSync(join(state, entry), { recursive: true, force: true })
  rmSync(join(state, STATE_MARKER), { force: true })
  if (!seed) return
  const restored = STATE_OWNED_ENTRIES.filter((entry) => existsSync(join(seed, entry)))
  if (restored.length === 0) return
  markStateOwned(state)
  for (const entry of restored) cpSync(join(seed, entry), join(state, entry), { recursive: true })
}

/** Replaces `seed` with a copy of `state`'s home and data, and nothing else from `state`. */
export const snapshotState = (state, seed) => {
  rmSync(seed, { recursive: true, force: true })
  mkdirSync(seed, { recursive: true })
  for (const entry of STATE_OWNED_ENTRIES) {
    if (existsSync(join(state, entry))) cpSync(join(state, entry), join(seed, entry), { recursive: true })
  }
}

/**
 * Starts the packaged server on `dist` with an
 * isolated home under `state`. With `project` null it is a first run: no
 * project directory, no settings written, the server started from the empty
 * home, so it starts as a brand-new install does. Resolves once it answers HTTP, with the served
 * main chunk checked against the build's index.html. `env` adds variables to
 * the server's (and so OpenCode's) environment.
 */
export const startIsolatedServer = async ({ dist, state, project, port, fixturePort, opencodeBinary = defaultOpencodeBinary(), logFile, env: extraEnv = {}, launch = spawn }) => {
  const executable = bloodExecutable("openchamber-server")
  if (await portInUse(port)) throw new Error(`Port ${port} is already in use; stop that server or pass another port.`)
  const built = builtMainChunk(dist)
  if (!built) throw new Error(`${dist}/index.html has no main chunk; build it first.`)
  assertStateResettable(state)
  for (const entry of [...STATE_OWNED_ENTRIES, "home/.config", "home/.config/opencode", "home/.config/opencode/opencode.json"]) {
    if (lstatOrNull(join(state, entry))?.isSymbolicLink()) throw new Error(`Refusing linked profile path: ${entry}`)
  }
  const createsState = STATE_OWNED_ENTRIES.every((entry) => !existsSync(join(state, entry)))
  mkdirSync(join(state, "home"), { recursive: true, mode: 0o700 })
  mkdirSync(join(state, "oc-data"), { recursive: true, mode: 0o700 })
  if (createsState) markStateOwned(state)
  if (project) {
    ensureProject(project)
    writeSettings(state, project)
  }
  const config = { ...fixtureProviderConfig(fixturePort), model: "perf/stream-300cps", small_model: "perf/stream-1200cps", autoupdate: false, share: "disabled" }
  const configRoot = join(state, "home/.config/opencode")
  mkdirSync(configRoot, { recursive: true, mode: 0o700 })
  writeFileSync(join(configRoot, "opencode.json"), JSON.stringify(config), { mode: 0o600 })
  const env = {
    HOME: join(state, "home"),
    USER: process.env.USER ?? "",
    PATH: process.env.PATH ?? "",
    SHELL: process.env.SHELL ?? "/bin/sh",
    TMPDIR: process.env.TMPDIR ?? "/tmp",
    LANG: process.env.LANG ?? "en_US.UTF-8",
    OPENCHAMBER_DATA_DIR: join(state, "oc-data"),
    OPENCHAMBER_SKIP_ONBOARDING: "1",
    OPENCHAMBER_LOCAL_PERSISTENT: "1",
    OPENCHAMBER_LOCAL_DIRECTORY: project ?? join(state, "home"),
    OPENCHAMBER_LOCAL_CLI_UI: "1",
    OPENCHAMBER_LOCAL_TOKEN: randomBytes(32).toString("hex"),
    OPENCHAMBER_LOCAL_DIST: dist,
    OPENCODE_DISABLE_MODELS_FETCH: "1",
    ...extraEnv,
  }
  if (opencodeBinary) env.OPENCODE_BINARY = opencodeBinary
  const child = launch(executable, ["--port", String(port)], {
    cwd: project ?? join(state, "home"),
    env,
    // Its own process group, so stopping it stops the OpenCode it manages.
    detached: true,
    stdio: ["ignore", logFile ? "pipe" : "ignore", logFile ? "pipe" : "ignore"],
  })
  if (logFile) {
    const log = createWriteStream(logFile)
    child.stdout.pipe(log)
    child.stderr.pipe(log)
  }
  const url = `http://127.0.0.1:${port}`
  const stop = () => stopTree(child)
  const deadline = Date.now() + 120_000
  let ready = false
  while (Date.now() < deadline && child.exitCode === null) {
    ready = await fetch(`${url}/`).then((response) => response.ok, () => false)
    if (ready) break
    await wait(1000)
  }
  if (!ready) {
    await stop()
    throw new Error(`The server did not answer on ${url}${logFile ? `; see ${logFile}` : ""}.`)
  }
  const served = await servedMainChunk(url)
  const bundle = { dist, built, served, matches: built === served }
  if (!bundle.matches) {
    await stop()
    throw new Error(`The server serves ${served} but ${dist} built ${built}; the page would not run this build.`)
  }
  return { url, pid: child.targetPid ?? child.pid, bundle, stop }
}

const parseArgs = (argv) => {
  const options = { repo: REPO_ROOT, dist: null, root: join(REPO_ROOT, ".tmp/perf-serve"), fresh: false, port: 4799, fixturePort: 4798, opencodeBinary: defaultOpencodeBinary() }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (value === "--help") { console.log(HELP); process.exit(0) }
    else if (value === "--repo") options.repo = resolve(argv[++index])
    else if (value === "--dist") options.dist = resolve(argv[++index])
    else if (value === "--root") options.root = resolve(argv[++index])
    else if (value === "--fresh") options.fresh = true
    else if (value === "--port") options.port = Number(argv[++index])
    else if (value === "--fixture-port") options.fixturePort = Number(argv[++index])
    else if (value === "--opencode-binary") options.opencodeBinary = resolve(argv[++index])
    else throw new Error(`Unknown option: ${value}`)
  }
  options.dist = options.dist ?? join(options.repo, "dist")
  return options
}

const main = async () => {
  const options = parseArgs(process.argv.slice(2))
  // main returns while the server is still listening. Shutdown exits after both children stop.
  process.once("exit", await acquireMacHeavyJob("profile"))
  const state = join(options.root, "state")
  // The fixture log is opened before startServer creates anything under the
  // root, so a first run on a new --root needs the directory made here.
  mkdirSync(options.root, { recursive: true, mode: 0o700 })
  if (options.fresh) restoreState(state, join(options.root, "seed"))
  const fixture = await startFixture({ port: options.fixturePort, logFile: join(options.root, "fixture.log"), launch: spawnProfileProcess })
  let server
  try {
    server = await startIsolatedServer({
      launch: spawnProfileProcess,
      repo: options.repo, dist: options.dist, state, project: join(options.root, "project"),
      port: options.port, fixturePort: options.fixturePort, opencodeBinary: options.opencodeBinary,
      logFile: join(options.root, "server.log"),
    })
  } catch (error) {
    await fixture.stop()
    throw error
  }
  console.log(`Server ${server.url} (pid ${server.pid}) serving ${server.bundle.served} from ${options.dist}`)
  console.log(`Fixture provider on ${options.fixturePort}${fixture.reused ? " (already running, not started here)" : ` (pid ${fixture.pid})`}`)
  console.log(`Project: ${join(options.root, "project")}  State: ${state}  Log: ${join(options.root, "server.log")}`)
  console.log("Ctrl-C stops both.")
  const shutdown = async () => {
    const children = await server.stop()
    await fixture.stop()
    console.log(`Stopped server ${server.pid}${children.length ? ` and its children ${children.join(", ")}` : ""}${fixture.reused ? "" : `, fixture ${fixture.pid}`}.`)
    process.exit(0)
  }
  process.once("SIGINT", shutdown)
  process.once("SIGTERM", shutdown)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`profile:serve failed: ${error.message}`)
    process.exitCode = 1
  })
}
