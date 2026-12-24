// An extension's page with unsaved changes: New session asks first, Stay keeps the page, Leave opens the draft.
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const REASON = "Row 4 is not saved"
const PAGE = `<!doctype html><meta charset="utf-8"><body style="font:16px sans-serif;margin:40px"><p id="s">Connecting</p><button id="b">Edit row</button><script>
const send=(type,payload)=>parent.postMessage({channel:"openchamber.sdk",v:1,type,...(payload&&{payload})},"*")
const s=document.querySelector("#s")
addEventListener("message",(e)=>{const m=e.data;if(m?.channel==="openchamber.sdk"&&m.type==="ready")s.textContent=m.payload.features?.pageDirtyGuard?"Budget is saved":"No guard"})
document.querySelector("#b").onclick=()=>{send("page-dirty",{dirty:true,reason:"${REASON}"});s.textContent="Budget is edited"}
send("hello")
</script>`

const install = async ({ state }) => {
  const root = join(state.project, "..", "budget-extension")
  mkdirSync(join(root, "page"), { recursive: true })
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "budget-extension", version: "1.0.0", openchamber: { apiVersion: 1, contributes: { panel: { id: "budget", name: "Budget", icon: "apps", entry: "page/index.html" }, page: { entry: "page/index.html", title: "Budget sheet" } } } }))
  writeFileSync(join(root, "page/index.html"), PAGE)
  const response = await fetch(`http://127.0.0.1:${state.server}/api/guests`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: root, replace: true }) })
  if (!response.ok) throw Error(`install: ${response.status} ${(await response.text()).slice(0, 300)}`)
}

export const scenarios = [{ name: "unsaved-page", setup: install, run: async (side, { note, shot, wait }) => {
  await side.wait({ text: "Budget sheet" }, { timeoutMs: 30_000 })
  await wait(1500)
  await side.click({ text: "Budget sheet" })
  await side.wait({ sel: "iframe" }, { timeoutMs: 30_000 })
  await wait(3000)
  await shot("page")
  const [row] = await side.find({ sel: "iframe" })
  note("the page is shown", row ? { x: Math.round(row.x), y: Math.round(row.y) } : null)
  await side.click({ x: row.x + 75, y: row.y + 84 })
  await wait(500)
  await shot("edited")
  const ask = async () => { await side.click({ label: "New session" }); await wait(800) }
  const dialog = async () => {
    const shown = (await side.texts()).map(({ text }) => text).join(" ").replace(/\s+/g, " ")
    return ["Leave with unsaved changes?", "Budget sheet has unsaved changes. Leaving this page will discard them.", REASON, "Stay Leave"].filter((text) => shown.includes(text))
  }
  await ask()
  note("asks", await dialog())
  await shot("asks")
  await side.click({ text: "Stay" })
  await wait(600)
  note("stay", { dialog: await dialog(), page: (await side.find({ sel: "iframe" })).length })
  await ask()
  await side.press("Escape")
  await wait(600)
  note("escape", { dialog: await dialog(), page: (await side.find({ sel: "iframe" })).length })
  await ask()
  await side.click({ text: "Leave" })
  await wait(1200)
  note("leave", { dialog: await dialog(), page: (await side.find({ sel: "iframe" })).length })
  await shot("left")
} }]
