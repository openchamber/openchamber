// Installed from Chrome with its title bar hidden, the app keeps its header clear of the window buttons.
const overlay = `(()=>{if(window!==top)return;const area={x:70,y:0,width:innerWidth-70-138,height:33};let told=[];
Object.defineProperty(navigator,"windowControlsOverlay",{configurable:true,value:{get visible(){return !window.__barShown},getTitlebarAreaRect:()=>({...area,width:innerWidth-70-138}),addEventListener:(_,f)=>told.push(f),removeEventListener:()=>{}}});
window.__tellOverlay=()=>{for(const f of told)f();dispatchEvent(new Event("resize"))};
const real=window.matchMedia.bind(window);window.matchMedia=(q)=>q.includes("window-controls-overlay")?{matches:true,media:q,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}}:real(q)})()`
const places = async (side) => (await side.controls()).filter(({ box }) => box.y < 34 && box.h < 40).map(({ label, box }) => [label, Math.round(box.x)]).filter(([label]) => /^(Open sessions|Close sidebar|New session|Open session actions|Toggle work-status panel)/.test(label ?? "")).sort()
const bars = ["ltr", "rtl"].map((name) => ({ name, locale: name === "rtl" ? "ar" : "en", run: async (side, { state, note, shot, wait }) => {
  await side.page.client.send("Page.addScriptToEvaluateOnNewDocument", { source: overlay })
  await side.open(state, ""); await wait(9000)
  const all = async () => (await side.controls()).filter(({ box }) => box.y < 34 && box.h < 40).map(({ box }) => Math.round(box.x)).sort((a, b) => a - b)
  note("first and last button", (({ length, 0: first, [length - 1]: last }) => [first, last])(await all())); await shot("hidden")
  if (name === "ltr") note("named", await places(side))
  await side.evaluate("window.__barShown=true;window.__tellOverlay()"); await wait(1000)
  note("title bar back", (({ length, 0: first, [length - 1]: last }) => [first, last])(await all())); await shot("back")
} }))
// Installed on a tablet, the header leaves room for the system's own window buttons.
const standalone = `(()=>{if(window!==top)return;const real=window.matchMedia.bind(window);window.matchMedia=(q)=>q.includes("display-mode: standalone")?{matches:true,media:q,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}}:real(q)})()`
const tablet = { name: "tablet", touch: true, width: 1180, height: 820, run: async (side, { state, note, shot, wait }) => {
  await side.page.client.send("Page.addScriptToEvaluateOnNewDocument", { source: standalone })
  await side.open(state, ""); await wait(9000)
  note("first button", Math.min(...(await side.controls()).filter(({ box }) => box.y < 34 && box.h <= 44).map(({ box }) => Math.round(box.x)))); await shot("tablet")
} }
export const scenarios = [...bars, tablet]
