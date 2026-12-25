import { execFileSync, spawn } from "node:child_process"
import { copyFileSync, createWriteStream, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { availableParallelism, tmpdir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import process from "node:process"
import { isDeepStrictEqual } from "node:util"
import { finished } from "node:stream/promises"

import { reservePort, wait } from "../perf/cdp.mjs"
import { DESIGN_PROJECT_FILES } from "../perf/fixture-conversations.mjs"
import { writeFixtureCommands } from "../perf/shell-command.mjs"
import { fixtureProviderConfig } from "../perf/fixture-provider.mjs"
import { REPO_ROOT, startFixture } from "../perf/isolated-server.mjs"
import { resolveBunExecutable } from "../lib/bun-executable.mjs"
import { bundledOpenCodeServerEnv, devOpenCodeEnv } from "../lib/bundled-opencode-server.mjs"
import { prioritizeWindowsProcess } from "./windows-priority.mjs"
import { guardEnv, guardedCommand, openCodeArmed } from "./guard.mjs"
import { fetchRipgrep, installRipgrep } from "./ripgrep.mjs"
import { createStandProcesses, reapStaleStands, settledWithin } from "./processes.mjs"
import { serviceLaunch, usesServerService } from "./service-stand.mjs"

export const DEFAULT_MODEL = "perf/stream-20000cps"
const PROJECT_LABEL = "relay-desk"
// What the server keeps of the UI's settings outside the profile, copied once
// the stand is up; the reset rebuilds the profile from the stand's model.
const SETTINGS_FILE = "settings.json"
const SETTINGS_BASELINE = "settings-baseline"
const GIT_ENV = {
  GIT_AUTHOR_NAME: "Relay Desk",
  GIT_AUTHOR_EMAIL: "dev@relay-desk.test",
  GIT_COMMITTER_NAME: "Relay Desk",
  GIT_COMMITTER_EMAIL: "dev@relay-desk.test",
  GIT_AUTHOR_DATE: "2026-01-05T10:00:00Z",
  GIT_COMMITTER_DATE: "2026-01-05T10:00:00Z",
  GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
}

const portAnswers = (url) => fetch(url, { signal: AbortSignal.timeout(2000) }).then((response) => response.status < 500, () => false)

const BASE_ENV_KEYS = ["PATH", "USER", "LOGNAME", "SHELL", "TMPDIR", "LANG", "TERM", ...(process.platform === "win32" ? ["SystemRoot", "ComSpec", "PATHEXT", "TEMP", "TMP"] : [])]

const baseEnv = () => Object.fromEntries(BASE_ENV_KEYS.filter((key) => process.env[key] !== undefined).map((key) => [key, process.env[key]]))

const TOOLS_DIR = join(REPO_ROOT, "tmp/verify-tools")

/** Downloads what a stand needs, while there is a network. */
export const prepareStandTools = async () => {
  await fetchRipgrep(TOOLS_DIR)
  devOpenCodeEnv(process.env, () => bundledOpenCodeServerEnv(REPO_ROOT))
}

const standEnv = (info) => {
  const env = {
    ...baseEnv(),
    HOME: info.home,
    GH_CONFIG_DIR: join(info.root, "gh"),
    TMPDIR: join(info.root, "tmp"),
    XDG_CONFIG_HOME: join(info.root, "xdg"),
    XDG_DATA_HOME: join(info.root, "share"),
    XDG_CACHE_HOME: join(info.root, "cache"),
    XDG_STATE_HOME: join(info.root, "state"),
    BUN_INSTALL_CACHE_DIR: join(info.root, "cache"),
    OPENCHAMBER_DATA_DIR: info.data,
    OPENCHAMBER_SKIP_ONBOARDING: process.env.OPENCHAMBER_SKIP_ONBOARDING ?? "1",
    OPENCODE_DISABLE_MODELS_FETCH: "1",
    OPENCODE_CONFIG_CONTENT: JSON.stringify(opencodeConfig(info.fixturePort, info.deadPort)),
    ...guardEnv(info.guardLog),
  }
  if (process.platform === "win32") {
    env.USERPROFILE = info.home
    env.APPDATA = join(info.root, "appdata")
    env.LOCALAPPDATA = join(info.root, "localappdata")
    env.TMP = env.TMPDIR
    env.TEMP = env.TMPDIR
  }
  // A CLI the caller names, else the pinned OpenCode of this checkout, the one the desktop app bundles.
  Object.assign(env, devOpenCodeEnv(process.env, () => bundledOpenCodeServerEnv(REPO_ROOT)))
  return env
}

const listedSessions = (body) => (Array.isArray(body) ? body : body?.data ?? body?.sessions ?? body?.items ?? null)

export const parseStandSessions = (body) => {
  const listed = listedSessions(body)
  if (!Array.isArray(listed)) throw new Error("The stand's session list is invalid; nothing was reset")
  return listed.map((record) => ({ id: record.id, directory: record.location?.directory ?? record.directory }))
}

export const readStandSessions = async (apiUrl) => {
  const sessions = []
  const seen = new Set()
  const signal = AbortSignal.timeout(120_000)
  let cursor
  while (true) {
    const response = await fetch(`${apiUrl}/api/session?limit=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, { signal })
    if (!response.ok) throw new Error(`Reading the stand's sessions answered ${response.status}; nothing was reset`)
    const body = await response.json()
    const page = parseStandSessions(body)
    sessions.push(...page)
    const next = body?.cursor?.next
    if (!next) return sessions
    if (page.length === 0 || seen.has(next)) throw new Error("The stand's session cursor did not advance; nothing was reset")
    seen.add(next)
    cursor = next
  }
}

const assertIsolated = async (apiUrl) => {
  const response = await fetch(`${apiUrl}/api/session?directory=${encodeURIComponent(REPO_ROOT)}`).catch(() => null)
  const listed = response?.ok ? listedSessions(await response.json()) : null
  if (!Array.isArray(listed)) return false
  if (listed.length > 0) throw new Error(`The server on ${apiUrl} lists sessions of the real checkout, so it is not an isolated stand. Stopping.`)
  return true
}

export const gitIn = (project, args) => execFileSync("git", args, {
  cwd: project,
  env: { ...baseEnv(), ...GIT_ENV },
  encoding: "utf8",
  stdio: ["ignore", "pipe", "pipe"],
})

class IsolationError extends Error {}

// Read Git's registry without invoking Git: a broken repository config must
// not prevent checking every linked directory before recovery removes metadata.
const standWorktrees = ({ root, project }) => {
  const standRoot = realpathSync(root).replaceAll("\\", "/")
  const mainProject = `${standRoot}/${basename(project)}`
  if (realpathSync(dirname(project)).replaceAll("\\", "/") !== standRoot || (existsSync(project) && realpathSync(project).replaceAll("\\", "/") !== mainProject)) {
    throw new IsolationError(`The project ${project} is outside ${root}; nothing was removed.`)
  }
  const metadata = join(project, ".git")
  if (existsSync(metadata) && (!lstatSync(metadata).isDirectory() || realpathSync(metadata).replaceAll("\\", "/") !== `${mainProject}/.git`)) {
    throw new IsolationError(`The project metadata ${metadata} is not stand-owned; nothing was removed.`)
  }
  const registry = join(metadata, "worktrees")
  if (!existsSync(registry)) return []
  const linked = readdirSync(registry).map((name) => {
    const gitdir = readFileSync(join(registry, name, "gitdir"), "utf8").trim()
    if (!gitdir || !gitdir.endsWith("/.git")) throw new IsolationError(`The worktree registry at ${registry} is invalid; nothing was removed.`)
    const directory = dirname(resolve(gitdir))
    return (existsSync(directory) ? realpathSync(directory) : directory).replaceAll("\\", "/")
  })
  const foreign = linked.find((directory) => !directory.startsWith(`${standRoot}/`) || directory === mainProject)
  if (foreign) throw new IsolationError(`The stand has a worktree outside ${root} (${foreign}); nothing was removed.`)
  return linked
}

const OPENCODE_FOLDER = ".opencode"

const emptyOpenCodeFolder = (project) => {
  const folder = join(project, OPENCODE_FOLDER)
  // A link a scenario left here would send the cleanup outside the stand.
  if (lstatSync(folder, { throwIfNoEntry: false })?.isDirectory() === false) rmSync(folder, { force: true })
  mkdirSync(folder, { recursive: true })
  for (const entry of readdirSync(folder)) rmSync(join(folder, entry), { recursive: true, force: true })
}

/**
 * Saved drafts stay in the sidebar of every later scenario. They go through
 * the server, whose queue also holds a save the last page sent as it closed;
 * removing the file under it would let that save bring the drafts back.
 */
export const deleteSavedDrafts = async (apiUrl) => {
  const listed = await fetch(`${apiUrl}/api/session-drafts`)
  if (!listed.ok) throw new Error(`Reading the stand's saved drafts answered ${listed.status}`)
  const { drafts } = await listed.json()
  if (!Array.isArray(drafts)) throw new Error("The stand's saved drafts are invalid")
  for (const draft of drafts) {
    const response = await fetch(`${apiUrl}/api/session-drafts/${encodeURIComponent(draft.id)}`, { method: "DELETE" })
    if (!response.ok && response.status !== 404) throw new Error(`Deleting saved draft ${draft.id} answered ${response.status}`)
  }
}

export const resetWorktrees = ({ root, project, initialCommit, initialGitConfig }) => {
  const linked = standWorktrees({ root, project })
  if (initialGitConfig !== undefined) writeFileSync(join(project, ".git/config"), initialGitConfig)
  for (const directory of linked) gitIn(project, ["worktree", "remove", "--force", "--force", directory])
  const baseline = initialCommit ?? gitIn(project, ["rev-list", "--max-parents=0", "HEAD"]).trim()
  if (existsSync(join(project, ".git/rebase-merge")) || existsSync(join(project, ".git/rebase-apply"))) gitIn(project, ["rebase", "--abort"])
  // Hard reset clears an unfinished merge and its unmerged index before checkout.
  gitIn(project, ["reset", "-q", "--hard", baseline])
  gitIn(project, ["clean", "-ffdqx", "-e", `/${OPENCODE_FOLDER}`])
  emptyOpenCodeFolder(project)
  gitIn(project, ["checkout", "-q", "-B", "main", baseline])
  // Every other branch was made by a scenario. Keeping
  // it changes the next worktree's branch name even after its folder is gone.
  const branches = gitIn(project, ["for-each-ref", "--format=%(refname:short)", "refs/heads/"]).trim().split(/\r?\n/).filter((branch) => branch && branch !== "main")
  for (const branch of branches) gitIn(project, ["branch", "-D", branch])
  gitIn(project, ["stash", "clear"])
}

export const resetProject = (info) => {
  const linked = standWorktrees(info)
  try {
    resetWorktrees(info)
    return null
  } catch (error) {
    if (error instanceof IsolationError) throw error
    for (const directory of linked) rmSync(directory, { recursive: true, force: true })
    rmSync(info.project, { recursive: true, force: true })
    writeProject(info.project)
    return `Project reset failed; rebuilt the fixture: ${error.message}`
  }
}

const writeProject = (project) => {
  mkdirSync(project, { recursive: true })
  for (const [file, content] of Object.entries(DESIGN_PROJECT_FILES)) {
    mkdirSync(dirname(join(project, file)), { recursive: true })
    writeFileSync(join(project, file), content)
  }
  gitIn(project, ["init", "-q", "-b", "main"])
  writeFixtureCommands(project)
  writeFileSync(join(project, ".gitattributes"), "* text=auto eol=lf\n")
  writeFileSync(join(project, ".git/info/exclude"), "perf-read/\n")
  gitIn(project, ["add", "-A"])
  gitIn(project, ["commit", "-q", "-m", "Initial import of the support inbox"])
  emptyOpenCodeFolder(project)
}

const writeSettings = (dataDir, home, project) => {
  mkdirSync(dataDir, { recursive: true })
  const id = `path_${Buffer.from(project).toString("base64url")}`
  const at = Date.parse("2026-01-05T10:00:00Z")
  writeFileSync(join(dataDir, "settings.json"), JSON.stringify({
    homeDirectory: home,
    projects: [{ id, path: project, label: PROJECT_LABEL, addedAt: at, lastOpenedAt: at, sidebarCollapsed: false }],
    activeProjectId: id,
    lastDirectory: project,
    defaultModel: DEFAULT_MODEL,
  }, null, 2))
}

// The user's profile (Settings > Chat and the like) lives in `preferences.json`,
// mirrored into `settings.json`; the server reads both on every settings
// request. A scenario that changed a setting and failed before changing it
// back must not hand it to the next one, so the reset drops the profile and
// keeps the stand's own model.
export const PROFILE_KEYS = Object.entries(JSON.parse(readFileSync(join(REPO_ROOT, "packages/web/server/lib/settings/settings-registry.json"), "utf8")).fields)
  .filter(([, field]) => field.scope === "profile")
  .map(([key]) => key)

// The server watches both files and treats this write as an outside edit, as
// it would a user's: a half-written file or a `preferences.json` that vanished
// after it read it pauses its profile writes, so each file is replaced whole
// and the profile file is never deleted.
// On Windows a rename over a file the server is reading fails for a moment.
const replaceFile = async (file, text) => {
  const tmp = join(dirname(file), `.${basename(file)}.verify-${process.pid}`)
  writeFileSync(tmp, text)
  for (let attempt = 1; ; attempt += 1) {
    try {
      renameSync(tmp, file)
      return
    } catch (error) {
      if (process.platform !== "win32" || !["EPERM", "EACCES", "EBUSY"].includes(error.code) || attempt === 6) {
        rmSync(tmp, { force: true })
        throw error
      }
      await wait(25 * attempt)
    }
  }
}

const withoutProfile = (settings) => Object.fromEntries(Object.entries(settings).filter(([key]) => !PROFILE_KEYS.includes(key)))

const dropProfile = async (dataDir, baseline) => {
  await replaceFile(join(dataDir, "preferences.json"), JSON.stringify({ version: 1, fields: { defaultModel: { value: DEFAULT_MODEL, updatedAt: Date.now() } } }, null, 2))
  await replaceFile(join(dataDir, "settings.json"), JSON.stringify({ ...withoutProfile(baseline), defaultModel: DEFAULT_MODEL }, null, 2))
}

// Whether both files already hold what the drop writes, so a scenario that
// changed no setting costs the next one no outside edit and no wait for it.
const holdsReset = (dataDir, baseline) => {
  const preferencesFile = join(dataDir, "preferences.json")
  if (!existsSync(preferencesFile)) return false
  const settings = JSON.parse(readFileSync(join(dataDir, "settings.json"), "utf8"))
  const profile = JSON.stringify([[["defaultModel", DEFAULT_MODEL]], [["defaultModel", DEFAULT_MODEL]]])
  return readProfile(dataDir) === profile && isDeepStrictEqual(withoutProfile(settings), withoutProfile(baseline))
}

// The server refuses a save while an outside edit is not yet taken in: its
// folder watcher waits for two equal readings a second apart, then reconciles.
// Saving the profile the drop wrote is the first save that goes through, so
// the scenario's own settings steps and the page's saves land after it.
const saveWhenTakenIn = async (apiUrl) => {
  const deadline = Date.now() + 15_000
  let status
  do {
    status = await fetch(`${apiUrl}/api/config/settings`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ defaultModel: DEFAULT_MODEL }),
    }).then((response) => response.status, () => null)
    if (status === 200) return
    await wait(100)
  } while (Date.now() < deadline)
  throw new Error(`The server did not take in the reset settings: saving them answered ${status ?? "nothing"}`)
}

