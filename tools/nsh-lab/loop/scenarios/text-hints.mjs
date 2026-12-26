// Hints whose words React gives as a plain `title`, the open project icon under the pointer, and the smallest Settings buttons on a phone.
const inPage = (body) => `(()=>{const all=(n,o=[])=>{for(const e of n.querySelectorAll("*")){o.push(e);if(e.shadowRoot)all(e.shadowRoot,o)}return o};const up=(e)=>e.parentElement??e.getRootNode().host??null;${body}})()`
const HINTED = (label) => inPage(`const e=all(document).filter((e)=>e.getAttribute("aria-label")===${JSON.stringify(label)}).find((e)=>e.getBoundingClientRect().width>0);if(!e)return null;const b=e.getBoundingClientRect();return{x:b.x+b.width/2,y:b.y+b.height/2,title:e.getAttribute("title")}`)
const move = async (side, wait, from, to) => {
  for (let i = 1; i <= 16; i++) { await side.page.mouse("mouseMoved", { x: from.x + (to.x - from.x) * i / 16, y: from.y + (to.y - from.y) * i / 16 }); await wait(30) }
  for (let i = 0; i < 4; i++) { await side.page.mouse("mouseMoved", { x: to.x + i % 2, y: to.y }); await wait(30) }
}
const card = async (side, { wait, note, shot }) => {
  await side.waitText("Issues and PRs", { timeoutMs: 60_000 }); await wait(2500)
  const model = (await side.find({ contains: "Sonnet" })).filter(({ cy }) => cy > 740).at(-1)
  if (!model) throw Error("no model button")
  const at = { x: model.cx, y: model.cy }
  const known = async () => (await side.texts()).some(({ text }) => /^knowledge$/i.test(text.trim()))
  for (let n = 0; n < 6 && !await known(); n++) { await move(side, wait, at, { x: at.x - 60, y: at.y - 300 }); await wait(600); await move(side, wait, { x: at.x - 60, y: at.y - 300 }, at); await wait(2500) }
  if (!await known()) throw Error("the model card did not open")
  await wait(1500)
  for (const label of ["Tool calling", "Reasoning"]) {
    const badge = await side.evaluate(HINTED(label)); if (!badge) throw Error(`no ${label}`)
    await move(side, wait, at, badge); await wait(1000)
    note(`${label} names itself`, badge.title === label || (await side.texts()).some(({ text }) => text.trim() === label)); await shot(label.slice(0, 4))
    await move(side, wait, badge, at)
  }
}
const tile = async (side, { wait, note, shot }) => {
  const button = { label: "Change icon and color" }
  await side.wait(button, { timeoutMs: 60_000 }); await wait(2500)
  const [at] = await side.find(button), point = { x: at.x + at.w / 2, y: at.y + at.h / 2 }
  const fill = () => side.evaluate(inPage(`const [x,y]=[${at.x + 7},${at.y + at.h / 2}];let e=document.elementFromPoint(x,y);while(e?.shadowRoot){const n=e.shadowRoot.elementFromPoint(x,y);if(!n||n===e)break;e=n}for(;e;e=up(e)){const c=getComputedStyle(e).backgroundColor;if(!/, 0\\)$|^transparent$/.test(c))return c}return null`))
  await move(side, wait, { x: point.x + 200, y: point.y }, point); await wait(500); note("tile under the pointer", await fill())
  await side.click(point); await wait(1000); note("open tile under the pointer", await fill()); await shot("tile")
}
const phone = async (side, { wait, note, shot }) => {
  await side.wait({ label: "Back" }, { timeoutMs: 60_000 }); await wait(2000); await side.click({ label: "Back" })
  await side.wait({ text: "Cursor" }, { timeoutMs: 60_000 }); await wait(1500); await side.click({ text: "Cursor" }); await wait(2000)
  for (const name of ["Save and validate", "Connect"]) {
    const size = await side.evaluate(inPage(`const e=all(document).filter((e)=>e.tagName==="BUTTON"||e.getAttribute("role")==="button").find((e)=>e.textContent.trim()===${JSON.stringify(name)}&&e.getBoundingClientRect().width>0);if(!e)return null;const b=e.getBoundingClientRect(),s=getComputedStyle(e);return[Math.round(b.width),Math.round(b.height),s.borderTopLeftRadius]`))
    if (!size) { await shot("missing"); throw Error(`no ${name}`) }
    note(name, size)
  }
  await shot("phone")
}
export const scenarios = [
  { name: "model card", run: card },
  { name: "project icon", query: () => "?settings=projects", run: tile },
  { name: "phone buttons", query: () => "?settings=usage", width: 360, height: 1500, touch: true, setup: async ({ net }) => { await net.fault({ match: "/api/quota/credentials/cursor", method: "GET", status: 200, body: { configured: false } }) }, run: phone },
]
