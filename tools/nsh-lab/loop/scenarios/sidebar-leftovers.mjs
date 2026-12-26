// The row under the pointer while a chat is dragged, and the fill of the chosen row.
const at = async (side, text, right = 285) => {
  const [found] = (await side.find({ contains: text })).filter(({ cx }) => cx < right)
  if (!found) throw Error(`nothing says ${text}`)
  return found
}
const texts = async (side, right) => (await side.texts()).filter(({ text, box }) => box.x < right && box.y > 40 && !/^[•\d\s]+$/.test(text)).map(({ text, box }) => `${text.slice(0, 18)}@${Math.round(box.x)},${Math.round(box.y)}`)
// Every filled box under a point, from the top one down.
const fills = ({ x, y }) => `(()=>{const out=[];const walk=(root)=>{for(const e of root.elementsFromPoint(${x},${y})){if(e.shadowRoot&&e.shadowRoot!==root)walk(e.shadowRoot);const s=getComputedStyle(e),b=e.getBoundingClientRect();if(s.backgroundColor!=="rgba(0, 0, 0, 0)"&&b.height<60){const c=document.createElement("canvas").getContext("2d",{willReadFrequently:true});c.fillStyle="#0c0a09";c.fillRect(0,0,1,1);c.fillStyle=s.backgroundColor;c.fillRect(0,0,1,1);out.push([[...c.getImageData(0,0,1,1).data].slice(0,3).join(),Math.round(b.height)])}}};walk(document);return JSON.stringify(out)})()`
const setup = async ({ state }) => {
  const api = `http://127.0.0.1:${state.server}/api`, createdAt = Date.now()
  const { data } = await (await fetch(`${api}/session?limit=50`)).json()
  const mine = data.filter(({ id }) => Object.values(state.sessions).includes(id)).map(({ id }) => id)
  const answer = await fetch(`${api}/session-folders`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: 1, updatedAt: createdAt, collapsedFolderIds: [], foldersMap: { [state.project]: [{ id: "f-one", name: "Release work", sessionIds: mine.slice(2, 4), createdAt }, { id: "f-two", name: "Later", sessionIds: [], createdAt: createdAt + 1 }] } }) })
  if (!answer.ok) throw Error(`folders: ${answer.status}`)
}
// The top and height of the copy under the pointer.
const copy = (words) => `(()=>{const all=(n,o=[])=>{for(const e of n.querySelectorAll("*")){o.push(e);if(e.shadowRoot)all(e.shadowRoot,o)}return o},up=(e)=>e.assignedSlot??e.parentElement??e.getRootNode().host??null;let e=all(document).filter((e)=>[...e.childNodes].some((c)=>c.nodeType===3&&c.data.includes(${JSON.stringify(words)}))).at(-1);for(;e;e=up(e)){const s=getComputedStyle(e),b=e.getBoundingClientRect();if(parseFloat(s.borderTopLeftRadius)>5&&s.backgroundColor!=="rgba(0, 0, 0, 0)")return [b.y,b.height].map(Math.round).join()}return null})()`
const open = async (side, wait) => { await side.waitText("relay-desk", { timeoutMs: 60_000 }); await wait(5000) }
export const scenarios = [
  { name: "drag", height: 1100, setup, run: async (side, { note, shot, wait }) => {
    await open(side, wait)
    const row = await at(side, "Add a keyboard"), from = { x: row.cx, y: row.cy }, held = { button: "left", buttons: 1 }
    await side.page.mouse("mouseMoved", from); await wait(300); await side.page.mouse("mousePressed", from, { ...held, clickCount: 1 }); await wait(60)
    for (let i = 1; i <= 16; i++) { await side.page.mouse("mouseMoved", { x: from.x, y: from.y + i * 4 }, held); await wait(30) }
    await wait(500); note("texts", (await texts(side, 285)).filter((text) => text.startsWith("Add a"))); note("copy", await side.evaluate(copy("Add a keyboard"))); note("hover card", (await side.texts()).filter(({ text, box }) => box.x > 285 && box.y > 500 && /Flaky test|Add a keyboard/.test(text)).length); await shot("held")
    await side.page.mouse("mouseReleased", { x: from.x, y: from.y + 64 }, { button: "left", buttons: 0, clickCount: 1 })
    await wait(1500); note("hover card after the drop", (await side.texts()).some(({ text, box }) => box.x > 285 && box.y > 500 && /Flaky test|Add a keyboard|README/.test(text))); await shot("released")
    const folder = await at(side, "Later"), again = await at(side, "Add a keyboard"), start = { x: again.cx, y: again.cy }, span = folder.cy - start.y
    await side.page.mouse("mouseMoved", { x: 700, y: 420 }); await wait(500); await side.page.mouse("mouseMoved", start); await wait(200); await side.page.mouse("mousePressed", start, { ...held, clickCount: 1 }); await wait(60)
    for (let i = 1; i <= 16; i++) { await side.page.mouse("mouseMoved", { x: start.x, y: start.y + span * i / 16 }, held); await wait(30) }
    await wait(400); await side.page.mouse("mouseReleased", { x: start.x, y: folder.cy }, { button: "left", buttons: 0, clickCount: 1 }); await wait(1200)
    await side.page.mouse("mouseMoved", { x: 700, y: 420 }); await wait(800); note("dropped in a folder", (await texts(side, 285)).filter((text) => /^Add a|^Later|^Release/.test(text))); await shot("dropped")
  } },
  { name: "section", height: 1100, setup, run: async (side, { note, shot, wait }) => {
    await open(side, wait)
    const section = await at(side, "In work"), below = await at(side, "Projects"), from = { x: section.cx, y: section.cy }, held = { button: "left", buttons: 1 }
    await side.page.mouse("mouseMoved", from); await wait(300); await side.page.mouse("mousePressed", from, { ...held, clickCount: 1 }); await wait(60)
    for (let i = 1; i <= 16; i++) { await side.page.mouse("mouseMoved", { x: from.x, y: from.y + (below.cy + 10 - from.y) * i / 16 }, held); await wait(30) }
    await wait(500); await shot("held"); await side.page.mouse("mouseReleased", { x: from.x, y: below.cy + 10 }, { button: "left", buttons: 0, clickCount: 1 }); await wait(1000)
    await side.page.mouse("mouseMoved", { x: 700, y: 420 }); await wait(800); note("order", (await texts(side, 285)).filter((text) => /^(Pinned|In work|Projects)@/.test(text)).sort()); await shot("dropped")
  } },
  { name: "rename", height: 1100, run: async (side, { note, shot, wait }) => {
    await open(side, wait)
    const row = await at(side, "Add a keyboard"), p = { x: row.cx, y: row.cy }, away = { x: 700, y: 420 }
    for (const clickCount of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) await side.page.mouse(type, p, { button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount })
    await side.page.mouse("mouseMoved", away); await wait(1000)
    await side.press("a", ["ctrl"]); await side.type("Renamed here"); await side.press("Enter"); await wait(1200)
    note("fill", await side.evaluate(fills(p))); await shot("renamed")
    await wait(5000); note("fill later", await side.evaluate(fills(p)))
    await side.click({ x: 700, y: 420 }); await wait(800); note("fill after a press elsewhere", await side.evaluate(fills(p)))
  } },
]
