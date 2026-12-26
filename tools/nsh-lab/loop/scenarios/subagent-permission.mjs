import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const NOTE = "Tell the agent what to do instead"
const REASON = "Use the public notes instead"
const RAIL_SUBAGENTS = { x: 1478, y: 393 }
const FIELD = { sel: `input[placeholder^="${NOTE}"]` }

const call = async (state, path, body, method = body ? "POST" : "GET") => {
  const answer = await fetch(`http://127.0.0.1:${state.server}${path}`, {
    method,
    body: body && JSON.stringify(body),
    headers: { "content-type": "application/json", "x-opencode-directory": encodeURIComponent(state.project) },
  })
  const text = await answer.text()
  if (!answer.ok) throw new Error(`${path}: ${answer.status} ${text}`)
  return text ? JSON.parse(text).data : null
}

const setup = async ({ state }) => {
  const file = join(state.project, "opencode.json")
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), permission: { read: { "*.secret": "ask" }, shell: "ask" } }))
  writeFileSync(join(state.project, "notes.secret"), "rotate the staging key on Friday\n")
  await call(state, "/api/config/reload", {})
  state.helper = (await call(state, "/api/session", { parentID: state.sessions.main, title: "Helper", location: { directory: state.project } })).id
}

const play = (name, prompt, steps) => ({ name, width: 1500, setup, run: async (side, tools) => {
  const { state, wait } = tools
  await side.waitText("пауза між повторами", { timeoutMs: 30_000 })
  await wait(1_500)
  await call(state, `/api/session/${state.helper}/prompt`, { text: prompt })
  await side.waitText("Permission required", { timeoutMs: 30_000 })
  await wait(1_000)
  await side.click({ label: "Open in the Subagents panel" })
  await wait(2_000)
  const inPanel = ({ box }) => box.x > 840 && box.y < 320
  const titled = async () => (await side.texts()).filter(({ text, box }) => text.trim() === "Permission required" && inPanel({ box }))
  const button = async (label) => {
    const found = (await side.texts()).filter(({ text, box }) => text.trim().startsWith(label) && inPanel({ box }))
    if (found.length !== 1) throw new Error(`${label}: ${found.length} in the panel`)
    const { x, y, w, h } = found[0].box
    return { x: x + w / 2, y: y + h / 2 }
  }
  const field = () => side.evaluate(`(()=>{const e=window.__kit.find(${JSON.stringify(FIELD)}).find((x)=>x.getBoundingClientRect().x>840);return e?{value:e.value,disabled:e.disabled}:null})()`)
  const gone = async () => { for (const end = Date.now() + 20_000; (await titled()).length > 0; await wait(100)) if (Date.now() > end) return false; return true }
  await steps(side, { ...tools, titled, button, field, gone })
} })

const waiting = (name, ask, steps) => ({ name, width: 1500, setup: async (tools) => {
  await setup(tools)
  await ask(tools.state)
}, run: async (side, tools) => {
  await side.waitText("пауза між повторами", { timeoutMs: 30_000 })
  await tools.wait(3_000)
  await side.click(RAIL_SUBAGENTS)
  const asked = async () => (await side.texts()).some(({ text, box }) => box.x > 840 && box.y > 90 && /^(Permission required|asked a question|Where to deploy)/.test(text.trim()))
  for (const end = Date.now() + 20_000; !(await asked()) && Date.now() < end;) await tools.wait(200)
  await tools.wait(3_000)
  await side.away()
  await steps(side, { ...tools, look: async (name) => {
    const seen = (await side.texts()).filter(({ box }) => box.x > 840 && box.y > 90).map(({ text }) => text.trim())
    tools.note(name, Object.fromEntries(["Permission required", "needs permission", "asked a question", "Where to deploy", "Submit"].map((word) => [word, seen.filter((text) => text.startsWith(word)).length])))
    tools.note(`${name}: sidebar icons`, (await side.controls()).filter(({ label, box }) => box.x < 300 && /^(Permission required|Pending question)/.test(label ?? "")).map(({ label }) => label))
  } })
} })

const pressIn = async (side, word) => {
  const found = (await side.texts()).find(({ text, box }) => text.trim().startsWith(word) && box.x > 840)
  if (!found) throw new Error(`${word}: not in the panel`)
  const { x, y, w, h } = found.box
  await side.click({ x: x + w / 2, y: y + h / 2 })
}

