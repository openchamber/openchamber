// Text fields in the dark theme: fill, border and text of every field on the Settings page and in the sidebar search.
const fields = (side) => side.evaluate(`(()=>{const out=[];const walk=(n)=>{for(const e of n.querySelectorAll("*")){if(e.shadowRoot)walk(e.shadowRoot);if(e.matches("input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]):not([type=hidden]),textarea")&&window.__kit.shown(e)){const bg=(x)=>{for(let p=x;p;p=p.parentElement??(p.getRootNode().host)){const c=getComputedStyle(p).backgroundColor;if(!/, 0\\)$|^transparent$/.test(c))return c}};let b=e;while(b&&getComputedStyle(b).borderTopWidth==="0px")b=b.parentElement??b.getRootNode().host;out.push([(e.placeholder||e.getAttribute("aria-label")||e.value||"").slice(0,30),bg(e),b?getComputedStyle(b).borderTopColor:"-",getComputedStyle(e).color])}}};walk(document);return out})()`)
export const scenarios = ["dark", "light"].map((theme) => ({ name: theme, theme, run: async (side, { note, shot, wait }) => {
  await side.waitText("Issues and PRs", { timeoutMs: 30_000 }); await wait(1500)
  await side.click({ label: "Settings" })
  await side.wait({ sel: "input[placeholder='Search settings']" })
  await wait(500)
  note("settings fields", await fields(side)); await shot("settings"); note("places", (await side.find({ sel: "input" })).map(({ x, y, w, h }) => [x, y, w, h].map(Math.round)))
} }))
