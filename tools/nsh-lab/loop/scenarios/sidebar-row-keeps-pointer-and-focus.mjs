import { execFileSync } from "node:child_process"
import { mkdirSync } from "node:fs"

const at = async (side, text) => {
  const [found] = (await side.find({ contains: text })).filter(({ cx }) => cx > 4 && cx < 285)
  if (!found) throw Error(`nothing says ${text}`)
  return { x: found.cx, y: found.cy }
}
const choose = async (side, text) => { const found = (await side.find({ text })).filter(({ cx }) => cx > 20).at(-1); await side.click({ x: found.cx, y: found.cy }) }
const focus = (side) => side.evaluate(`(() => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement; return ((e?.getAttribute("role") || e?.tagName) + ": " + (e?.getAttribute("aria-label") || e?.innerText || "")).toLowerCase().replace(/^body.*/s, "nowhere").slice(0, 26) })()`)
const order = async (side) => (await side.texts()).filter(({ text, box }) => box.x < 285 && /^(relay|other)-desk$/.test(text)).sort((a, b) => a.box.y - b.box.y).map(({ text }) => text)
const open = async (side, wait) => { await side.waitText("relay-desk", { timeoutMs: 60_000 }); await wait(5000) }
const secondProject = async ({ state }) => {
  const path = `${state.project}-other`, url = `http://127.0.0.1:${state.server}/api/config/settings`
  mkdirSync(path, { recursive: true }); execFileSync("git", ["init", "-q"], { cwd: path })
  const { projects = [] } = await (await fetch(url)).json()
  if (projects.some((project) => project.path === path)) return
  const answer = await fetch(url, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ projects: [...projects, { id: "other-one", path, label: "other-desk", addedAt: Date.now() }] }) })
  if (!answer.ok) throw Error(`projects: ${answer.status}`)
}

export const scenarios = [
  { name: "focus after a chat menu", height: 1000, run: async (side, { note, wait }) => {
    await open(side, wait)
    const menu = async (row) => { await side.click(await at(side, row), { button: "right" }); await wait(700) }
    await menu("Flaky test"); await side.press("ArrowDown"); await wait(200); await side.press("Escape"); await wait(600); note("Escape on an item", await focus(side))
    await menu("Add a keyboard"); await choose(side, "Copy session ID"); await wait(900); note("an item by mouse", await focus(side))
    await menu("Flaky test"); await choose(side, "Pin to"); await wait(500); await choose(side, "Pinned"); await wait(1500); note("pinned", await focus(side))
    note("rows of the pinned chat", (await side.find({ contains: "Flaky test" })).filter(({ cx }) => cx < 285).length)
  } },
  { name: "press on a project that cannot be dragged", height: 1000, run: async (side, { note, wait }) => {
    await open(side, wait)
    await side.click({ label: "Display mode" }); await wait(700)
    if (!(await side.find({ text: "A → Z" })).length) { await choose(side, "Sort projects"); await wait(600) }
    await choose(side, "A → Z"); await wait(500); await side.press("Escape"); await wait(300); await side.press("Escape"); await wait(500)
    await side.click(await at(side, "relay-desk")); await wait(700); note("pressed", await focus(side))
  } },
  ...[[-6, 0], [6, 0], [0, 24]].map(([below, x]) => ({ name: `fast project drag ${below}${x ? " over the icon" : ""}`, height: 1000, setup: secondProject, run: async (side, { note, shot, wait }) => {
    await open(side, wait)
    const from = await at(side, "other-desk"), to = await at(side, "relay-desk")
    if (x) from.x = x
    await side.drag(from, { y: to.y + below - from.y, ms: 900, during: async () => { await wait(800); note("held", await order(side)); await shot("held") } })
    await wait(1500); note("dropped", await order(side))
  } })),
]
