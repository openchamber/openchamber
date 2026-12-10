import { spawn, execFileSync, type ChildProcess } from "node:child_process"
import { mkdirSync, writeFileSync, createWriteStream, existsSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { projectMessages } from "../../../../ui/src/lib/opencode/projection"
import { syncEventSessionID, translateWireEvent, type SyncEvent } from "../../../../ui/src/lib/opencode/events"
import { fixtureProviderConfig, AGENT_READ_FILES, agentReadFileContent } from "../../../../../scripts/perf/fixture-provider.mjs"
import { DESIGN_PROJECT_FILES, DESIGN_SESSIONS } from "../../../../../scripts/perf/fixture-conversations.mjs"

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..")
const args = process.argv.slice(2)
const option = (name: string, fallback: string) => {
  const at = args.indexOf(name)
  return at >= 0 ? args[at + 1] : fallback
}
const out = resolve(option("--out", join(process.env.BENCH_ROOT ?? process.cwd(), "recording")))
const turns = Number(option("--turns", "100"))
const fixturePort = Number(option("--fixture-port", "54981"))
const serverPort = Number(option("--port", "54982"))
const SEED_MODELS = ["agent-20tools-20000cps", "stream-20000cps", "code-20000cps", "unicode-20000cps"]
const STREAM_MODEL = "agent-20tools-300cps"
const STREAM_PROMPT = "Explain the next part in depth."

if (existsSync(out)) throw new Error(`Choose a fresh recording directory: ${out}`)
const work = join(out, "upstream")
const home = join(work, "home")
const project = join(work, "project")
mkdirSync(home, { recursive: true })
mkdirSync(project, { recursive: true })
execFileSync("git", ["init", "-q"], { cwd: project })
for (const [file, content] of [
  ...AGENT_READ_FILES.map((file: string) => [file, agentReadFileContent(file)]),
  ...Object.entries(DESIGN_PROJECT_FILES),
]) {
  mkdirSync(dirname(join(project, file)), { recursive: true })
  writeFileSync(join(project, file), content)
}
execFileSync("git", ["add", "-A"], { cwd: project })
execFileSync("git", ["-c", "user.email=fixture@example.com", "-c", "user.name=fixture", "commit", "-qm", "fixture"], { cwd: project })

const children: ChildProcess[] = []
const stopAll = () => {
  for (const child of children) {
    try { process.kill(-child.pid!, "SIGTERM") } catch {}
  }
}
let succeeded = false
process.on("exit", () => {
  stopAll()
  if (!succeeded) console.error(`logs kept in ${work}`)
})
process.on("SIGINT", () => process.exit(130))
process.on("SIGTERM", () => process.exit(143))

const start = (command: string, argv: string[], env: Record<string, string>, log: string) => {
  const child = spawn(command, argv, { cwd: project, env, detached: true, stdio: ["ignore", "pipe", "pipe"] })
  const sink = createWriteStream(join(work, log))
  child.stdout!.pipe(sink)
  child.stderr!.pipe(sink)
  children.push(child)
  return child
}

const baseEnv = {
  HOME: home,
  USER: process.env.USER ?? "",
  PATH: process.env.PATH ?? "",
  SHELL: "/bin/zsh",
  TMPDIR: work,
  LANG: "en_US.UTF-8",
  XDG_CONFIG_HOME: join(home, ".config"),
  XDG_DATA_HOME: join(home, ".local/share"),
  XDG_STATE_HOME: join(home, ".local/state"),
  XDG_CACHE_HOME: join(home, ".cache"),
}
start("node", [join(repo, "scripts/perf/fixture-provider.mjs"), String(fixturePort)], baseEnv, "fixture.log")
const config = { ...fixtureProviderConfig(fixturePort), model: "perf/stream-300cps", small_model: "perf/stream-1200cps", autoupdate: false, share: "disabled" }
const password = crypto.randomUUID()
const opencode = process.env.BENCH_OPENCODE_BIN ?? "opencode"
start(opencode, ["serve", "--port", String(serverPort), "--hostname", "127.0.0.1"], { ...baseEnv, OPENCODE_SERVER_PASSWORD: password, OPENCODE_CONFIG_CONTENT: JSON.stringify(config) }, "opencode.log")

const base = `http://127.0.0.1:${serverPort}`
const headers = {
  "content-type": "application/json",
  "x-opencode-directory": encodeURIComponent(project),
  authorization: `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}`,
}
type Json = string | number | boolean | null | Json[] | { [key: string]: Json }
const api = async (method: string, path: string, body?: Json) => {
  const response = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await response.text()
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text.slice(0, 400)}`)
  return text ? JSON.parse(text) : null
}

const until = async (what: string, check: () => Promise<boolean>, ms = 60_000) => {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    if (await check().catch(() => false)) return
    await Bun.sleep(250)
  }
  throw new Error(`timed out waiting for ${what}; logs in ${work}`)
}
await until("OpenCode", async () => (await fetch(`${base}/api/session`, { headers })).ok)
await until("the fixture models", async () => {
  const models = await api("GET", "/api/model")
  return JSON.stringify(models).includes("agent-20tools-300cps")
})

const session = (await api("POST", "/api/session", { title: `perf: long agent ${turns}`, location: { directory: project } })).data
const sessionID: string = session.id
const ask = async (text: string, model: string) => {
  await api("POST", `/api/session/${sessionID}/model`, { model: { providerID: "perf", id: model } })
  await api("POST", `/api/session/${sessionID}/prompt`, { text })
}
const settle = () => api("POST", `/api/experimental/session/${sessionID}/wait`)

const startedAt = Date.now()
for (let turn = 1; turn <= turns; turn += 1) {
  await ask(`Turn ${turn}: explain the next part.`, SEED_MODELS[(turn - 1) % SEED_MODELS.length])
  await settle()
  if (turn % 10 === 0) console.error(`${turn}/${turns} turns (${Math.round((Date.now() - startedAt) / 1000)} s)`)
}
const work_ = DESIGN_SESSIONS.find((entry: { key: string }) => entry.key === "main")
for (const scripted of work_.turns) {
  await ask(scripted.prompt, "stream-20000cps")
  await settle()
}

const readAll = async () => {
  const items: Parameters<typeof projectMessages>[0][number][] = []
  let cursor: string | undefined
  for (;;) {
    const page = await api("GET", `/api/session/${sessionID}/message?limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : "&order=asc"}`)
    items.push(...page.data)
    if (!page.cursor?.next || page.data.length === 0) break
    cursor = page.cursor.next
  }
  writeFileSync(join(out, "history-wire.json"), JSON.stringify(items));
  return projectMessages(items, sessionID).map(({ message, parts }) => ({ info: message, parts }))
}
const history = await readAll()
const files = execFileSync("find", [home, "-name", "opencode.db"]).toString().trim().split("\n");
if (files.length !== 1 || !files[0]) throw new Error("Expected one isolated OpenCode database");
execFileSync("sqlite3", [files[0], `.backup '${join(out, "baseline.db")}'`]);
writeFileSync(join(out, "upstream.json"), JSON.stringify({ home, project, config, database: files[0] }));

const controller = new AbortController()
const events = await fetch(`${base}/api/event`, { headers, signal: controller.signal })
if (!events.ok || !events.body) throw new Error(`event stream: ${events.status}`)
const recorded: Array<{ t: number; event: SyncEvent }> = []
const raw: Array<{t: number; wire: unknown}> = [];
let promptAt = 0
const pump = (async () => {
  const decoder = new TextDecoder()
  let buffer = ""
  const reader = events.body!.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let split: number
      while ((split = buffer.indexOf("\n\n")) >= 0) {
        const frame = buffer.slice(0, split)
        buffer = buffer.slice(split + 2)
        const data = frame.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart()).join("\n")
        if (!data || !promptAt) continue
        const t = Date.now() - promptAt
        const wire = JSON.parse(data);
        const events = translateWireEvent(wire);
        if (events.some((event) => syncEventSessionID(event) === sessionID)) raw.push({ t, wire });
        for (const event of events) {
          if (syncEventSessionID(event) === sessionID) recorded.push({ t, event })
        }
      }
    }
  } catch (error) {
    if (!controller.signal.aborted) throw error
  }
})()
await Bun.sleep(300)
promptAt = Date.now()
await ask(STREAM_PROMPT, STREAM_MODEL)
await settle()
await Bun.sleep(500)
controller.abort()
await pump

mkdirSync(out, { recursive: true })
const parts = history.reduce((sum, message) => sum + message.parts.length, 0)
writeFileSync(join(out, "session.json"), JSON.stringify({ session: { id: sessionID, title: session.title, directory: project }, messages: history }))
writeFileSync(join(out, "stream-wire.json"), JSON.stringify(raw));
writeFileSync(join(out, "stream.jsonl"), recorded.map((entry) => JSON.stringify(entry)).join("\n") + "\n")
const deltas = recorded.filter((entry) => entry.event.type === "message.part.delta")
const meta = {
  recordedAt: new Date().toISOString(),
  opencode: execFileSync(opencode, ["--version"]).toString().trim(),
  turns,
  seedModels: SEED_MODELS,
  scriptedTurns: work_.turns.length,
  messages: history.length,
  parts,
  streamModel: `perf/${STREAM_MODEL}`,
  streamEvents: recorded.length,
  streamDeltas: deltas.length,
  streamCharacters: deltas.reduce((sum, entry) => sum + (entry.event.type === "message.part.delta" ? entry.event.properties.delta.length : 0), 0),
  streamSeconds: recorded.length ? recorded[recorded.length - 1].t / 1000 : 0,
}
writeFileSync(join(out, "meta.json"), JSON.stringify(meta, null, 2))
console.log(JSON.stringify(meta, null, 2))
succeeded = true
process.exit(0)
