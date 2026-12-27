import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const ASK = "Check permission feedback on a guarded read."
const QUESTION = "Ask me which retry policy to use."
const FIELD = { react: { sel: ".cm-content" }, nsh: { sel: "textarea, [data-testid=composer-input], [role=textbox][contenteditable], [contenteditable=plaintext-only]" } }

const api = async (state, method, path, body) => {
  const response = await fetch(`http://127.0.0.1:${state.server}${path}`, {
    method, headers: { "content-type": "application/json", "x-opencode-directory": encodeURIComponent(state.project) },
    ...(body && { body: JSON.stringify(body) }),
  })
  const text = await response.text()
  if (!response.ok) throw Error(`${method} ${path}: ${response.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text).data : undefined
}
const setup = async ({ state }) => {
  const file = join(state.project, "opencode.json")
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), permission: { "*": "allow", read: { "*": "allow", "*.secret": "ask" } } }))
  writeFileSync(join(state.project, "notes.secret"), "hush\n")
  await api(state, "POST", "/api/config/reload", {})
  state.turn = (await api(state, "POST", "/api/session", { title: "Side chat permission", location: { directory: state.project }, model: { providerID: "anthropic", id: "claude-sonnet-5-5" } })).id
}
const query = ({ state }) => `?session=${state.turn}`

const inChat = ({ box }) => box.x > 280 && box.x < 1090 && box.y > 60
const texts = async (side) => (await side.texts()).filter((item) => inChat(item) && item.text?.trim()).toSorted((a, b) => a.box.y - b.box.y || a.box.x - b.box.x).map(({ text }) => text.trim())
const card = async (side) => (await side.texts()).filter((item) => inChat(item) && /^(Allow once|Always allow|Deny)$|Alt \+/.test(item.text?.trim() ?? ""))
  .toSorted((a, b) => a.box.x - b.box.x).map(({ text }) => text.trim())
const button = async (side) => (await side.controls()).filter((item) => inChat(item) && /^(Send message|Queue message|Stop generating)/.test(item.label ?? "")).map(({ label }) => label)
const until = async (wait, what, check) => {
  for (const end = Date.now() + 30_000; !(await check()); await wait(200)) if (Date.now() > end) throw Error(`never: ${what}`)
}
const cards = async (side) => (await texts(side)).filter((text) => text === "Permission required").length
const pending = async (state) => (await api(state, "GET", `/api/session/${state.turn}/permission`)).length
const focus = async (side, kind) => {
  const at = (await side.find(FIELD[kind === "react" ? "react" : "nsh"])).at(-1)
  await side.click({ x: at.x + 60, y: at.y + 10 })
}
const askAside = async (side, { kind, wait }, text) => {
  await wait(4000); await focus(side, kind); await wait(300)
  await side.paste(`/btw ${text}`); await wait(500); await side.press("Enter")
  await wait(8000)
  const unsent = await side.count({ text: "Ask your question" }) > 0
  if (unsent) { console.log(`${kind}: the side chat did not start, sent again`); await focus(side, kind); await side.press("Enter") }
}
const reads = async (side, note, when) => {
  note(`${when}: button`, await button(side))
  note(`${when}: card`, await card(side))
}
const start = async (side, tools) => {
  await side.waitText("пауза між повторами", { timeoutMs: 30_000 })
  await askAside(side, tools, ASK)
  await side.waitText("Permission required", { timeoutMs: 40_000 }); await tools.wait(2000)
  await reads(side, tools.note, "waiting"); await tools.shot("waiting")
}
const byKeys = (name, key, modifiers) => ({ name, setup, run: async (side, tools) => {
  const { note, shot, wait, net, kind } = tools
  await start(side, tools)
  await focus(side, kind)
  await side.press(key, modifiers)
  await until(wait, "the side card left", async () => await cards(side) === 0); await wait(4000)
  note("replies", (await net.log()).filter(([, method, path]) => method === "POST" && /permission.*reply/.test(path)).length)
  note("answered: chat", (await texts(side)).filter((text) => /Guarded read|rejected|declined/i.test(text)))
  note("answered: button", await button(side)); await shot("answered")
} })

export const scenarios = [
  byKeys("side-permission-allow", "Enter", ["alt"]),
  byKeys("side-permission-deny", "Backspace", ["alt"]),
  { name: "side-and-main-permission", setup, query, run: async (side, tools) => {
    const { state, note, shot, wait, kind } = tools
    await wait(1500)
    await api(state, "POST", `/api/session/${state.turn}/prompt`, { text: ASK })
    await side.waitText("Permission required"); await wait(1500)
    await askAside(side, tools, ASK)
    await until(wait, "the side chat's own card", async () => (await texts(side)).filter((text) => text === ASK).length > 0 && await side.count({ label: "Collapse the btw panel" }) > 0 && await cards(side) === 1)
    await wait(2000)
    await reads(side, note, "both wait"); await shot("both")
    await focus(side, kind); await side.press("Backspace", ["alt"])
    await until(wait, "the side card left", async () => await cards(side) === 0); await wait(2000)
    note("the main chat still waits", await pending(state)); await shot("side-answered")
    await side.click({ label: "Collapse the btw panel" })
    await side.waitText("Permission required"); await wait(1000)
    await reads(side, note, "collapsed"); await shot("collapsed")
    await side.press("Enter", ["alt"])
    await until(wait, "the main card left", async () => await cards(side) === 0)
    note("the main chat waits after its answer", await pending(state))
  } },
  { name: "main-permission-field-focused-later", setup, query, run: async (side, tools) => {
    const { state, note, shot, wait, kind } = tools
    await wait(1500)
    await api(state, "POST", `/api/session/${state.turn}/prompt`, { text: ASK })
    await side.waitText("Permission required"); await wait(1500)
    await side.click({ text: ASK }); await wait(500)
    await focus(side, kind); await wait(500)
    await reads(side, note, "focused"); await shot("focused")
    await side.press("Enter", ["alt"]); await wait(3000)
    note("cards after the keys", await cards(side)); await shot("answered")
    note("the main chat waits after its answer", await pending(state))
  } },
  { name: "side-question", setup, run: async (side, tools) => {
    const { note, shot, wait } = tools
    await side.waitText("пауза між повторами", { timeoutMs: 30_000 })
    await askAside(side, tools, QUESTION)
    await side.waitText("Which retry policy should withRetry use?", { timeoutMs: 40_000 }); await wait(2000)
    note("waiting: button", await button(side)); await shot("waiting")
    await side.click({ text: "Cancel" }); await wait(4000)
    note("cancelled: button", await button(side)); await shot("cancelled")
  } },
]
