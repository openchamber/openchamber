// A workflow run started in another window: the open Workflows panel follows it, also after the connection came back.
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const at = (state, path) => `http://127.0.0.1:${state.server}${path}`
const send = (state, path, method, body) => fetch(at(state, path), { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
const save = (state, name) => {
  const folder = join(state.project, ".openchamber/workflows")
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, `${name}.js`), `export const meta = { name: '${name}', description: 'Lab run', phases: ['Ask'] }\nphase('Ask')\nreturn await ask('Go on?', { choices: ['Yes', 'No'] })\n`)
}
const start = async (state, name) => (await send(state, "/api/openchamber/workflows/start", "POST", { directory: state.project, name })).status
const stopRuns = async (state) => {
  const { runs } = await (await fetch(at(state, `/api/openchamber/workflows?directory=${encodeURIComponent(state.project)}`))).json()
  return Promise.all(runs.map(async ({ id }) => (await send(state, `/api/openchamber/workflows/${id}/stop`, "POST", {})).status))
}
// The question itself also shows in a toast; its form is only in the panel.
const form = async (side) => (await side.find({ text: "Send answer" })).length > 0
const becomes = async (side, wait, open) => {
  for (let tries = 0; tries < 30; tries += 1) {
    if (await form(side) === open) return true
    await wait(500)
  }
  return false
}

export const scenarios = [{
  name: "workflow runs from another window",
  expectedConsole: (message) => /stream failed|Failed to (load|fetch)|transport failure|couldn't reach the server|network error/.test(message),
  setup: async ({ state }) => { await send(state, "/api/config/settings", "PUT", { agentWorkflowToolEnabled: true }) },
  run: async (side, { state, net, note, shot, wait }) => {
    await side.waitText("виправ у retry.ts")
    await wait(6000)
    await side.click({ label: "Workflows" })
    await wait(1500)
    save(state, "lab-live")
    note("started", await start(state, "lab-live"))
    note("question arrives live", await becomes(side, wait, true))
    await shot("live")
    await net.cut(3)
    note("stopped while away", await stopRuns(state))
    note("question goes after reconnect", await becomes(side, wait, false))
    await shot("after reconnect")
  },
}]
