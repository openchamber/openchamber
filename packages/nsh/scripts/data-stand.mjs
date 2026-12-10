#!/usr/bin/env node
// An isolated OpenChamber server for the NSH app's data: this checkout's
// server (from source) with the OpenCode server the desktop app bundles,
// its own HOME, data and XDG directories, no UI password, a git project to
// list sessions of, and opencode-go/deepseek-v4.1-flash as every model. It
// shares nothing with the user's own OpenChamber.
//
//   node packages/nsh/scripts/data-stand.mjs [--root <dir>] [--port <port>]
//
// The repository it runs is the one holding node_modules: this checkout, or
// OPENCHAMBER_NSH_SERVER_REPO (a worktree without node_modules points it at
// the clone). The opencode-go key comes from OPENCHAMBER_NSH_STAND_KEY, else
// from the user's OpenCode database (the OpenCode Console credential); it is
// only ever passed to the child's environment. Prints the server's address
// and the project directory as `OPENCHAMBER_NSH_SERVER=...` and
// `OPENCHAMBER_NSH_PROJECT=...`, and the server's PID, then runs until it
// gets SIGINT or SIGTERM and stops the server's process group.
import { execFileSync, spawn } from "node:child_process"
import { createWriteStream, existsSync, mkdirSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const MODEL = "opencode-go/deepseek-v4.1-flash"

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const at = args.indexOf(name)
  return at >= 0 ? args[at + 1] : fallback
}
const root = resolve(option("--root", join(tmpdir(), "openchamber-nsh-data-stand")))
const port = Number(option("--port", "4851"))
const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(process.env.OPENCHAMBER_NSH_SERVER_REPO ?? join(here, "..", "..", ".."))

if (!existsSync(join(repo, "node_modules"))) {
  console.error(`${repo} has no node_modules: set OPENCHAMBER_NSH_SERVER_REPO to a checkout that has them.`)
  process.exit(1)
}

const key = () => {
  if (process.env.OPENCHAMBER_NSH_STAND_KEY) return process.env.OPENCHAMBER_NSH_STAND_KEY
  const db = join(homedir(), ".local/share/opencode/opencode.db")
  const value = execFileSync("sqlite3", [db, "select value from credential where integration_id = 'opencode' and label = 'OpenCode Console' and active = 1 limit 1"], { encoding: "utf8" }).trim()
  const parsed = value ? JSON.parse(value) : null
  if (!parsed?.key) throw new Error("No OpenCode Console key in the OpenCode database; set OPENCHAMBER_NSH_STAND_KEY.")
  return parsed.key
}

const dirs = { home: join(root, "home"), data: join(root, "oc-data"), xdg: join(root, "xdg"), project: join(root, "project"), logs: join(root, "logs") }
for (const dir of Object.values(dirs)) mkdirSync(dir, { recursive: true })
if (!existsSync(join(dirs.project, ".git"))) {
  writeFileSync(join(dirs.project, "README.md"), "# NSH data stand\n\nA project for the NSH app's data gate.\n")
  execFileSync("git", ["init", "-q"], { cwd: dirs.project })
  execFileSync("git", ["-c", "user.name=stand", "-c", "user.email=stand@example.invalid", "add", "."], { cwd: dirs.project })
  execFileSync("git", ["-c", "user.name=stand", "-c", "user.email=stand@example.invalid", "commit", "-qm", "init"], { cwd: dirs.project })
}

const config = {
  model: MODEL,
  small_model: MODEL,
  autoupdate: false,
  share: "disabled",
  provider: { "opencode-go": { options: { apiKey: key() } } },
}
const env = {
  HOME: dirs.home,
  USER: process.env.USER ?? "",
  PATH: process.env.PATH ?? "",
  SHELL: "/bin/sh",
  TMPDIR: process.env.TMPDIR ?? "/tmp",
  LANG: process.env.LANG ?? "en_US.UTF-8",
  XDG_CONFIG_HOME: join(dirs.xdg, "config"),
  XDG_DATA_HOME: join(dirs.xdg, "share"),
  XDG_CACHE_HOME: join(dirs.xdg, "cache"),
  XDG_STATE_HOME: join(dirs.xdg, "state"),
  OPENCHAMBER_DATA_DIR: dirs.data,
  OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR: join(repo, "packages/electron/resources/opencode-server"),
  OPENCODE_CONFIG_CONTENT: JSON.stringify(config),
  OPENCODE_DISABLE_MODELS_FETCH: "1",
}
const loader = pathToFileURL(join(repo, "packages/web/scripts/register-server-sources.mjs")).href
const log = createWriteStream(join(dirs.logs, "server.log"))
const child = spawn(process.execPath, ["--import", loader, join(repo, "packages/web/bin/cli.js"), "serve", "--port", String(port), "--foreground"], {
  cwd: dirs.project,
  env,
  detached: true,
  stdio: ["ignore", "pipe", "pipe"],
})
child.stdout.pipe(log)
child.stderr.pipe(log)

const stop = () => {
  try { process.kill(-child.pid, "SIGTERM") } catch {}
  setTimeout(() => {
    try { process.kill(-child.pid, "SIGKILL") } catch {}
    process.exit(0)
  }, 3000).unref()
}
process.on("SIGINT", stop)
process.on("SIGTERM", stop)
child.on("exit", (code) => {
  console.log(`server exited (${code}); log: ${join(dirs.logs, "server.log")}`)
  process.exit(code ?? 1)
})

const url = `http://127.0.0.1:${port}`
const deadline = Date.now() + 120_000
while (Date.now() < deadline) {
  const ok = await fetch(`${url}/api/session?limit=1&directory=${encodeURIComponent(dirs.project)}`).then((r) => r.ok, () => false)
  if (ok) break
  await new Promise((r) => setTimeout(r, 500))
}
console.log(`OPENCHAMBER_NSH_SERVER=${url}`)
console.log(`OPENCHAMBER_NSH_PROJECT=${dirs.project}`)
console.log(`server pid ${child.pid}, log ${join(dirs.logs, "server.log")}`)