// What the profile holds in both files, in a form two reads can compare.
const readProfile = (dataDir) => {
  const settings = JSON.parse(readFileSync(join(dataDir, "settings.json"), "utf8"))
  const preferencesFile = join(dataDir, "preferences.json")
  const preferences = existsSync(preferencesFile) ? JSON.parse(readFileSync(preferencesFile, "utf8")).fields ?? {} : {}
  const values = (record, read) => Object.keys(record).filter((key) => PROFILE_KEYS.includes(key)).sort().map((key) => [key, read(record[key])])
  return JSON.stringify([values(settings, (value) => value), values(preferences, (field) => field?.value ?? field?.surfaces ?? null)])
}

// The server keeps running through the reset, so a save the last scenario's
// page began can still land after it. The server queues saves, so the reset's
// own save finishes after any save begun before it; the files are checked
// after that save, and the drop repeats until they hold it.
const resetProfile = async (dataDir, apiUrl, baselineFile) => {
  const baseline = JSON.parse(readFileSync(baselineFile, "utf8"))
  for (let attempt = 0; attempt < 6; attempt += 1) {
    if (!holdsReset(dataDir, baseline)) await dropProfile(dataDir, baseline)
    await saveWhenTakenIn(apiUrl)
    if (holdsReset(dataDir, baseline)) return
  }
  throw new Error(`The profile settings in ${dataDir} kept changing during the reset`)
}

