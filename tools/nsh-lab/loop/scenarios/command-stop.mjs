import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
const pause = (ms) => new Promise((done) => setTimeout(done, ms))
const HOLD = "Run the long verify watcher in the shell.", BEHIND = "Run the verify watcher in the background."
const api = async (state, method, path, body) => {
  const response = await fetch(`http://127.0.0.1:${state.server}/api/session${path}`, {
    method, headers: { "content-type": "application/json", "x-opencode-directory": encodeURIComponent(state.project) },
    ...(body && { body: JSON.stringify(body) }),
  })
  const text = await response.text()
  if (!response.ok) throw Error(`${method} ${path}: ${response.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text).data : undefined
}
const working = async (state) => state.turn in await api(state, "GET", "/active")
const running = async (state) => {
  const response = await fetch(`http://127.0.0.1:${state.server}/api/shell`, { headers: { "x-opencode-directory": encodeURIComponent(state.project) } })
  if (!response.ok) throw Error(`shells: ${response.status}`)
  return (await response.json()).data.filter(({ status }) => status === "running").length
}
const until = async (met, what) => { for (let i = 0; !await met(); i++) { if (i > 200) throw Error(`never: ${what}`); await pause(150) } }
const setup = (change) => async ({ state }) => {
  const { fixtureCommand } = await import(join(process.env.LOOP_REPO, "scripts/perf/shell-command.mjs"))
  mkdirSync(join(state.project, ".git"), { recursive: true })
  for (const output of ["verify-watcher-12\n", "verify-background-25\n"]) fixtureCommand({ output, hold: true }, state.project)
  const commands = join(state.project, ".git/verify-commands")
  if (change) for (const name of readdirSync(commands)) {
    const source = readFileSync(join(commands, name), "utf8")
    if (source.includes("verify-background-25")) writeFileSync(join(commands, name), source.replace("setInterval(() => {}, 1000)", change))
  }
  state.turn = (await api(state, "POST", "", { title: "Watcher", location: { directory: state.project }, model: { providerID: "anthropic", id: "claude-sonnet-5-5" } })).id
}
const query = ({ state }) => `?session=${state.turn}`

const row = (side) => side.evaluate(`(() => {
  const texts = []
  const walk = (node) => { for (const e of node.querySelectorAll("*")) {
    if (e.shadowRoot) walk(e.shadowRoot)
    const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim(), b = e.getBoundingClientRect()
    if (own && b.width && b.x > 280) texts.push({ own, x: b.x, y: b.y + b.height / 2, color: getComputedStyle(e).color })
  } }
  walk(document)
  const title = texts.find(({ own }) => own === "Shell")
  if (!title) return null
  return texts.filter(({ y }) => Math.abs(y - title.y) < 12).sort((a, b) => a.x - b.x)
    .filter(({ own }) => /^(Shell|Stop|stopped|in background)$/.test(own)).map(({ own, color }) => own + " " + color)
})()`)
const lastedSeconds = (side) => side.evaluate(`(() => {
  let found = null
  const walk = (node) => { for (const e of node.querySelectorAll("*")) {
    if (e.shadowRoot) walk(e.shadowRoot)
    const b = e.getBoundingClientRect(), own = e.children.length ? "" : e.textContent.trim()
    if (b.width && b.x > 280 && b.x < 420 && /^\\d+(\\.\\d+)?s$/.test(own)) found ??= parseFloat(own)
  } }
  walk(document)
  return found
})()`)
const open = async (side, wait) => { await side.click({ text: "Shell" }); await wait(1500) }
const printed = async (side) => {
  const read = async () => {
    const shown = (await side.texts()).map(({ text }) => text.trim()).join(" ").replace(/\s+/g, " ")
    return ["verify-watcher-12", "verify-background-25", "Stopped by you.", "exited (3)", "Exit code: 3"].filter((text) => shown.includes(text))
  }
  for (let i = 0; i < 40 && !(await read()).length; i++) await pause(150)
  return read()
}
const reload = async (side, state, wait) => { await side.open(state, query({ state })); await side.waitText("Shell"); await wait(5000) }

const stopped = (name, prompt, inTurn) => ({ name, setup: setup(), query, run: async (side, { state, note, shot, wait }) => {
  await wait(2000)
  await api(state, "POST", `/${state.turn}/prompt`, { text: prompt })
  await until(async () => await running(state) === 1, "a running command")
  if (!inTurn) await until(async () => !await working(state), "the end of the turn")
  await side.waitText("Shell")
  await until(async () => (await side.find({ label: "Stop command" })).some(({ w }) => w > 0), "Stop on the row"); await wait(1000)
  note("while it runs", await row(side))
  await open(side, wait)
  note("printed so far", await printed(side)); await shot("running")
  await open(side, wait)
  await side.click({ label: "Stop command" })
  await until(async () => await running(state) === 0, "the end of the command"); await wait(1500)
  if (inTurn) await api(state, "POST", `/${state.turn}/interrupt`, {})
  await until(async () => !await working(state), "the end of the turn"); await wait(3000)
  note("after Stop", await row(side))
  note("counts the time until the stop", await lastedSeconds(side) > 2)
  await open(side, wait)
  note("opened after Stop", await printed(side)); await shot("stopped")
  await reload(side, state, wait)
  note("after a reload", await row(side)); await shot("reloaded")
} })

export const scenarios = [
  stopped("stop-foreground", HOLD, true),
  stopped("stop-background", BEHIND, false),
  { name: "turn-stopped", setup: setup(), query, run: async (side, { state, note, shot, wait }) => {
    await wait(2000)
    await api(state, "POST", `/${state.turn}/prompt`, { text: HOLD })
    await until(async () => await running(state) === 1, "a running command")
    await side.waitText("Shell"); await wait(2000)
    await api(state, "POST", `/${state.turn}/interrupt`, {})
    await until(async () => !await working(state), "the end of the turn"); await wait(3000)
    note("after the turn was stopped", await row(side))
    await open(side, wait)
    note("opened", await printed(side)); await shot("stopped")
    await reload(side, state, wait)
    note("after a reload", await row(side)); await shot("reloaded")
  } },
  { name: "failed", setup: setup("setTimeout(() => process.exit(3), 4000)"), query, run: async (side, { state, note, shot, wait }) => {
    await wait(2000)
    await api(state, "POST", `/${state.turn}/prompt`, { text: BEHIND })
    await until(async () => await running(state) === 1, "a running command")
    await until(async () => await running(state) === 0, "the failure"); await wait(5000)
    note("after it failed", await row(side))
    await open(side, wait)
    note("opened", await printed(side)); await shot("failed")
    await reload(side, state, wait)
    note("after a reload", await row(side)); await shot("reloaded")
  } },
]
