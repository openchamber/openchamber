// The file list of the Changes panel: the box of every row, and how far the last rows fade where the list goes on below its edge.
import { execFileSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
const setup = async ({ state }) => {
  const git = (...args) => execFileSync("git", ["-C", state.project, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args])
  mkdirSync(join(state.project, "zz"), { recursive: true })
  for (const n of ["staged-a.txt", "staged-b.txt"]) writeFileSync(join(state.project, "zz", n), "a\n")
  git("add", "zz")
  for (const n of ["work-a.txt", "work-b.txt", "work-c.txt"]) writeFileSync(join(state.project, "zz", n), "b\n")
}
const boxes = (side) => side.evaluate(`(()=>{const all=[];const w=(r)=>{for(const e of r.querySelectorAll('*')){all.push(e);if(e.shadowRoot)w(e.shadowRoot)}};w(document);
const r=(e)=>{const b=e.getBoundingClientRect();return [b.x,b.y,b.width,b.height].map(v=>Math.round(v*10)/10)};
const list=all.find(e=>e.getAttribute('role')==='list'&&/^Changed files/.test(e.getAttribute('aria-label')||'')&&e.getBoundingClientRect().height>0);if(!list)return null;
const up=(e)=>e.assignedSlot??e.parentElement??e.getRootNode().host;let edge=innerHeight;for(let p=up(list);p;p=up(p))if(/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowY))edge=Math.min(edge,Math.round(p.getBoundingClientRect().bottom));
return {list:r(list),edge,rows:[...list.children].map(c=>[(c.textContent||'').slice(0,24),...r(c)])}})()`)
// The brightest point in each 8 px above the edge, in steps of 32: a mask and a band over the rows are different elements with one look.
const fade = async (side, { list: [x, , width], edge }) => {
  const { data } = await side.page.client.send("Page.captureScreenshot", { format: "png", clip: { x, y: edge - 40, width, height: 40, scale: 1 } })
  return side.evaluate(`(async()=>{const i=new Image();i.src="data:image/png;base64,${data}";await i.decode();const c=document.createElement("canvas");c.width=i.width;c.height=i.height;const g=c.getContext("2d");g.drawImage(i,0,0);
return [0,8,16,24,32].map(y=>{const d=g.getImageData(0,y,i.width,8).data;let m=0;for(let k=0;k<d.length;k+=4)m=Math.max(m,(d[k]+d[k+1]+d[k+2])/3);return Math.round(m/32)})})()`)
}
const show = async (side, { note, shot }) => {
  const got = await boxes(side)
  note("list", got.list)
  got.rows.forEach(([text, ...box], index) => note(`row ${index + 1} ${text}`, box))
  if (got.list[1] + got.list[3] > got.edge) note("brightness towards the edge", await fade(side, got)); await shot("list")
}
const desktop = async (side, tools) => {
  await side.waitText("Issues and PRs", { timeoutMs: 30_000 }); await tools.wait(1500)
  await side.click({ x: 1432, y: 112 }); await tools.wait(3500)
  await side.click({ label: "Expand panel" }); await tools.wait(3000)
  await side.hover({ x: 900, y: 700 }); await tools.wait(1500)
  await show(side, tools)
}
const phone = async (side, tools) => {
  await tools.wait(8000)
  for (let i = 0; i < 6 && !(await side.find({ label: "Git" })).length; i++) { await side.click({ labelPrefix: "Open workspace panel" }); await tools.wait(3000) }
  for (let i = 0; i < 6 && !(await boxes(side)); i++) { await side.click({ label: "Git" }); await tools.wait(3500) }
  await show(side, tools)
}
export const scenarios = [{ name: "short", height: 420, setup, run: desktop }, { name: "desktop", height: 900, setup, run: desktop }, { name: "phone", width: 390, height: 844, touch: true, setup, run: phone }]
