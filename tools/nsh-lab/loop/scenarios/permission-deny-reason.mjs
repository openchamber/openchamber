import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const NOTE = "Tell the agent what to do instead"
const TITLE = "Permission required"
const REASON = "Use the public notes instead"
const PROMPT = "Check permission feedback on a guarded read."
const HEARD = "Guarded read result: rejected with the exact note."

const askForSecrets = async ({ state }) => {
  const file = join(state.project, "opencode.json")
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), permission: { read: { "*.secret": "ask" } } }))
  writeFileSync(join(state.project, "notes.secret"), "rotate the staging key on Friday\n")
  const reloaded = await fetch(`http://127.0.0.1:${state.server}/api/config/reload`, { method: "POST" })
  if (!reloaded.ok) throw new Error(`config reload: ${reloaded.status} ${await reloaded.text()}`)
}

const play = (name, steps) => ({ name, setup: askForSecrets, run: async (side, tools) => {
  const { wait } = tools
  await side.waitText("пауза між повторами", { timeoutMs: 30_000 })
  await wait(1_000)
  const sent = await fetch(`http://127.0.0.1:${tools.state.server}/api/session/${tools.state.sessions.main}/prompt`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-opencode-directory": encodeURIComponent(tools.state.project) },
    body: JSON.stringify({ text: PROMPT }),
  })
  if (!sent.ok) throw new Error(`prompt: ${sent.status} ${await sent.text()}`)
  await side.waitText(TITLE, { timeoutMs: 30_000 })
  await wait(600)
  const field = () => side.evaluate(`(()=>{const e=window.__kit.find({sel:"input"}).find((x)=>x.placeholder?.startsWith(${JSON.stringify(NOTE)}));if(!e)return null;const r=e.getRootNode();return{value:e.value,focused:r.activeElement===e,disabled:e.disabled}})()`)
  const pending = async () => (await side.text()).includes(TITLE)
  const gone = async () => { for (const end = Date.now() + 20_000; await pending(); await wait(100)) if (Date.now() > end) return false; return true }
  await steps(side, { ...tools, field, pending, gone })
} })

export const scenarios = [
  play("deny with a reason", async (side, { note, wait, shot, state, field, pending, gone }) => {
    note("no field before the button", await field())
    await shot("asked")
    await side.click({ label: "Add a note" })
    await wait(300)
    note("field opened", await field())
    await shot("note")
    await side.type("y")
    await side.press("Enter")
    await wait(500)
    note("Enter answers nothing", { field: await field(), pending: await pending() })
    await side.press("Escape")
    await wait(300)
    note("Escape clears and leaves", { field: await field(), pending: await pending() })
    await side.click({ sel: `input[placeholder^="${NOTE}"]` })
    await side.type(REASON)
    await wait(200)
    await shot("typed")
    note("typed", await field())
    await side.click({ text: "Deny" })
    note("answered", await gone())
    const history = async () => (await fetch(`http://127.0.0.1:${state.server}/api/session/${state.sessions.main}/message`)).text()
    let heard = false
    for (const end = Date.now() + 15_000; !heard && Date.now() < end; await wait(200)) heard = (await history()).includes(HEARD)
    note("the agent got the reason", heard)
    await wait(1_000)
    await shot("answered")
  }),
  play("allow with a reason typed", async (side, { note, wait, net, state, gone }) => {
    await side.click({ label: "Add a note" })
    await wait(300)
    await side.type(REASON)
    await side.click({ text: "Allow once" })
    note("answered", await gone())
    await wait(2_000)
    note("the reason stays out", !(await (await fetch(`http://127.0.0.1:${state.server}/api/session/${state.sessions.main}/message`)).text()).includes(REASON))
    note("replies", (await net.log()).filter(([, method, path]) => method === "POST" && path.includes("/reply")).length)
  }),
]
