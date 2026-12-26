// A file from outside the app dropped on the message field, on rows of the file tree and beside them, and a row of the tree dragged onto the message field, with the page layer on and off.
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const NAME = "dropped-note.txt", SECOND = "dropped-list.txt", FOLDER = "dropped-folder"
const FOCUS = `(() => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement; return e?.getAttribute("role") ?? e?.tagName })()`

const withFile = async (act) => {
  const folder = mkdtempSync(join(tmpdir(), "file-drop-")), file = join(folder, NAME)
  const second = join(folder, SECOND), directory = join(folder, FOLDER)
  writeFileSync(file, "hello"); writeFileSync(second, "one\ntwo"); mkdirSync(directory); writeFileSync(join(directory, "in-folder.txt"), "x")
  try { await act(file, second, directory) } finally { rmSync(folder, { recursive: true, force: true }) }
}
const dragging = (side, files, wait) => async (type, at) => {
  await side.page.client.send("Input.dispatchDragEvent", { type, x: Math.round(at.x), y: Math.round(at.y), data: { items: [], files, dragOperationsMask: 1 } })
  await wait(400)
}
// Every file takes this long to read, so what happens meanwhile is the same in each run.
const slowReads = (side, ms) => side.evaluate(`(() => { const read = Blob.prototype.arrayBuffer; Blob.prototype.arrayBuffer = async function () { await new Promise((done) => setTimeout(done, ${ms})); return read.call(this) }; return true })()`)
const away = (w, h) => ({ x: w * 0.4, y: h * 0.4 })
// NSH keeps the message in a field, React in the page's text.
const VALUES = `(() => { const all = (r) => [...r.querySelectorAll("*")].flatMap((e) => [e, ...(e.shadowRoot ? all(e.shadowRoot) : [])]); return all(document).filter((e) => e.matches("textarea, input, [contenteditable]")).map((e) => e.value ?? e.textContent) })()`
const shown = async (side, words) => [...(await side.texts()).map(({ text }) => text), ...await side.evaluate(VALUES)].some((text) => text.includes(words))

const composer = async (side, { note, wait, shot }) => {
  await side.wait({ label: "Send message" }, { timeoutMs: 60_000 }); await wait(6000)
  await withFile(async (file, second, directory) => {
    const send = dragging(side, [file], wait)
    const { w, h } = await side.evaluate("({ w: innerWidth, h: innerHeight })")
    const field = { x: w * 0.6, y: h - 90 }, footer = { x: w * 0.6, y: h - 36 }
    const invites = () => side.count({ contains: "Drop files here to attach" })
    for (const [name, at] of [["the field", field], ["the row of buttons", footer]]) {
      await send("dragEnter", at); await send("dragOver", at)
      note(`${name} invites the file`, await invites()); note(`${name}: where the invitation is`, (await side.find({ contains: "Drop files here to attach" })).map(({ x, y, w, h }) => [x, y, w, h].map(Math.floor))); await shot(`over ${name}`)
      await send("dragOver", away(w, h)); note(`${name} stops when the file leaves`, await invites())
    }
    await send("dragEnter", field); await send("dragOver", field); await send("dragOver", footer)
    note("it keeps inviting on the way from one to the other", await invites())
    await send("drop", footer); await wait(2000)
    note("the invitation is gone after the drop", await invites())
    note("the attachment is there", await shown(side, NAME))
    note("the focus", await side.evaluate(FOCUS)); await shot("dropped")
    const several = dragging(side, [file, second], wait), folder = dragging(side, [directory], wait)
    await several("dragEnter", field); await several("dragOver", field); await several("dragCancel", field)
    note("a cancelled drag attaches nothing", await shown(side, SECOND)); await several("dragOver", away(w, h))
    note("a cancelled drag leaves no invitation", await invites())
    await several("dragEnter", field); await several("dragOver", field); await several("drop", field); await wait(2000)
    note("two files are both there", [await shown(side, NAME), await shown(side, SECOND)])
    await folder("dragEnter", field); await folder("dragOver", field); note("a folder is invited", await invites())
    await folder("drop", field); await wait(2000)
    note("a folder: the invitation is gone", await invites()); note("a folder is attached", await shown(side, FOLDER)); await shot("two files and a folder")
  })
}

const openTree = async (side, wait) => {
  await side.waitText("Issues and PRs", { timeoutMs: 90_000 }); await wait(6000)
  const rail = (await side.find({ labelPrefix: "Files" })).sort((a, b) => b.x - a.x)[0]
  await side.click({ x: rail.cx, y: rail.cy }); await side.waitText("outer", { timeoutMs: 20_000 }); await wait(2500)
  const row = async (text) => { const at = (await side.find({ text })).sort((a, b) => b.x - a.x)[0]; return at && { x: at.x + 20, y: at.cy } }
  if (!(await row("inside.txt"))) { await side.click(await row("outer")); await wait(1500) }
  return row
}

