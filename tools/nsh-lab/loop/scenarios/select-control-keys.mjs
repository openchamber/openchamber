// Control+N and Control+P move through an open select list as the arrows do, and all of them stop at its ends.
const LABEL = "Auto-close inactive work"
const VALUE = `(()=>{const all=(n,o=[])=>{for(const e of n.querySelectorAll("*")){o.push(e);if(e.shadowRoot)all(e.shadowRoot,o)}return o};
return all(document).filter((e)=>e.getAttribute("role")==="combobox"&&e.getAttribute("aria-label")===${JSON.stringify(LABEL)}).map((e)=>{const b=e.getBoundingClientRect();return {is:[e.textContent,e.getAttribute("aria-expanded")],x:b.x+b.width/2,y:b.y+b.height/2}})[0]??null})()`
const list = async (side) => { const found = await side.evaluate(VALUE); if (!found) throw Error("the list is gone"); return found }
// Chrome on Linux keeps Control+N for a new window, so the page gets it as an event of its own.
const press = (side, key) => key.length > 1 ? side.press(key) : key === "p" ? side.press("p", ["ctrl"]) : side.evaluate(`(()=>{let at=document.activeElement;while(at?.shadowRoot?.activeElement)at=at.shadowRoot.activeElement;
for(const type of ["keydown","keyup"])(at??document.body).dispatchEvent(new KeyboardEvent(type,{key:"n",code:"KeyN",keyCode:78,ctrlKey:true,bubbles:true,composed:true,cancelable:true}))})()`)
const until = async (side, wait, what, ready) => {
  for (let turn = 0; turn < 40; turn++) { if (ready((await list(side)).is)) return; await wait(250) }
  throw Error(what)
}
export const scenarios = [["select keys", ""], ["select keys on page DOM", "&page-dom=settings"]].map(([name, more]) => ({ name, height: 1500, query: ({ sessions }) => `?session=${sessions.main}&settings=sessions${more}`, run: async (side, { note, shot, wait }) => {
  await side.waitText(LABEL, { timeoutMs: 60_000 }); await wait(3000)
  note("at first", (await list(side)).is)
  for (const [presses, keys] of [["N N", ["n", "n"]], ["N N P", ["n", "n", "p"]], ["P", ["p"]], ["past the end", ["End", "n", "ArrowDown"]], ["past the start", ["Home", "p", "ArrowUp"]]]) {
    const { is: [before], x, y } = await list(side); await side.click({ x, y })
    await until(side, wait, "the list did not open", ([, open]) => open === "true"); await wait(2000)
    for (const key of keys) { await press(side, key); await wait(500) }
    await shot(presses); await side.press("Enter")
    await until(side, wait, "nothing was chosen", ([now, open]) => open === "false" && now !== before); await wait(500)
    note(`${presses}: chosen`, (await list(side)).is)
  }
} }))
