// In a low window the project's list of actions and the header's menu of them end where React's do.
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
const setup = async ({ state }) => {
  mkdirSync(join(state.project, ".openchamber"), { recursive: true })
  const projectActions = Array.from({ length: 30 }, (_, i) => ({ id: `low-${i}`, name: `Action ${String(i + 1).padStart(2, "0")}`, command: "true" }))
  writeFileSync(join(state.project, ".openchamber/project.json"), JSON.stringify({ version: 1, projectActions }))
}
// The height of the box that scrolls the row, or of the rounded box around that one.
const frames = (words, rounded = false) => `(()=>{const all=(n,o=[])=>{for(const e of n.querySelectorAll("*")){o.push(e);if(e.shadowRoot)all(e.shadowRoot,o)}return o},up=(e)=>e.assignedSlot??e.parentElement??e.getRootNode().host??null;
let e=all(document).filter((e)=>[...e.childNodes].some((c)=>c.nodeType===3&&c.data.replace(/[\\u200b\\u2060]/g,"").trim()===${JSON.stringify(words)})).filter((e)=>e.getBoundingClientRect().height>0).at(-1);if(!e)return null
let inside=false;for(;e;e=up(e)){const b=e.getBoundingClientRect();if(e.scrollHeight>b.height+40&&b.height>60)inside=true;if(inside&&(!${rounded}||parseFloat(getComputedStyle(e).borderTopLeftRadius)>6))return Math.round(b.height)}return null})()`
export const scenarios = [{ name: "low window", height: 500, setup, run: async (side, { note, shot, wait }) => {
  await side.waitText("Issues and PRs", { timeoutMs: 60_000 }); await wait(4000)
  const [button] = await side.find({ label: "Run Action 01" }); if (!button) { await shot("start"); throw Error("no action button") }
  const at = { x: button.cx, y: button.cy }
  await side.page.mouse("mousePressed", at, { button: "right", buttons: 2, clickCount: 1 }); await side.page.mouse("mouseReleased", at, { button: "right", buttons: 0, clickCount: 1 }); await wait(1500)
  note("menu height", await side.evaluate(frames("Action 02", true))); await shot("menu")
  await side.press("Escape"); await wait(1000)
  await side.press("r", ["ctrl", "alt"]); await wait(1500)
  note("dialog list height", await side.evaluate(frames("Action 02"))); await shot("dialog")
} }, { name: "move session", height: 500,
  setup: async ({ state }) => {
    const url = `http://127.0.0.1:${state.server}/api/config/settings`
    const { projects } = await (await fetch(url)).json()
    const more = Array.from({ length: 20 }, (_, i) => { const path = join(state.project, `../low-${String(i + 1).padStart(2, "0")}`); mkdirSync(path, { recursive: true }); return { id: `low-${i}`, path, label: `Low ${i + 1}` } })
    const saved = await fetch(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projects: [...projects, ...more] }) }); if (!saved.ok) throw Error(`projects: ${saved.status}`)
  },
  run: async (side, { note, shot, wait }) => {
    await side.waitText("Issues and PRs", { timeoutMs: 60_000 }); await wait(4000)
    const [button] = await side.find({ label: "Open session actions" }); if (!button) { await shot("start"); throw Error("no session menu") }
    await side.click({ x: button.cx, y: button.cy }); await wait(1200); await shot("actions")
    await side.click({ text: "Move to" }); await wait(1000)
    await side.click({ contains: "Another project" }); await wait(1500); await shot("top")
    const row = (await side.find({ contains: "Low 1" })).at(-1); if (!row) throw Error("no project row")
    note("list height", await side.evaluate(frames("Low 1")))
    await side.page.mouse("mouseWheel", { x: row.cx, y: 250 }, { deltaX: 0, deltaY: 3000 }); await wait(1500); await shot("bottom")
    const last = (await side.find({ contains: "Choose folder" })).at(-1); note("last row in the window", !!last && last.cy < 480)
    if (last) { await side.click({ x: last.cx, y: last.cy }); await wait(2500); await shot("folder"); note("dialog after the click", (await side.texts()).some(({ text }) => /Files stay where they are/.test(text ?? ""))) }
  } }]
