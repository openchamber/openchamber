import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
const pause = (ms) => new Promise((done) => setTimeout(done, ms))
const ASK = "Print the verify banner in the shell.", STEPS = "agent-20tools-wait3000ms-300cps"

const api = async (state, method, path, body) => {
  const response = await fetch(`http://127.0.0.1:${state.server}/api/session${path}`, {
    method, headers: { "content-type": "application/json", "x-opencode-directory": encodeURIComponent(state.project) },
    ...(body && { body: JSON.stringify(body) }),
  })
  const text = await response.text()
  if (!response.ok) throw Error(`${method} ${path}: ${response.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text).data : undefined
}
const messages = async (state) => (await api(state, "GET", `/${state.turn}/message?limit=200`)).toSorted((a, b) => (a.id < b.id ? -1 : 1))
const model = (state, providerID, id) => api(state, "POST", `/${state.turn}/model`, { model: { providerID, id } })
const working = async (state) => state.turn in await api(state, "GET", "/active")
const ended = async (state) => { for (let i = 0; await working(state); i++) { if (i > 200) throw Error("the turn goes on"); await pause(150) } }
const send = async (state, text) => {
  const ends = async () => (await messages(state)).filter(({ type }) => type === "idle").length
  const before = await ends()
  await api(state, "POST", `/${state.turn}/prompt`, { text })
  for (let i = 0; await ends() === before; i++) { if (i > 200) throw Error(`No end of: ${text}`); await pause(150) }
  await ended(state)
}
const setup = async ({ state }, inSlow = false) => {
  const { fixtureCommand } = await import(join(process.env.LOOP_REPO, "scripts/perf/shell-command.mjs"))
  const slow = join(state.project, "slow")
  fixtureCommand({ output: "verify-watcher-12\n", hold: true }, state.project)
  fixtureCommand({ output: "verify-watcher-12\n", hold: true }, slow)
  mkdirSync(slow, { recursive: true })
  const { provider } = JSON.parse(readFileSync(join(state.project, "opencode.json"), "utf8"))
  writeFileSync(join(slow, "opencode.json"), JSON.stringify({ provider: { slow: { ...provider.anthropic, name: "Slow", models: { [STEPS]: { name: "Slow steps", tool_call: true } } } } }))
  state.turn = (await api(state, "POST", "", { title: "Turn end", location: { directory: inSlow ? slow : state.project }, model: { providerID: "anthropic", id: "claude-sonnet-5-5" } })).id
  await send(state, ASK)
}
const query = ({ state }) => `?session=${state.turn}`
const named = async (side) => (await side.texts()).filter(({ box, text }) => box.x > 600 && box.x < 1090 && box.y > 760 && /^(Slow|Claude)/.test(text.trim())).map(({ text }) => text.trim())

export const scenarios = [{ name: "the model changes from outside", setup: ({ state }) => setup({ state }, true), query,
  run: async (side, { state, note, shot, wait }) => {
    await side.waitText(ASK); await wait(5000)
    note("composer at first", await named(side))
    await model(state, "slow", STEPS); await wait(3000)
    note("composer after the change", await named(side)); await shot("changed")
    await side.open(state, query({ state })); await side.waitText(ASK); await wait(6000)
    note("composer after a reload", await named(side)); await shot("reloaded")
  } }]
