import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
const pause = (ms) => new Promise((done) => setTimeout(done, ms))
const ASK = "Check permission feedback on a guarded read."
const api = async (state, method, path, body) => {
  const response = await fetch(`http://127.0.0.1:${state.server}/api/session${path}`, {
    method, headers: { "content-type": "application/json", "x-opencode-directory": encodeURIComponent(state.project) },
    ...(body && { body: JSON.stringify(body) }),
  })
  const text = await response.text()
  if (!response.ok) throw Error(`${method} ${path}: ${response.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text).data : undefined
}
const HOLD = "Run the long verify watcher in the shell."
const session = async (state, title, parentID) => (await api(state, "POST", "", { title, parentID, location: { directory: state.project }, model: { providerID: "anthropic", id: "claude-sonnet-5-5" } })).id
const working = async (state) => state.turn in await api(state, "GET", "/active")
const setup = async ({ state }) => {
  const file = join(state.project, "opencode.json")
  const config = JSON.parse(readFileSync(file, "utf8"))
  writeFileSync(file, JSON.stringify({ ...config, permission: { "*": "allow", read: { "*": "allow", "*.secret": "ask" } } }))
  writeFileSync(join(state.project, "notes.secret"), "hush\n")
  await fetch(`http://127.0.0.1:${state.server}/api/config/reload`, { method: "POST", headers: { "x-opencode-directory": encodeURIComponent(state.project) } })
  const { fixtureCommand } = await import(join(process.env.LOOP_REPO, "scripts/perf/shell-command.mjs"))
  fixtureCommand({ output: "verify-watcher-12\n", hold: true }, state.project)
  state.turn = await session(state, "Permission wait")
  state.child = await session(state, "Permission wait child", state.turn)
}
const rows = async (side) => {
  const lines = (await side.texts()).filter(({ box, text }) => box.x > 280 && box.x < 1090 && box.y > 60 && text?.trim())
    .toSorted((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)
  const ends = [lines.findIndex(({ text }) => text === "Permission required"), lines.findIndex(({ box }) => box.y > 715)].filter((at) => at >= 0)
  return lines.slice(0, Math.min(...ends)).map(({ text }) => text.trim()).filter((text) => !/^(·|Stop|[\d.]+s)$|\.git\/verify-commands\//.test(text))
}

const FIELD = { react: { sel: ".cm-content" }, nsh: { sel: "textarea, [data-testid=composer-input], [role=textbox][contenteditable], [contenteditable=plaintext-only]" } }
const QUESTION = "Ask me which retry policy to use."
// The turn that starts with this prompt, down to the message field. The side chat lies over the main chat's own rows.
const turnRows = async (side, prompt, end) => {
  const lines = (await side.texts()).filter(({ box, text }) => box.x > 280 && box.x < 1090 && box.y > 60 && box.y < 725 && text?.trim())
    .toSorted((a, b) => a.box.y - b.box.y || a.box.x - b.box.x).map(({ text }) => text.trim())
  const from = lines.lastIndexOf(prompt), to = end ? lines.indexOf(end, from) : -1
  if (from < 0) throw Error(`not shown: ${prompt}`)
  return lines.slice(from, to < 0 ? undefined : to).filter((text) => !/^(·|Stop|[\d.]+s)$/.test(text))
}

const query = ({ state }) => `?session=${state.turn}`
const ended = async (state) => { for (let i = 0; await working(state); i++) { if (i > 100) throw Error("the turn goes on"); await pause(150) } }

export const scenarios = [
  { name: "permission-wait", setup, query, run: async (side, { state, note, shot, wait }) => {
    await wait(1500)
    await api(state, "POST", `/${state.turn}/prompt`, { text: ASK })
    await side.waitText("Permission required"); await wait(2500)
    if (!await working(state)) throw Error("no permission held the turn")
    note("rows while a permission waits", await rows(side)); await shot("waiting")
    await side.click({ text: "Allow once" }); await ended(state); await wait(3000)
    note("rows after the answer", await rows(side)); await shot("answered")
  } },
  { name: "permission-wait-reload", setup, query, run: async (side, { state, note, shot, wait }) => {
    await wait(1500)
    await api(state, "POST", `/${state.turn}/prompt`, { text: ASK })
    await side.waitText("Permission required"); await wait(1000)
    await side.open(state, query({ state })); await side.waitText("Permission required"); await wait(3000)
    if (!await working(state)) throw Error("no permission held the turn")
    note("rows after a reload", await rows(side)); await shot("reloaded")
    await api(state, "POST", `/${state.turn}/interrupt`, {}); await ended(state)
  } },
  { name: "permission-wait-subagent", setup, query, run: async (side, { state, note, shot, wait }) => {
    await wait(1500)
    await api(state, "POST", `/${state.turn}/prompt`, { text: HOLD })
    await side.waitText("Starting the watcher."); await wait(2500)
    note("rows while a command runs", await rows(side)); await shot("command")
    await api(state, "POST", `/${state.child}/prompt`, { text: ASK })
    await side.waitText("Permission required"); await wait(2500)
    note("rows while a subagent's permission waits", await rows(side)); await shot("subagent")
    await side.click({ text: "Allow once" }); await wait(4000)
    if (!await working(state)) throw Error("the command did not hold the turn")
    note("rows once it is answered", await rows(side)); await shot("subagent-answered")
    await api(state, "POST", `/${state.turn}/interrupt`, {}); await ended(state)
  } },
  { name: "permission-wait-side-chat", setup, run: async (side, { note, shot, wait, kind }) => {
    const field = FIELD[kind === "react" ? "react" : "nsh"]
    await side.waitText("пауза між повторами", { timeoutMs: 30_000 }); await wait(4000)
    const at = (await side.find(field)).at(-1)
    await side.click({ x: at.x + 60, y: at.y + 10 }); await wait(300)
    await side.type("/btw "); await side.paste(ASK); await wait(300); await side.press("Enter")
    await side.waitText("Permission required", { timeoutMs: 40_000 }); await wait(3000)
    note("side chat while a permission waits", await turnRows(side, ASK, "Permission required")); await shot("side")
    await side.click({ text: "Allow once" }); await wait(6000)
    note("side chat after the answer", await turnRows(side, ASK)); await shot("side-answered")
  } },
  { name: "question-wait", setup, query, run: async (side, { state, note, shot, wait }) => {
    await wait(1500)
    await api(state, "POST", `/${state.turn}/prompt`, { text: QUESTION })
    await side.waitText("Dismiss"); await wait(2500)
    if (!await working(state)) throw Error("no question held the turn")
    note("rows while a question waits", await turnRows(side, QUESTION)); await shot("asked")
    await side.click({ text: "Dismiss" }); await wait(4000)
    note("rows once it is dismissed", await turnRows(side, QUESTION)); await shot("dismissed")
  } },
]
