/**
 * What a reference read is keyed by, and where it lies: the steps that reach
 * the state, the theme, language and window, and the revision of the React
 * app that drew it.
 */

import { execFileSync } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import { copyFileSync, existsSync, readFileSync, readdirSync, rmSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
export const REPO_ROOT = resolve(HERE, "../..")

/** Everything shared by the machine's callers: the daemon's files and the cache. */
export const referenceHome = () => process.env.OPENCHAMBER_REFERENCE_HOME ?? join(homedir(), ".cache", "openchamber-reference")

/** Every screenshot is taken at this device pixel ratio, the one of a Mac window. */
export const DPR = 2
export const DEFAULTS = Object.freeze({ theme: "dark", lang: "en", width: 1440, height: 900 })
// A unit's fixture is read in the window packages/nsh's units were read in.
const UNIT_WINDOW = Object.freeze({ width: 1280, height: 800 })
const UNIT_WINDOWS = Object.freeze({ "workflow-run-dialog-narrow": Object.freeze({ width: 360, height: 720 }) })

// What draws a reference: the UI and the server that feeds it, the stand and
// steps that drive it, and this tool, which reads it.
const READER = ["capture", "collect", "crop", "png"].map((name) => `scripts/reference/${name}.mjs`)
const REACT_PATHS = ["packages/ui", "packages/web", "scripts/verify", "scripts/perf", "scripts/lib", ...READER]
// What the stand runs as it started: the server, the stand and this tool. Vite
// serves the UI live, so UI edits need no restart.
const STAND_PATHS = ["packages/web/server", "packages/web/bin", "scripts/verify", "scripts/perf", "scripts/lib", ...["capture", "collect", "crop", "daemon", "home", "key", "memory", "png", "pool", "unit-dump"].map((name) => `scripts/reference/${name}.mjs`)]
// What draws a unit's fixture page in a checkout (packages/nsh/reference/react),
// and what of this tool reads it.
const UNIT_PATHS = ["packages/ui", "packages/sdk", "packages/nsh/src", "packages/nsh/reference/react"]
const UNIT_READER = [...READER, "scripts/reference/unit-dump.mjs"]

const git = (checkout, args, env = process.env) => execFileSync("git", args, { cwd: checkout, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024 })

/**
 * A content revision of `paths` in `checkout`: the Git tree their working
 * files would make, uncommitted and new files included (ignored ones left
 * out), so an edit that is not committed yet never reads a reference drawn
 * before it, and committing the same content keeps the revision. Built in a
 * private copy of the index; the shared one is only read.
 */
export const contentRevision = (checkout, paths) => {
  const index = join(tmpdir(), `oc-reference-index-${process.pid}-${randomUUID()}`)
  const shared = resolve(checkout, git(checkout, ["rev-parse", "--git-path", "index"]).trim())
  try {
    if (existsSync(shared)) copyFileSync(shared, index)
    const env = { ...process.env, GIT_INDEX_FILE: index }
    if (!existsSync(shared)) git(checkout, ["read-tree", "HEAD"], env)
    git(checkout, ["add", "-A", "--", ...paths], env)
    const tree = git(checkout, ["write-tree"], env).trim()
    const listing = git(checkout, ["ls-tree", tree, "--", ...paths])
    return { rev: createHash("sha256").update(listing).digest("hex").slice(0, 16), dirty: listing !== git(checkout, ["ls-tree", "HEAD", "--", ...paths]) }
  } finally {
    rmSync(index, { force: true })
  }
}

export const reactRevision = (checkout = REPO_ROOT) => ({
  ...contentRevision(checkout, REACT_PATHS),
  head: git(checkout, ["rev-parse", "HEAD"]).trim(),
})

export const standRevision = (checkout = REPO_ROOT) => contentRevision(checkout, STAND_PATHS).rev

/**
 * The revision of a unit read: the fixture page of `checkout` (a writer's
 * worktree reads its own fixtures) and the reader of this checkout.
 */
export const unitRevision = (checkout) => {
  const page = contentRevision(checkout, UNIT_PATHS)
  const reader = contentRevision(REPO_ROOT, UNIT_READER)
  return { rev: createHash("sha256").update(`${page.rev}/${reader.rev}`).digest("hex").slice(0, 16), dirty: page.dirty || reader.dirty, head: git(checkout, ["rev-parse", "HEAD"]).trim() }
}

export const unitOf = (target) => /^unit:([\w-]+)$/.exec(target)?.[1] ?? null

const loadScreens = () => JSON.parse(readFileSync(join(HERE, "screens.json"), "utf8"))

const loadScenarios = () => {
  const zonesDir = join(REPO_ROOT, "scripts/verify/zones")
  const scenarios = new Map()
  for (const file of readdirSync(zonesDir).filter((name) => name.endsWith(".json"))) {
    const zone = JSON.parse(readFileSync(join(zonesDir, file), "utf8"))
    for (const feature of zone.features) {
      for (const scenario of feature.scenarios) scenarios.set(`${zone.zone}.${feature.id}.${scenario.id}`, scenario)
    }
  }
  return scenarios
}

/**
 * The steps that reach `target`: `screen:<name>` (with `state`, one of the
 * screen's states) from `screens.json`, or `scenario:<zone.feature.scenario>`
 * from the behavior net, whole or up to step `@<n>`. `extra` steps follow.
 */
export const resolveSteps = (target, { state = null, extra = [] } = {}) => {
  const screen = /^screen:([\w.-]+)$/.exec(target)
  if (screen) {
    const screens = loadScreens()
    const entry = screens[screen[1]]
    if (!entry) throw new Error(`No screen "${screen[1]}"; screens: ${Object.keys(screens).join(", ")}`)
    if (state && !entry.states?.[state]) throw new Error(`Screen "${screen[1]}" has no state "${state}"; states: ${Object.keys(entry.states ?? {}).join(", ") || "none"}`)
    return [...entry.steps, ...(state ? entry.states[state] : []), ...extra]
  }
  const scenario = /^scenario:([\w.-]+?)(?:@(\d+))?$/.exec(target)
  if (scenario) {
    if (state) throw new Error("--state names a state of a screen; a scenario's state is its step: scenario:<id>@<n>")
    const found = loadScenarios().get(scenario[1])
    if (!found) throw new Error(`No scenario "${scenario[1]}"; bun run verify -- --list prints the map`)
    const upTo = scenario[2] === undefined ? found.steps.length : Number(scenario[2])
    if (upTo < 1 || upTo > found.steps.length) throw new Error(`Scenario "${scenario[1]}" has steps 1 to ${found.steps.length}`)
    return [...found.steps.slice(0, upTo), ...extra]
  }
  throw new Error(`A target is screen:<name>, scenario:<zone.feature.scenario>[@<step>] or unit:<name>, got "${target}"`)
}

// JSON with object keys sorted, so equal steps written in another key order hash the same.
const stable = (value) => JSON.stringify(value, (_, inner) => (inner && Object.getPrototypeOf(inner) === Object.prototype ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => a.localeCompare(b))) : inner))