const opencodeConfig = (fixturePort, deadPort) => {
  const fixture = fixtureProviderConfig(fixturePort)
  return {
    ...fixture,
    provider: {
      ...fixture.provider,
      offline: {
        npm: "@ai-sdk/openai-compatible",
        name: "Offline fixture",
        options: { baseURL: `http://127.0.0.1:${deadPort}/v1`, apiKey: "unused" },
        models: { "no-answer": { name: "Offline fixture, server down" } },
      },
    },
    model: DEFAULT_MODEL,
    small_model: DEFAULT_MODEL,
    autoupdate: false,
    share: "disabled",
    compaction: { auto: false },
    // Everything else runs without asking. A read of a `.secret` file and a
    // fetch ask, so a scenario can show a permission request or hold a
    // session on one; nothing else in the fixture fetches.
    permission: { read: { "*.secret": "ask" }, webfetch: "ask" },
    // Released builds keep `todowrite` behind a flag; the chat's Tasks row needs it.
    experimental: { todo: true },
  }
}

export const closeStandLog = async (log, pipes) => {
  await settledWithin(Promise.allSettled(pipes.map((stream) => finished(stream))), 1000)
  for (const stream of pipes) {
    stream.unpipe(log)
    stream.destroy()
  }
  await finished(log.end())
}

