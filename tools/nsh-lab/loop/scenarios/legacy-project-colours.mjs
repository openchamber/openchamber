// A project saved with one of the old named colours keeps that colour on every icon that stands for it.
import { mkdirSync } from "node:fs"

const LOOKS = [["keyword", "code"], ["string", null], ["primary", "rocket"], ["error", "bug"], ["#3e63dd", "stack"]]
const NAMES = LOOKS.map(([color]) => `Tint ${color.replace("#", "")}`)
const SETTINGS = "/api/config/settings?surface=web&client=loop"
const api = async (state, path, method = "GET", body) => {
  const response = await fetch(`http://127.0.0.1:${state.server}${path}`, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) })
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`)
  return response.json()
}
const setup = ({ overview, ...settings } = {}) => async ({ net, state }) => {
  const { projects = [] } = await api(state, SETTINGS)
  const added = LOOKS.map(([color, icon], index) => {
    const path = `${state.project}-tint-${index}`
    mkdirSync(path, { recursive: true })
    return { id: `tint-${index}`, path, label: NAMES[index], color, icon, addedAt: index + 1, lastOpenedAt: index + 1 }
  })
  await api(state, SETTINGS, "PUT", { projects: [...projects, ...added], ...settings })
  for (const { path, label } of added) {
    await api(state, "/api/session", "POST", { title: `Chat of ${label}`, location: { directory: path }, metadata: { openchamber: { work: { state: "open", ...(overview && { suggestDoneAt: Date.now() + 60_000 }) } } } })
  }
  // The server offers Overview only with an environment variable.
  if (overview) await net.fault({ match: "/api/config/settings", status: 200, body: { ...await api(state, SETTINGS), overviewFeatureAvailable: true } })
}

// The colours of the icons on the line of `text`: React paints an svg in the text colour, NSH a masked box.
const tints = (text, [from, to]) => `(()=>{
  const at=window.__kit.find(${JSON.stringify({ text })}).map(window.__kit.center).filter((p)=>p.cx>${from}&&p.cx<${to})[0];if(!at)return "no text"
  const found=new Map()
  const walk=(root)=>{for(const e of root.querySelectorAll("*")){
    if(e.shadowRoot)walk(e.shadowRoot)
    const r=e.getBoundingClientRect(),c=getComputedStyle(e),masked=c.maskImage!=="none"
    if(!(e.matches("svg")||masked)||r.width<8||r.width>30||Math.abs(r.y+r.height/2-at.cy)>8||r.x<${from}||r.x>at.cx)continue
    let shown=1;for(let n=e;n;n=n.parentElement??n.getRootNode().host)shown*=Number(getComputedStyle(n).opacity)
    if(shown>0.5)found.set(Math.round(r.x+r.width/2),masked?c.backgroundColor:c.color)
  }}
  walk(document);return [...found].sort((a,b)=>a[0]-b[0]).map(([,colour])=>colour)})()`
const colours = async (side, note, place, area, named = (name) => name) => {
  for (const name of NAMES) note(`${place}: ${name}`, await side.evaluate(tints(named(name), area)))
}

// Every coloured spot of the area, small dots and fills included, once each.
const paints = ([left, top, right, bottom]) => `(()=>{
  const out=[];const walk=(root)=>{for(const e of root.querySelectorAll("*")){
    if(e.shadowRoot)walk(e.shadowRoot)
    const r=e.getBoundingClientRect(),c=getComputedStyle(e)
    if(r.width<4||r.width>50||Math.abs(r.width-r.height)>1||r.x<${left}||r.right>${right}||r.y<${top}||r.bottom>${bottom})continue
    const colour=e.matches("svg")?c.color:c.backgroundColor
    const [red,green,blue,alpha]=(colour.match(/[\\d.]+/g)??[]).map(Number)
    if(alpha===0||Math.max(red,green,blue)-Math.min(red,green,blue)<40)continue
    out.push([Math.round(r.y+r.height/2),Math.round(r.x+r.width/2),colour])
  }}
  walk(document);return [...new Set(out.sort((a,b)=>Math.abs(a[0]-b[0])>6?a[0]-b[0]:a[1]-b[1]).map(([,,colour])=>colour))]})()`
const press = async (side, text, [from, to]) => {
  const row = (await side.texts()).find((entry) => entry.text.trim() === text && entry.box.x >= from && entry.box.x < to)
  if (!row) throw new Error(`no ${text}`)
  await side.click({ x: Math.round(row.box.x + 10), y: Math.round(row.box.y + row.box.h / 2) })
}

export const scenarios = [{ name: "sidebar", height: 1500, setup: setup(), run: async (side, { note, shot, wait }) => {
  await side.waitText(NAMES[4], { timeoutMs: 60_000 }); await wait(3000)
  await colours(side, note, "project rows", [0, 300])
  await shot("sidebar")
  await side.click({ label: "Search sessions" }); await wait(800); await side.type("Chat of"); await wait(2500)
  note("search results", await side.evaluate(paints([0, 80, 34, 300])))
  await shot("search")
} }, { name: "tabs and draft", height: 1500, setup: setup({ sessionTabsEnabled: true }), run: async (side, { note, shot, wait }) => {
  await side.waitText(NAMES[4], { timeoutMs: 60_000 }); await wait(3000)
  for (const name of NAMES) {
    await side.waitText(`Chat of ${name}`, { timeoutMs: 60_000 })
    await press(side, `Chat of ${name}`, [0, 300]); await wait(2000)
    note(`tab: ${name}`, await side.evaluate(paints([282, 0, 1300, 42])))
  }
  await shot("tab")
  for (const name of NAMES.slice(0, 3)) {
    await press(side, `Chat of ${name}`, [0, 300]); await wait(1500)
    await side.click({ label: "New session" }); await wait(2500)
    note(`draft: ${name}`, await side.evaluate(paints([300, 600, 700, 720])))
  }
  await shot("draft")
} }, { name: "settings", height: 1100, setup: setup(), query: ({ sessions }) => `?session=${sessions.main}&settings=projects`, run: async (side, { note, shot, wait }) => {
  await side.waitText("Worktrees", { timeoutMs: 60_000 }); await wait(3000)
  await colours(side, note, "projects", [380, 660])
  for (const name of NAMES) {
    await press(side, name, [380, 660]); await wait(1500)
    note(`header: ${name}`, await side.evaluate(paints([680, 115, 740, 180])))
  }
  await press(side, NAMES[0], [380, 660]); await wait(1500)
  await side.click({ label: "Change icon and color" }); await wait(1200)
  note("picker", await side.evaluate(paints([663, 180, 1320, 420])))
  await shot("picker")
} }, { name: "overview", height: 1100, setup: setup({ overview: true }), run: async (side, { note, shot, wait }) => {
  await side.waitText(NAMES[1], { timeoutMs: 60_000 }); await wait(2000)
  await press(side, "Overview", [0, 300]); await wait(4000)
  note("dots", await side.evaluate(paints([700, 100, 1400, 1000])))
  await shot("overview")
} }, { name: "phone", touch: true, width: 390, height: 1800, setup: setup(), run: async (side, { note, shot, wait }) => {
  await wait(4000)
  await side.click({ label: "Open sessions and projects" }); await side.waitText(NAMES[4], { timeoutMs: 60_000 }); await wait(2000)
  note("all icons", await side.evaluate(paints([0, 100, 60, 1750])))
  await shot("sheet")
  const row = async () => (await side.texts()).filter(({ text }) => text.trim() === NAMES[0]).at(-1).box
  const at = async (type, x, y) => side.page.client.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] })
  const box = await row(), y = Math.round(box.y + box.h / 2)
  await at("touchStart", 60, y)
  for (let x = 70; x <= 300; x += 20) { await at("touchMove", x, y); await wait(16) }
  await at("touchEnd"); await wait(800)
  await shot("swiped")
  await side.click({ label: `Edit ${NAMES[0]}` }); await wait(1500)
  note("edit: the colour of the project", (await side.evaluate(paints([60, 60, 330, 770]))).slice(0, 1))
  await shot("edit")
  await side.press("Escape"); await wait(1000)
  await side.click({ label: "Open sessions and projects" }); await side.waitText(NAMES[4]); await wait(1500)
  await side.click({ x: 353, y: Math.round((await row()).y + 10) }); await wait(2500)
  note("draft", await side.evaluate(paints([0, 1600, 60, 1700])))
  await shot("draft")
} }]
