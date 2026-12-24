// The scenario behind `loop probe`: it waits for steps on a socket beside its app's server, does each and says what is on the screen then.
// play.mjs plays it like any other, both apps at once: so nothing here or in what it imports may name recorded movement. `again` ends one scenario of this file and begins the next, on fresh chats and a fresh page.
import { existsSync, readFileSync, renameSync, rmSync } from "node:fs"
import { createServer } from "node:net"
import { join } from "node:path"
import process from "node:process"
import { createInterface } from "node:readline"

const options = JSON.parse(readFileSync(join(process.env.LOOP_WORK, "probe/session.json"), "utf8")).options
const { setup, query, ...given } = options
const Code = Object.getPrototypeOf(async () => undefined).constructor
/** `source` as the body of an async function with these names in it. */
const made = (source, names) => {
  const own = new Code(...Object.keys(names), source)
  return () => own(...Object.values(names))
}
// A step that finds nothing shall say so soon. What is found within this time is also found within the usual 20 s of the saved file.
const PATIENCE = 6000
const FOCUS = `(() => { let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement; return !a || a === document.body ? "nothing" : [a.getAttribute("role") ?? a.tagName.toLowerCase(), a.getAttribute("aria-label") ?? a.getAttribute("placeholder") ?? (a.textContent ?? "").replace(/\\s+/g, " ").trim().slice(0, 60)].join(" ").trim() })()`

const run = async (side, tools) => {
  for (const name of ["wait", "waitText", "point"]) {
    const usual = side[name].bind(side)
    side[name] = (spec, more = {}) => usual(spec, { timeoutMs: PATIENCE, ...more })
  }
  let seen = 0
  const step = async (source) => {
    const notes = [], from = Date.now()
    let error, wanted
    try {
      await made(source, { side, ...tools, note: (key, value) => { notes.push([key, JSON.stringify(value) ?? null]); return value } })()
    } catch (failure) { error = String(failure.message).slice(0, 500); wanted = failure.wanted }
    await side.still().catch(() => undefined)
    const problems = [...side.exceptions, ...side.errors]
    const fresh = problems.slice(seen > problems.length ? 0 : seen)
    seen = problems.length
    return { notes, error, page: [...new Set(fresh)].slice(0, 6), here: await side.here(wanted).catch(() => null), focus: await side.evaluate(FOCUS).catch(() => null), ms: Date.now() - from }
  }
  const begin = await step("await side.still({ quiet: 1500, limit: 15_000 })")
  await new Promise((done) => {
    const path = "probe.sock", hidden = "probe.part"
    process.chdir(process.env.LOOP_STAND) // The path of a socket may have 107 letters.
    for (const old of [path, hidden]) if (existsSync(old)) rmSync(old)
    const server = createServer((client) => {
      client.on("error", () => undefined)
      createInterface({ input: client }).on("line", async (line) => {
        const task = JSON.parse(line)
        if (task.again) {
          server.close()
          rmSync(path, { force: true })
          client.end("{}\n", done)
          return
        }
        client.end(`${JSON.stringify(task.code === undefined ? begin : await step(task.code))}\n`)
      })
    })
    server.listen(hidden, () => renameSync(hidden, path))
  })
}

// More than anybody starts over within one session.
export const scenarios = Array.from({ length: 300 }, (_, number) => ({
  ...given, name: `probe ${number + 1}`, run,
  ...(setup && { setup: (names) => made(setup, names)() }),
  ...(query && { query: () => query }),
}))
