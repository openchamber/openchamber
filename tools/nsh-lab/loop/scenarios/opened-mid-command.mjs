// A chat opened in the middle of a command that prints nothing: its reply reads as working at once, and stops when the turn does.
import { mkdirSync } from "node:fs"
import { join } from "node:path"
const pause = (ms) => new Promise((done) => setTimeout(done, ms))
const HOLD = "Run the long verify watcher in the shell."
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
const setup = async ({ state }) => {
  const { fixtureCommand } = await import(join(process.env.LOOP_REPO, "scripts/perf/shell-command.mjs"))
  mkdirSync(join(state.project, ".git"), { recursive: true })
  fixtureCommand({ output: "verify-watcher-12\n", hold: true }, state.project)
  state.turn = (await api(state, "POST", "", { title: "Watcher", location: { directory: state.project }, model: { providerID: "anthropic", id: "claude-sonnet-5-5" } })).id
}
export const scenarios = [{ name: "opened while a command runs", setup, run: async (side, { state, note, shot, wait }) => {
  const shows = async (text) => (await side.texts()).some((item) => item.text.trim() === text)
  await api(state, "POST", `/${state.turn}/prompt`, { text: HOLD })
  await until(async () => await running(state) === 1, "a running command"); await wait(1500)
  await side.open(state, `?session=${state.turn}`); await side.waitText("Shell"); await wait(4000)
  note("Working…", await shows("Working…")); note("Ran 1 command", await shows("Ran 1 command")); await shot("working")
  await api(state, "POST", `/${state.turn}/interrupt`, {})
  await until(async () => !await working(state), "the end of the turn"); await wait(3000)
  note("Working… after the end", await shows("Working…")); await shot("ended")
} }]