const openNote = async (side) => {
  const notes = (await side.controls()).filter(({ label, box }) => label === "Add a note" && box.x > 840)
  if (notes.length !== 1) throw new Error(`Add a note: ${notes.length} in the panel`)
  await side.click({ x: notes[0].box.x + notes[0].box.w / 2, y: notes[0].box.y + notes[0].box.h / 2 })
}

const card = async (side) => {
  const shown = (await side.texts()).filter(({ box }) => box.x > 840 && box.y > 90).map(({ text }) => text.trim()).join("").replace(/\s+/g, "")
  return shown.slice(shown.indexOf("Permissionrequired"), shown.indexOf("Report"))
}

export const scenarios = [
  play("deny a read with a reason", "Check permission feedback on a guarded read.", async (side, { note, wait, shot, state, titled, button, field, gone }) => {
    const asked = await titled()
    note("cards", asked.length)
    note("card's left edge", Math.round(asked[0].box.x))
    note("card", await card(side))
    await shot("asked")
    await openNote(side)
    await wait(300)
    await side.type(REASON)
    note("typed", await field())
    await call(state, "/api/session", { parentID: state.sessions.main, title: "Second helper", location: { directory: state.project } })
    await side.waitText("Second helper", { timeoutMs: 20_000 })
    await wait(1_000)
    note("after new data", await field())
    await shot("typed")
    await side.click(await button("Deny"))
    note("answered", await gone())
    let heard = false
    for (const end = Date.now() + 15_000; !heard && Date.now() < end; await wait(200)) heard = JSON.stringify(await call(state, `/api/session/${state.helper}/message`)).includes(REASON)
    note("the subagent got the reason", heard)
    await wait(1_000)
    await shot("answered")
  }),
  play("a command, denied by keys", "Run the long verify watcher in the shell.", async (side, { note, wait, net, shot, titled, button, field, gone }) => {
    note("card", await card(side))
    note("Always", (await button("Always: node *")) !== null)
    await shot("asked")
    await openNote(side)
    await wait(300)
    await side.type(REASON)
    await side.press("Backspace", ["alt"])
    await wait(500)
    note("keys leave the field alone", { cards: (await titled()).length, field: await field() })
    await side.click({ text: "Report" })
    await side.press("Backspace", ["alt"])
    note("answered by keys", await gone())
    await wait(1_000)
    note("replies", (await net.log()).filter(([, method, path]) => method === "POST" && /permission.*reply/.test(path)).length)
    await shot("answered")
  }),
  waiting("asked before the page opened", async (state) => {
    await call(state, `/api/session/${state.helper}`, { permissions: [{ action: "*", resource: "*", effect: "ask" }] }, "PATCH")
    await call(state, `/api/session/${state.helper}/permission`, { action: "shell", resources: ["git status *"], save: ["git status *"], metadata: { command: "git status --short" } })
  }, async (side, { note, wait, shot, state, look }) => {
    await look("opened")
    await shot("asked")
    await pressIn(side, "Allow once")
    await wait(3_000)
    await look("answered")
    note("still waiting", (await call(state, `/api/session/${state.helper}/permission`)).length)
  }),
  waiting("a question", (state) => call(state, `/api/session/${state.helper}/form`, { title: "Pick a target", mode: "form", fields: [{ key: "target", type: "string", title: "Where to deploy" }] }), async (side, { note, wait, shot, state, look }) => {
    await look("opened")
    await shot("asked")
    const field = await side.evaluate(`(()=>{const e=window.__kit.find({sel:"input,textarea"}).filter((e)=>window.__kit.shown(e)&&e.getBoundingClientRect().x>840).at(-1);if(!e)return null;const b=e.getBoundingClientRect();return{x:b.x+b.width/2,y:b.y+b.height/2}})()`)
    if (!field) throw new Error("no answer field in the panel")
    await side.click(field)
    await side.type("staging")
    await pressIn(side, "Submit")
    await wait(3_000)
    await look("answered")
    note("still waiting", (await call(state, `/api/session/${state.helper}/form`)).length)
  }),
]