const OPENCODE_FAILED = "Failed to start OpenCode:"

const waitUntil = async (check, timeoutMs, what, child, logFile) => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (child && (child.exitCode !== null || child.targetExitCode !== undefined)) throw new Error(`A stand process exited (${child.targetExitCode ?? child.exitCode}) before ${what}; see ${logFile}`)
    if (await check()) return
    await wait(50)
  }
  throw new Error(`Timed out after ${timeoutMs / 1000}s waiting for ${what}; see ${logFile}`)
}

export const startStand = async ({ log, logsDir, onStop, vitePlugin, snapshot }) => {
  await reapStaleStands({ checkout: REPO_ROOT, log })
  const root = realpathSync(mkdtempSync(join(process.platform === "darwin" ? "/private/tmp" : tmpdir(), "oc-verify-"))).replaceAll("\\", "/")
  const dirs = {
    root,
    home: join(root, "home"),
    data: join(root, "oc-data"),
    project: `${root}/project`,
    logs: logsDir,
  }
  let fixture = null
  let api = null
  let ui = null
  let logStream = null
  let stopped = false
  let stopping = null
  let processes = null
  const stop = () => {
    stopped = true
    stopping ??= (async () => {
      const errors = []
      await processes?.stop().catch((error) => errors.push(error))
      await fixture?.stop().catch((error) => errors.push(error))
      if (logStream) {
        await closeStandLog(logStream, [ui?.stdout, ui?.stderr, api?.stdout, api?.stderr].filter(Boolean)).catch((error) => errors.push(error))
        logStream = null
      }
      if (errors.length) throw new AggregateError(errors, errors.map((error) => error.message).join("; "))
      rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
      await processes?.release()
    })().finally(() => { stopping = null })
    return stopping
  }
  onStop(stop)
  const abortIfStopped = async () => {
    if (!stopped) return
    await stop()
    throw new Error("Stopped while the stand was starting")
  }
  try {
  processes = createStandProcesses({ checkout: REPO_ROOT, root })
  for (const dir of [dirs.home, dirs.logs, join(root, "xdg"), join(root, "share"), join(root, "cache"), join(root, "state"), join(root, "tmp")]) mkdirSync(dir, { recursive: true })
  const restored = snapshot?.restore(dirs.home)
  await installRipgrep({ toolsDir: TOOLS_DIR, cacheDir: join(root, "cache") })
  writeProject(dirs.project)
  writeSettings(dirs.data, dirs.home, dirs.project)

  const [fixturePort, deadPort, apiPort, preferredPort] = [await reservePort(), await reservePort(), await reservePort(), await reservePort()]
  const apiUrl = `http://localhost:${apiPort}`
  const serverLog = join(dirs.logs, "dev.log")
  const info = {
    ...dirs, apiUrl, apiPort, fixturePort, deadPort, serverLog,
    guardLog: join(dirs.logs, "guard.log"),
    initialCommit: gitIn(dirs.project, ["rev-parse", "HEAD"]).trim(),
    initialGitConfig: readFileSync(join(dirs.project, ".git/config"), "utf8"),
  }
  await abortIfStopped()
  // The fixture, the server and Vite need nothing from each other to start, so they start together.
  const fixtureStarting = startFixture({ port: fixturePort, logFile: join(dirs.logs, "fixture.log"), verifyControl: true, onSpawn: (child) => processes.track(child) }).then((started) => { fixture = started })
  // A failed launch below stops the fixture mid-start; its error must not end the process before the cleanup does.
  fixtureStarting.catch(() => undefined)
  logStream = createWriteStream(serverLog)
  const bun = resolveBunExecutable()
  const launch = (args, cwd, extraEnv, executable = bun) => {
    const guarded = guardedCommand(executable, args)
    const child = processes.launch(guarded.executable, guarded.args, { cwd, env: { ...standEnv(info), ...extraEnv } })
    child.stdout.pipe(logStream, { end: false })
    child.stderr.pipe(logStream, { end: false })
    return child
  }
  const webRoot = join(REPO_ROOT, "packages/web")
  const launchApi = () => {
    const env = { OPENCHAMBER_PORT: String(apiPort), OPENCHAMBER_RELAY_HOST: "off" }
    if (usesServerService()) {
      execFileSync(bun, [join(REPO_ROOT, "scripts/build-builtin-extensions.mjs")], { cwd: webRoot, env: standEnv(info), stdio: "ignore" })
      const service = serviceLaunch({ info, baseEnv: standEnv(info) })
      return launch(service.args, webRoot, { ...env, ...service.env }, service.executable)
    }
    if (process.platform !== "win32") return launch(["run", "dev:server"], webRoot, env)
    execFileSync(bun, [join(REPO_ROOT, "scripts/build-builtin-extensions.mjs")], { cwd: webRoot, env: standEnv(info), stdio: "ignore" })
    return launch(["server/index.js", "--port", String(apiPort)], webRoot, { ...env, OPENCHAMBER_ALLOW_DEV_ORIGINS: "1" })
  }
  const modelsListed = async () => {
    const response = await fetch(`${apiUrl}/api/model?directory=${encodeURIComponent(dirs.project)}`).catch(() => null)
    if (!response?.ok) return false
    return JSON.stringify(await response.json()).includes("stream-20000cps")
  }
  const waitUntilGuarded = (since) => waitUntil(() => openCodeArmed(info.guardLog, since), 180_000, "OpenCode to load the network guard", api, serverLog)
  const launchedAt = Date.now()
  api = launchApi()

  {
    if (api.pid) prioritizeWindowsProcess(api.pid)
    log(`stand at ${root}: api ${apiPort}, fixture ${fixturePort}`)
    const apiStarting = (async () => {
      await waitUntil(() => portAnswers(`${apiUrl}/health`), 180_000, "the API", api, serverLog)
      await waitUntil(() => {
        const failures = readFileSync(serverLog, "utf8").split("\n").filter((line) => line.startsWith(OPENCODE_FAILED))
        // The server tries again by itself; the same end twice is not a slow machine.
        if (failures.length > 1) throw new Error(`${failures.at(-1)}; see ${serverLog}`)
        return assertIsolated(apiUrl)
      }, 120_000, "the session list", api, serverLog)
      await waitUntilGuarded(launchedAt)
      await waitUntil(modelsListed, 120_000, "OpenCode to list the fixture models", api, serverLog)
    })()
    apiStarting.catch(() => undefined)
    const uiReady = join(root, "vite-port")
    const viteEnv = {
      OPENCHAMBER_PORT: String(apiPort),
      OPENCHAMBER_DISABLE_PWA_DEV: "1",
      // Under node_modules, so the plugins skip the bundled dependencies as they do in `bun run dev`.
      OPENCHAMBER_VITE_CACHE_DIR: join(root, "vite-cache/node_modules/.vite"),
    }
    const viteArgs = [join(REPO_ROOT, "scripts/verify/vite-stand.mjs"), String(preferredPort), uiReady]
    if (vitePlugin) viteArgs.push(vitePlugin)
    if (process.platform !== "darwin") {
      // They start with the first module the snapshot lacks, so a full one costs nothing.
      viteEnv.OPENCHAMBER_BABEL_WORKERS = String(Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2))))
    } else if (snapshot) {
      const cold = restored?.copied === 0
      viteArgs.unshift("--heap-growing-percent=20", ...(cold ? ["--max-semi-space-size=12", "--v8-pool-size=2"] : ["--max-semi-space-size=4"]))
      if (cold) viteEnv.OPENCHAMBER_VERIFY_COLD_BABEL = "1"
      viteEnv.GOMEMLIMIT = "768MiB"
      viteEnv.GOMAXPROCS = "4"
    }
    ui = launch(viteArgs, webRoot, viteEnv, process.execPath)
    if (ui.pid) prioritizeWindowsProcess(ui.pid)
    await Promise.all([fixtureStarting, apiStarting, waitUntil(() => existsSync(uiReady), 120_000, "Vite to bind its UI port", ui, serverLog)])
    await abortIfStopped()
    const uiPort = Number(readFileSync(uiReady, "utf8"))
    if (!Number.isInteger(uiPort) || uiPort < 1 || uiPort > 65535) throw new Error("Vite reported an invalid UI port")
    const uiUrl = `http://localhost:${uiPort}`
    Object.assign(info, { uiPort, uiUrl })
    log(`stand UI at ${uiUrl} (Vite preferred ${preferredPort})`)
    await waitUntil(() => portAnswers(`${uiUrl}/`), 120_000, "the UI", ui, serverLog)
    // A scenario can change a setting the server keeps (Don't ask again on a
    // move); the reset puts this copy back so the next one starts the same.
    mkdirSync(join(root, SETTINGS_BASELINE), { recursive: true })
    copyFileSync(join(dirs.data, SETTINGS_FILE), join(root, SETTINGS_BASELINE, SETTINGS_FILE))
  }
  processes.remember()
  await abortIfStopped()

  let apiDown = false
  const stopApi = async () => {
    apiDown = true
    await processes.stopTree(api)
    await waitUntil(async () => !await portAnswers(`${apiUrl}/health`), 30_000, "the API to stop", null, serverLog)
  }
  const startApi = async () => {
    const restartedAt = Date.now()
    api = launchApi()
    if (api.pid) prioritizeWindowsProcess(api.pid)
    await waitUntil(() => portAnswers(`${apiUrl}/health`), 180_000, "the API", api, serverLog)
    await waitUntilGuarded(restartedAt)
    await waitUntil(modelsListed, 120_000, "OpenCode to list the fixture models", api, serverLog)
    apiDown = false
  }
  const attached = attachStand(info)
  const reset = async () => {
    if (apiDown) await startApi()
    return attached.reset()
  }
  return { ...attached, restored, reset, stopApi, startApi, trackProcess: (child, profile) => processes.track(child, { group: false, profile }) }
  } catch (error) {
    await stop()
    throw error
  }
}

