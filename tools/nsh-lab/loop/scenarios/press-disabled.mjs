// A control that cannot be used: pressing Send with nothing written sends nothing.
const send = (side) => side.evaluate(`(()=>{const out=[];const walk=(n)=>{for(const e of n.querySelectorAll("*")){if(e.shadowRoot)walk(e.shadowRoot);if(/^send/i.test(e.getAttribute("aria-label")||"")&&window.__kit.shown(e)){const r=e.getBoundingClientRect();out.push({name:e.getAttribute("aria-label"),off:e.disabled===true||e.getAttribute("aria-disabled")==="true",x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)})}}};walk(document);return out})()`)
export const scenarios = [{ name: "press-disabled", run: async (side, { note, shot, wait, net }) => {
  await side.wait({ contains: "Explored codebase" }, { timeoutMs: 30_000 })
  await wait(1500)
  const before = await send(side)
  note("send is off", before.map(({ name, off }) => [name, off]))
  const texts = (await side.texts()).map(({ text }) => text).join("\n")
  await side.click({ x: before[0].x, y: before[0].y })
  await wait(800)
  note("nothing was sent", { posts: (await net.log()).filter(({ method, url }) => method === "POST" && /prompt|message/.test(url ?? "")).length, sameTexts: (await side.texts()).map(({ text }) => text).join("\n") === texts })
  await shot("after")
} }]
