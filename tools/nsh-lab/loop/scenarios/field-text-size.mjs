// The text size of a shell command in the composer and of the two address fields in Settings, General.
const size = (words) => `(()=>{const all=(n,o=[])=>{for(const e of n.querySelectorAll("*")){o.push(e);if(e.shadowRoot)all(e.shadowRoot,o)}return o};
const found=all(document).filter((e)=>e.getClientRects().length&&(e.placeholder??"").includes(${JSON.stringify(words)})||[...e.childNodes].some((c)=>c.nodeType===3&&c.data.includes(${JSON.stringify(words)}))||(e.localName==="textarea"&&e.value.includes(${JSON.stringify(words)})));
return [...new Set(found.filter((e)=>e.getBoundingClientRect().width>0).map((e)=>getComputedStyle(e).fontSize))].join()})()`
const PROXY_BOX = `(()=>{const all=(n,o=[])=>{for(const e of n.querySelectorAll("*")){o.push(e);if(e.shadowRoot)all(e.shadowRoot,o)}return o};
let e=all(document).find((e)=>e.placeholder==="http://127.0.0.1:7890");while(e&&e.getBoundingClientRect().height<32)e=e.assignedSlot??e.parentElement??e.getRootNode().host??null;
const b=e?.getBoundingClientRect();return b?[b.x,b.width,b.height].map(Math.round).join():null})()`
const read = async (side, words) => { const found = await side.evaluate(size(words)); if (!found) throw Error(`"${words}" is not on the page`); return found }
const settings = (name, more) => ({
  name, theme: "dark", height: 1500, query: ({ sessions }) => `?session=${sessions.main}&settings=general`, ...more,
  run: async (side, { note, shot, wait }) => {
    await side.waitText("Proxy", { timeoutMs: 60_000 }); await wait(3000)
    note("OpenCode path", await read(side, ".bun/bin/open")); note("proxy address", await read(side, "http://127.0.0.1:7890")); note("proxy field", await side.evaluate(PROXY_BOX)); await shot("fields")
  },
})
export const scenarios = [
  settings("settings", {}), settings("settings on a tablet", { touch: true, width: 1000 }),
  { name: "shell command", theme: "dark", run: async (side, { note, shot, wait }) => {
    await side.waitText("relay-desk", { timeoutMs: 60_000 }); await wait(4000)
    await side.click({ x: 660, y: 805 }); await wait(400); await side.type("!"); await wait(400)
    await side.type("ls -la"); await wait(500)
    note("typed", await read(side, "ls -la")); await shot("typed")
  } },
]