export const attachKeptStand = async (info) => {
  if (!existsSync(info.project) || !existsSync(info.data)) throw new Error(`The kept stand at ${info.root} is gone; start a new one.`)
  if (!await assertIsolated(info.apiUrl)) throw new Error(`Nothing answers on ${info.apiUrl}; the kept stand has stopped.`)
  if (!info.guardLog) throw new Error(`The kept stand at ${info.root} started without the network guard; start a new one.`)
  if (!existsSync(join(info.root, SETTINGS_BASELINE))) throw new Error(`The kept stand at ${info.root} has no settings baseline, so its reset cannot undo settings a scenario changes; start a new one.`)
  return attachStand(info)
}

const attachStand = (info) => {
  const env = standEnv(info)
  const insideStand = (directory) => {
    const path = String(directory).replaceAll("\\", "/")
    return path === info.root || path.startsWith(`${info.root}/`)
  }
  const cli = (args, timeoutMs = 120_000) => {
    try {
      const guarded = guardedCommand(resolveBunExecutable(), [join(REPO_ROOT, "packages/web/bin/cli.js"), "session", ...args, "--dir", info.project, "--port", String(info.apiPort), "--json"])
      return JSON.parse(execFileSync(guarded.executable, guarded.args, {
        encoding: "utf8",
        timeout: timeoutMs,
        env,
        stdio: ["ignore", "pipe", "pipe"],
      }))
    } catch (error) {
      throw new Error(`openchamber session ${args[0]} failed: ${String(error.stderr || error.stdout || error.message).trim().slice(0, 300)}`)
    }
  }
  const cliInBackground = (args) => {
    const guarded = guardedCommand(resolveBunExecutable(), [join(REPO_ROOT, "packages/web/bin/cli.js"), "session", ...args, "--dir", info.project, "--port", String(info.apiPort), "--json"])
    const child = spawn(guarded.executable, guarded.args, { env, stdio: "ignore" })
    const done = new Promise((resolveDone) => child.once("exit", resolveDone).once("error", resolveDone))
    return { done, stop: () => { if (child.exitCode === null) child.kill("SIGTERM") } }
  }
  // The raw global list includes archived and child sessions. Housekeeping
  // reads it directly: the CLI's 4 s control timeout is too short for a
  // restarted server or a starved CI runner. Scenario actions still run
  // through the CLI.
  const reset = async () => {
    const sessions = await readStandSessions(info.apiUrl)
    const foreign = sessions.filter((session) => !insideStand(session.directory))
    if (foreign.length) throw new Error(`The server on ${info.apiUrl} holds sessions outside ${info.root} (${foreign[0].directory}); it is not this stand, so nothing was deleted.`)
    for (const session of sessions) {
      const response = await fetch(`${info.apiUrl}/api/session/${encodeURIComponent(session.id)}?directory=${encodeURIComponent(session.directory)}`, { method: "DELETE" })
      if (!response.ok && response.status !== 404) throw new Error(`Deleting session ${session.id} answered ${response.status}`)
    }
    const failure = resetProject(info)
    // Sidebar folders, which the server keeps for every window. The Detailed
    // rows switch a scenario may leave on is a profile setting, dropped below.
    rmSync(join(info.data, "sessions-directories.json"), { force: true })
    await deleteSavedDrafts(info.apiUrl)
    // The settings the server keeps go back to the baseline copy, the profile
    // to the stand's model alone.
    await resetProfile(info.data, info.apiUrl, join(info.root, SETTINGS_BASELINE, SETTINGS_FILE))
    return { failure }
  }
  const outsideControl = async () => { throw new Error("server.stop and server.start need a stand this run started; they do not work with --attach") }
  return { ...info, cli, cliInBackground, reset, describe: () => info, stopApi: outsideControl, startApi: outsideControl }
}
