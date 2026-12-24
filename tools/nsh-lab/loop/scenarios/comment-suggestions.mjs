// Emoji (:smile) and snippet (#name) suggestions in the comment field over a chat answer and in a changed file's comment.
const ACTIVE = `let a=document.activeElement;while(a?.shadowRoot?.activeElement)a=a.shadowRoot.activeElement;`
const read = (side) => side.evaluate(`(()=>{${ACTIVE}const v=a?.cmView?.view??a?.cmTile?.view;return v?[v.state.doc.toString(),v.state.selection.main.from]:[a?.value,a?.selectionStart]})()`)
const fieldBox = (side) => side.evaluate(`(()=>{${ACTIVE}const b=a.getBoundingClientRect(),c=getComputedStyle(a);return [b.left+parseFloat(c.paddingLeft),b.top+parseFloat(c.paddingTop)]})()`)

const suggest = async (side, name, { note, wait, shot }) => {
  const field = await fieldBox(side)
  await side.type("nice :smil"); await wait(900); await side.type("e"); await wait(900)
  await shot(`${name}-emoji`)
  const row = (await side.find({ text: ":smile:" })).at(0)
  note(`${name} emoji row from the field`, row ? [Math.round((row.x - field[0]) / 4), Math.round((row.y - field[1]) / 4)] : null)
  await side.press("ArrowDown"); await wait(200); await side.press("ArrowUp"); await wait(200)
  await side.press("Enter"); await wait(500); note(`${name} after Enter`, await read(side))
  await side.type("#zz"); await wait(900); await shot(`${name}-snippet`)
  note(`${name} offers a new snippet`, (await side.find({ contains: "Create #zz" })).length > 0)
  await side.press("Escape"); await wait(400); note(`${name} after Escape`, await read(side))
  await side.type(" b"); await wait(300); note(`${name} typed on`, await read(side))
  await side.press("Home"); await side.type(":smil"); await wait(500); await side.type("e"); await wait(900)
  await side.press("Enter"); await wait(500); note(`${name} picked before the text`, await read(side))
  await side.press("End"); await side.type(" #qq"); await wait(900)
}
const inField = (side) => side.evaluate(`(()=>{${ACTIVE}return (a?.cmView?.view??a?.cmTile?.view)?.state.doc.toString().includes("#qq")??a?.value?.includes("#qq")??false})()`)

export const scenarios = [{ name: "chat", run: async (side, tools) => {
  const { note, wait } = tools
  await side.waitText("пауза між повторами", { timeoutMs: 30_000 }); await wait(1500)
  const line = (await side.find({ contains: "пауза між повторами" })).at(-1)
  await side.drag({ x: line.x + 4, y: line.y + 8 }, { x: 120 }); await wait(1200)
  await side.click({ text: "Comment" }); await wait(800)
  note("the comment has the focus", (await fieldBox(side))[1] < 600)
  await suggest(side, "chat", tools)
  await side.press("Tab"); await wait(500); note("Tab without a snippet leaves the field", !(await inField(side)))
  note("the list closed", (await side.find({ contains: "Create #qq" })).length === 0)
} }, { name: "long", run: async (side, { note, wait, shot }) => {
  await side.waitText("пауза між повторами", { timeoutMs: 30_000 }); await wait(1500)
  const line = (await side.find({ contains: "пауза між повторами" })).at(-1)
  await side.drag({ x: line.x + 4, y: line.y + 8 }, { x: 120 }); await wait(1200)
  await side.click({ text: "Comment" }); await wait(800)
  const attach = async () => { const [field, send] = [await fieldBox(side), (await side.find({ label: "Attach" })).at(0)]; return send ? [Math.round((send.x - field[0]) / 4), Math.round((send.y - field[1]) / 4)] : null }
  await side.type("One line"); await wait(700); note("attach from the field, one line", await attach())
  await side.type(" that grows and grows until the text needs a second line"); await wait(900)
  await shot("long"); note("attach from the field, wrapped", await attach())
} }, { name: "file", run: async (side, tools) => {
  const { note, wait } = tools
  await side.waitText("3 files changed", { timeoutMs: 30_000 }); await wait(1500)
  await side.click({ text: "3 files changed" }); await side.waitText("Revert all", { timeoutMs: 30_000 }); await wait(1500)
  await side.hover({ x: 1000, y: 237 }); await wait(400)
  await side.click({ x: 1282, y: 237 }); await wait(1200)
  note("the comment has the focus", (await fieldBox(side))[0] > 780)
  await suggest(side, "file", tools)
  await side.press("Enter"); await wait(900); note("Enter without a snippet attaches the comment", !(await inField(side)))
  note("the list closed", (await side.find({ contains: "Create #qq" })).length === 0)
} }]
