// A chat whose own model has left the catalog: the message goes to the model the composer shows.
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
const FIELD = { react: { sel: ".cm-content" }, nsh: { sel: "textarea, [data-testid=composer-input], [role=textbox][contenteditable], [contenteditable=plaintext-only]" } }
const RETIRED = { providerID: "anthropic", id: "claude-retired-1" }
const ask = async (state, method, path, body) => {
  const response = await fetch(`http://127.0.0.1:${state.server}/api${path}`, { method, headers: { "content-type": "application/json", "x-opencode-directory": encodeURIComponent(state.project) }, ...(body && { body: JSON.stringify(body) }) })
  const text = await response.text()
  if (!response.ok) throw Error(`${method} ${path}: ${response.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text).data : undefined
}
const LEAVING = { providerID: "anthropic", id: "claude-leaving-1" }
const listed = async (state, wanted) => {
  for (const end = Date.now() + 30_000; Date.now() < end;) {
    if ((await ask(state, "GET", "/model")).some(({ id }) => id === LEAVING.id) === wanted) return
    await new Promise((done) => setTimeout(done, 300))
  }
  throw Error(`The model list did not ${wanted ? "get" : "lose"} ${LEAVING.id}`)
}
export const scenarios = [{ name: "retired model", query: ({ state }) => `?session=${state.retired}`,
  setup: async ({ state }) => {
    state.retired = (await ask(state, "POST", "/session", { title: "Retired model", location: { directory: state.project }, model: RETIRED })).id
  },
  run: async (side, { note, wait, kind, state, shot }) => {
    const field = FIELD[kind === "react" ? "react" : "nsh"], model = async () => (await ask(state, "GET", `/session/${state.retired}`)).model.id
    await side.wait(field, { timeoutMs: 60_000 }); await wait(5000)
    note("model before", await model())
    const box = (await side.find(field)).at(-1)
    await side.click({ x: box.x + 60, y: box.y + 10 }); await side.type("send me now"); await wait(300); await side.press("Enter")
    for (const end = Date.now() + 15_000; await model() === RETIRED.id && Date.now() < end;) await wait(200)
    await wait(3000); await shot("sent")
    note("model after", await model())
    note("says it is unavailable", (await side.texts()).some(({ text }) => text.includes("unavailable")))
  } }, { name: "model leaves the list", query: ({ state }) => `?session=${state.leaving}`,
  setup: async ({ state }) => {
    const path = join(state.project, "opencode.json"), before = readFileSync(path, "utf8"), config = JSON.parse(before)
    config.provider.anthropic.models = { ...config.provider.anthropic.models, [LEAVING.id]: { name: "Leaving one", tool_call: true } }
    writeFileSync(path, JSON.stringify(config))
    state.dropModel = () => writeFileSync(path, before)
    await listed(state, true)
    state.leaving = (await ask(state, "POST", "/session", { title: "Leaving model", location: { directory: state.project }, model: LEAVING })).id
  },
  run: async (side, { note, wait, kind, state, net, shot }) => {
    const field = FIELD[kind === "react" ? "react" : "nsh"], model = async () => (await ask(state, "GET", `/session/${state.leaving}`)).model.id
    await side.wait(field, { timeoutMs: 60_000 }); await side.waitText("Leaving one", { timeoutMs: 30_000 })
    state.dropModel(); await listed(state, false)
    await net.say({ type: "catalog.updated", data: {} }); await wait(5000); await shot("left")
    note("still shows it", (await side.texts()).some(({ text }) => /Leaving/.test(text) && !/Leaving model/.test(text)))
    const box = (await side.find(field)).at(-1)
    await side.click({ x: box.x + 60, y: box.y + 10 }); await side.type("send me now"); await wait(300); await side.press("Enter")
    for (const end = Date.now() + 15_000; await model() === LEAVING.id && Date.now() < end;) await wait(200)
    await wait(3000); await shot("sent")
    note("model after", await model())
  } }]