/** The full key of a read: what reaches the state and how the window looks. */
export const buildKey = ({ target, state = null, extra = [], theme = DEFAULTS.theme, lang = DEFAULTS.lang, width, height }) => {
  const unit = unitOf(target)
  const usual = unit ? UNIT_WINDOWS[unit] ?? UNIT_WINDOW : DEFAULTS
  width ??= usual.width
  height ??= usual.height
  if (!Number.isInteger(width) || width < 320 || width > 3840) throw new Error(`--width takes 320 to 3840, got ${width}`)
  if (!Number.isInteger(height) || height < 320 || height > 2400) throw new Error(`--height takes 320 to 2400, got ${height}`)
  if (unit && (!["light", "dark"].includes(theme) || lang !== "en" || state || extra.length)) throw new Error("A unit's fixture takes --theme light or dark and nothing else: no --lang, --state or --steps")
  const steps = unit ? [] : resolveSteps(target, { state, extra })
  const key = { target, unit, state, steps, theme, lang, width, height, dpr: DPR }
  const hashed = { steps, theme, lang, width, height, dpr: DPR }
  if (unit) hashed.unit = unit
  const hash = createHash("sha256").update(stable(hashed)).digest("hex").slice(0, 12)
  const slug = `${target.replace(/^\w+:/, "")}${state ? `.${state}` : ""}-${theme}-${lang}-${width}x${height}`.replace(/[^\w.@-]+/g, "_").slice(0, 80)
  return { ...key, hash, slug }
}

export const captureDir = (rev, key) => join(referenceHome(), "cache", rev, `${key.slug}-${key.hash}`)
