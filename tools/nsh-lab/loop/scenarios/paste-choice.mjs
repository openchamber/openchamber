// The Attach as file / Paste inline choice: its highlighted option after a long paste, by mouse menu and by keyboard.
const FIELD = { react: { sel: ".cm-content" }, nsh: { sel: "textarea, [data-testid=composer-input], [role=textbox][contenteditable], [contenteditable=plaintext-only]" } }
// The apps mix the highlight from the same colour and round it one step of 255 apart.
const HIGHLIGHT = { dark: [47, 46, 46, 55], light: [5, 4, 4, 41] }
const near = (fill, wanted) => fill.every((value, i) => Math.abs(value - wanted[i]) <= 1)
const LABELS = ["Attach as file", "Paste inline"]
const READ = `(()=>{const bs={};const names=${JSON.stringify(LABELS)};
 const walk=(n)=>{for(const e of n.querySelectorAll("*")){if(e.shadowRoot)walk(e.shadowRoot);
  const name=e.getAttribute("aria-label")||(e.tagName==="BUTTON"?e.textContent:"");const r=e.getBoundingClientRect();
  if(names.includes(name)&&r.height>20&&!bs[name])bs[name]=e}};walk(document);
 if(names.some((n)=>!bs[n]))return null;
 const parse=(s)=>{const m=s.replace("color(srgb","").match(/[\\d.e-]+/g).map(Number);const srgb=s.startsWith("color(");return [...m.slice(0,3).map((v)=>srgb?v*255:v),Math.round((m[3]??1)*255)/255]};
 let a=document.activeElement;while(a?.shadowRoot?.activeElement)a=a.shadowRoot.activeElement;
 return {active:(a?.getAttribute("aria-label")||a?.textContent||a?.tagName||"").slice(0,30),buttons:names.map((n)=>{const e=bs[n],s=getComputedStyle(e),r=e.getBoundingClientRect();
  const over=(s.backgroundImage.match(/(rgba?\\([^)]*\\)|color\\([^)]*\\))/)||[])[0];
  const [r1,g1,b1,a1]=parse(s.backgroundColor);let p=[r1*a1,g1*a1,b1*a1,a1*255];if(over){const o=parse(over);p=[o[0]*o[3]+p[0]*(1-o[3]),o[1]*o[3]+p[1]*(1-o[3]),o[2]*o[3]+p[2]*(1-o[3]),(o[3]+a1*(1-o[3]))*255]}
  return {name:n,tag:e.tagName,visible:e.matches(":focus-visible"),x:r.x,y:r.y,w:r.width,h:r.height,color:s.color,bg:s.backgroundColor,image:s.backgroundImage,fill:p.map(Math.round),exact:p}})}})()`
const run = (keyboard, theme) => async (side, { note, shot, wait, kind }) => {
  const look = (fill) => near(fill, HIGHLIGHT[theme]) ? "highlighted" : near(fill, [0, 0, 0, 0]) ? "plain" : fill
  const field = FIELD[kind === "react" ? "react" : "nsh"]
  await side.waitText("retry.ts", { timeoutMs: 60_000 }); await wait(1500)
  const at = (await side.find(field)).at(-1)
  await side.click({ x: at.x + 60, y: at.y + 10 }); await wait(400)
  // The paste itself is synthetic; the key makes it a paste by keyboard, without it by the mouse menu.
  if (keyboard) { await side.type("a"); await side.press("Backspace"); await wait(200) }
  await side.evaluate(`(()=>{const d=new DataTransfer();d.setData("text/plain",Array.from({length:40},(_,i)=>"pasted line "+i).join("\\n"));let a=document.activeElement;while(a?.shadowRoot?.activeElement)a=a.shadowRoot.activeElement;a.dispatchEvent(new ClipboardEvent("paste",{clipboardData:d,bubbles:true,cancelable:true,composed:true}))})()`)
  for (let i = 0; i < 50 && !await side.evaluate(READ); i++) await wait(100)
  await wait(600)
  const read = async (name) => {
    const got = await side.evaluate(READ)
    if (!got) throw Error(`${name}: no choice on screen`)
    console.log(kind, name, JSON.stringify(got))
    note(`${name}: focused`, got.active)
    note(`${name}: fills`, got.buttons.map((b) => look(b.fill)))
    note(`${name}: heights`, got.buttons.map((b) => Math.round(b.h)))
    await shot(name)
    return got
  }
  await side.hover({ x: 700, y: 250 }); await wait(500)
  const first = await read("opened")
  const inline = first.buttons[1]
  await side.hover({ x: inline.x + inline.w / 2, y: inline.y + inline.h / 2 }); await wait(500); await read("pointer on the other")
  const attach = first.buttons[0]
  await side.hover({ x: attach.x + attach.w / 2, y: attach.y + attach.h / 2 }); await wait(500); await read("pointer on the highlighted")
  await side.hover({ x: 700, y: 250 }); await wait(500)
  await side.press("ArrowRight"); await wait(500); await read("right arrow")
  await side.press("ArrowLeft"); await wait(500); await read("left arrow")
  await side.press("Escape"); await wait(600)
  note("closed by Escape", await side.evaluate(READ) === null)
}
export const scenarios = ["dark", "light"].flatMap((theme) => [
  { name: `mouse-${theme}`, theme, run: run(false, theme) },
  { name: `keyboard-${theme}`, theme, run: run(true, theme) },
])