const tree = async (side, { note, wait, shot, state }) => {
  const row = await openTree(side, wait)
  const files = (at) => readdirSync(join(state.project, at)).filter((name) => name.startsWith("dropped-")).sort()
  const { w, h } = await side.evaluate("({ w: innerWidth, h: innerHeight })"), last = h - 60, outside = away(w, h)
  const clean = (at) => { for (const name of files(at)) rmSync(join(state.project, at, name), { recursive: true, force: true }) }
  await withFile(async (file, second, directory) => {
    const send = dragging(side, [file], wait)
    const root = { x: (await row("outer")).x, y: last }
    for (const [name, at, folder] of [["a folder", await row("outer"), "outer"], ["a file in it", await row("inside.txt"), "outer"], ["below the rows", root, "."]]) {
      await send("dragEnter", at); await send("dragOver", at)
      const invitation = async () => (await side.texts()).map(({ text }) => text).filter((text) => /^(Drop|Upload)/.test(text))
      note(`${name}: invites`, await invitation()); await shot(`over ${name}`)
      await send("dragOver", outside); note(`${name}: stops when the file leaves`, await invitation())
      await send("dragEnter", at); await send("dragOver", at); await send("drop", at); await wait(2500)
      note(`${name}: the file arrives`, files(folder)); note(`${name}: nothing is left over it`, await invitation()); await shot(`dropped on ${name}`)
      clean(folder); await wait(1500)
    }
    const folder = await row("outer"), invitation = async () => (await side.texts()).map(({ text }) => text).filter((text) => /^(Drop|Upload)/.test(text))
    const several = dragging(side, [file, second], wait), mixed = dragging(side, [directory, second], wait)
    await several("dragEnter", folder); await several("dragOver", folder); await several("dragCancel", folder); await several("dragOver", outside)
    note("a cancelled drag: nothing arrives", files("outer")); note("a cancelled drag: nothing is left", await invitation())
    await several("dragEnter", folder); await several("dragOver", folder); await several("drop", folder); await wait(2500)
    note("two files arrive", files("outer")); await shot("two files"); clean("outer"); await wait(1500)
    await mixed("dragEnter", folder); await mixed("dragOver", folder); await mixed("drop", folder); await wait(2500)
    note("a folder beside a file: what arrives", files("outer")); note("a folder beside a file: nothing is left", await invitation()); await shot("a folder and a file"); clean("outer"); await wait(1500)
    await slowReads(side, 3000)
    const inside = await row("inside.txt")
    await send("dragEnter", inside); await send("dragOver", inside); await send("drop", inside)
    await side.click(await row("outer")); await wait(1000)
    note("the folder is closed while a drop in it is read", Boolean(await row("inside.txt"))); await wait(5000)
    note("the file of a row that went away arrives", files("outer")); note("nothing says that it failed", await shown(side, "could not be uploaded")); await shot("the row went away"); clean("outer")
  })
}

const mention = async (side, { note, wait, shot }) => {
  const row = await openTree(side, wait)
  const { w, h } = await side.evaluate("({ w: innerWidth, h: innerHeight })"), [send] = await side.find({ label: "Send message" })
  const field = { x: send.cx - 200, y: send.cy - 40 }, hint = () => side.count({ contains: "Drop to insert as mention" })
  const message = async () => [...new Set((await side.evaluate(VALUES)).filter((text) => text.includes("@")))]
  const suggests = () => side.count({ contains: "Enter select" })
  const drag = async (name, to, during) => { const from = await row(name); await side.drag(from, { x: to.x - from.x, y: to.y - from.y, ms: 900, during: async () => { await wait(500); await during?.() } }); await wait(1200) }
  await drag("inside.txt", { x: w * 0.3, y: h * 0.4 }, async () => note("a row over the chat: the field stays as it was", await hint()))
  note("a row let go over the chat adds nothing", await message())
  await drag("inside.txt", field, async () => {
    note("a row over the field: the hint", await hint()); note("a row over the field: where the hint is", (await side.find({ contains: "Drop to insert as mention" })).map(({ x, y, w, h }) => [x + w / 2, y + h / 2].map(Math.round)))
    note("a row over the field: no invitation to attach", await side.count({ contains: "Drop files here to attach" })); await shot("a row over the field")
  })
  note("the hint is gone after the drop", await hint()); note("the row is mentioned", await message()); note("the suggestions open for it", await suggests()); note("the focus", await side.evaluate(FOCUS)); await shot("mentioned")
  await side.type(" look "); await wait(600)
  await drag("outer", field); note("a folder is mentioned after the text", (await message()).some((text) => text.endsWith(" look @outer"))); note("the suggestions open for the folder", await suggests()); await shot("a folder mentioned")
}

const sendWhileRead = async (side, { note, wait, shot }) => {
  await side.wait({ label: "Send message" }, { timeoutMs: 60_000 }); await wait(6000)
  await withFile(async (file) => {
    const send = dragging(side, [file], wait), { w, h } = await side.evaluate("({ w: innerWidth, h: innerHeight })"), field = { x: w * 0.6, y: h - 90 }
    await side.click(field); await side.type("look at this"); await wait(500)
    await slowReads(side, 3000)
    await send("dragEnter", field); await send("dragOver", field); await send("drop", field); await side.press("Enter"); await wait(8000)
    note("the message is sent", (await side.evaluate(VALUES)).every((text) => !text.includes("look at this")))
    note("the message has the file", (await side.texts()).some(({ text }) => text.includes(NAME))); await shot("sent while the file was read")
  })
}

const setup = ({ state }) => {
  mkdirSync(join(state.project, "outer"), { recursive: true })
  writeFileSync(join(state.project, "outer/inside.txt"), "inside\n")
}
export const scenarios = [["on", "chat,files,context"], ["off", "none"]].flatMap(([layer, surface]) => [
  { name: `message field with the layer ${layer}`, query: ({ sessions }) => `?session=${sessions.main}&page-dom=${surface}`, run: composer },
  { name: `file tree with the layer ${layer}`, query: ({ sessions }) => `?session=${sessions.main}&page-dom=${surface}`, setup, run: tree },
  { name: `tree row onto the message field with the layer ${layer}`, query: ({ sessions }) => `?session=${sessions.main}&page-dom=${surface}`, setup, run: mention },
  { name: `sending while a dropped file is read with the layer ${layer}`, query: ({ sessions }) => `?session=${sessions.main}&page-dom=${surface}`, run: sendWhileRead },
])
