// The checkout's own server with made-up sessions, and one address per app in front of it.
//   node pages.mjs seed           only make the sessions, for the sealed tip
//   node pages.mjs '{"ports":{...},"sites":{"nsh":DIR,"tip":DIR},"out":FILE}'
// A page of `loop show` has one of these for all apps, a pair one for each app it plays.
// React is what the server itself serves. /api, /auth and /health go to the server from every address.
import { spawn } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import process from "node:process"
import { serve } from "./proxy.mjs"

const REPO = process.env.LOOP_REPO, asked = process.argv[2] === "seed" ? {} : JSON.parse(process.argv[2])
let child, stopping = false
for (const name of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(name, () => { stopping = true; child.kill("SIGTERM") })

/** Whether the server that the base compiled is still this place's own. It starts with two processor seconds less than the TypeScript
 *  files. Asked at each start: the author can edit the server while a session of steps holds these pages. */
const compiled = () => {
  const read = (name) => JSON.parse(readFileSync(join(process.env.LOOP_WORK, name), "utf8"))
  try { return !read("state.json").shell && !read("changes.json").some((path) => asked.server.some((part) => path.startsWith(part))) } catch { return false }
}

/** shots.mjs asks the system for free ports and opens them a second or more later. Another program can get one in between. */
const portTaken = (text) => [text, ...[...text.matchAll(/see (\S+\.log)/g)].map(([, log]) => { try { return readFileSync(log, "utf8") } catch { return "" } })]
  .some((said) => /EADDRINUSE|already in use|already running on port/.test(said))

/** A server on the seeded chats and project, as they were before anyone used them. */
const start = (tries = 3) => new Promise((done) => {
  const own = child = spawn("node", ["scripts/design/shots.mjs", "--hold-only"], { cwd: REPO, env: { ...process.env, SHOTS_BUILT_SERVER: compiled() ? "1" : "" }, stdio: ["ignore", "pipe", "pipe"] })
  let text = "", said = "", up = false
  own.on("exit", (code) => { if (stopping || up && !own.replaced) process.exit(stopping ? 0 : code ?? 1) })
  own.on("close", (code) => { // Its last words are read by now.
    if (stopping) process.exit(0)
    if (up || own.replaced) return
    if (tries === 1 || !portTaken(said)) process.exit(code ?? 1)
    console.error("Another program took a port of this server first, so it starts again on others")
    done(start(tries - 1))
  })
  own.stderr.setEncoding("utf8").on("data", (chunk) => {
    process.stderr.write(chunk)
    if (!up) said = (said + chunk).slice(-20000)
  })
  own.stdout.setEncoding("utf8").on("data", (chunk) => {
    process.stdout.write(chunk)
    text += chunk
    const found = text.match(/holding: server http:\/\/127\.0\.0\.1:(\d+), sessions (\{.*\})\n/)
    if (found) up = true
    if (found) done({ server: Number(found[1]), sessions: JSON.parse(found[2]) })
  })
})
const stop = () => new Promise((done) => { child.replaced = true; child.once("exit", done); child.kill("SIGTERM") })

let ready = await start()
if (process.argv[2] === "seed") {
  stopping = true
  child.kill("SIGTERM")
} else {
  const { ports, sites, out } = asked
  const tell = () => writeFileSync(out, JSON.stringify({ ...ready, pid: process.pid }))
  const reset = async () => { await stop(); ready = await start(); tell() }
  for (const [side, port] of Object.entries(ports)) await serve({ port, server: () => ready.server, site: sites[side], reset, prepacked: asked.prepacked })
  tell()
}
