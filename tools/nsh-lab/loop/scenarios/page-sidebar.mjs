// The sidebar on page DOM (`?page-dom=shell,sidebar`) against React: folding, rename, drags, scrolling, menus,
// a press after a late engine, and the drawer with held fingers on a phone. The side `tip` plays the engine's own drawing.
const query = ({ kind }) => kind === "tip" ? "?page-dom=none" : "?page-dom=shell,sidebar"
const LEFT = 285
const setup = async ({ state }) => {
  const api = `http://127.0.0.1:${state.server}/api`
  const { data } = await (await fetch(`${api}/session?limit=50`)).json()
  const ids = Object.values(state.sessions), mine = data.filter(({ id }) => ids.includes(id)).map(({ id }) => id)
  const now = Date.now()
  const answer = await fetch(`${api}/session-folders`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
    version: 1, updatedAt: now, collapsedFolderIds: [],
    foldersMap: { [state.project]: [{ id: "f-one", name: "Release work", sessionIds: mine.slice(2, 4), createdAt: now }, { id: "f-two", name: "Later", sessionIds: [], createdAt: now + 1 }] },
  }) })
  if (!answer.ok) throw Error(`folders: ${answer.status} ${await answer.text()}`)
}
const lacks = `JSON.stringify(Array.from(window.frames).flatMap((f) => { try { return [...(f.__pageLacks ?? [])] } catch { return [] } }))`
// A count beside a dot is one text in one app and two in the other.
const list = async (side, bottom = 1100) => (await side.texts()).filter(({ text, box }) => box.x < LEFT && box.y > 40 && box.y < bottom && !/^[•\d\s]+$/.test(text)).map(({ text, box }) => `${text.slice(0, 26)}@${Math.round(box.x)},${Math.round(box.y)}`)
const at = async (side, text, index = 0) => {
  const found = (await side.find({ contains: text })).filter(({ cx }) => cx < LEFT)[index]
  if (!found) throw Error(`nothing says ${text}`)
  return { x: found.cx, y: found.cy }
}
const open = async (side, wait) => { await side.waitText("relay-desk", { timeoutMs: 60_000 }); await wait(5000) }
const move = async (side, wait, from, to, during) => {
  const { client } = side.page
  const send = (type, x, y, buttons) => client.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons, clickCount: type === "mouseMoved" ? 0 : 1 })
  await side.page.mouse("mouseMoved", from); await wait(300)
  await send("mousePressed", from.x, from.y, 1); await wait(60)
  for (let i = 1; i <= 16; i++) { await send("mouseMoved", from.x + (to.x - from.x) * i / 16, from.y + (to.y - from.y) * i / 16, 1); await wait(30) }
  await wait(500); await during?.()
  await send("mouseReleased", to.x, to.y, 0); await wait(900)
}
const away = async (side, wait) => { await side.page.mouse("mouseMoved", { x: 700, y: 420 }); await wait(500) }
const step = (name, run, more = {}) => ({ name, height: 1100, query, setup, ...more, run: async (side, tools) => {
  await open(side, tools.wait)
  const say = async (what) => { tools.note(what, await list(side, more.height)); await tools.shot(what) }
  await run(side, { ...tools, say })
  if (side.kind === "nsh") { const lacking = await side.evaluate(lacks); if (lacking !== "[]") throw Error(`the page lacks ${lacking}`) }
} })
const DEEP = `const all = (r) => [...r.querySelectorAll("*")].flatMap((e) => [e, ...(e.shadowRoot ? all(e.shadowRoot) : [])]);`
const ITEMS = `(() => { ${DEEP} return all(document).filter((e) => /^menuitem/.test(e.getAttribute("role") ?? "") && e.getClientRects().length && !e.closest("[inert]")).map((e) => { return (e.getAttribute("aria-label") || e.textContent).trim().slice(0, 30) }) })()`
const HELD_MS = 2500
const hold = `(() => { if (window !== top) return; const start = WebAssembly.instantiate; let first = true
  WebAssembly.instantiate = async (...given) => { if (first) { first = false; await new Promise((done) => setTimeout(done, ${HELD_MS})) } return start.apply(WebAssembly, given) } })()`
export const scenarios = [
  step("hover and fold", async (side, { wait, say }) => {
    await say("rest")
    await side.page.mouse("mouseMoved", await at(side, "Add a keyboard")); await wait(250); await say("row hover")
    await side.page.mouse("mouseMoved", await at(side, "relay-desk")); await wait(900); await say("project hover")
    await side.click(await at(side, "Release work")); await away(side, wait); await say("folder closed")
    await side.click(await at(side, "relay-desk")); await away(side, wait); await say("project closed")
    await side.click(await at(side, "relay-desk")); await away(side, wait); await say("project open")
    await side.click(await at(side, "In work")); await away(side, wait); await say("section closed")
    await side.click(await at(side, "Show more")); await away(side, wait); await say("more")
  }),
  step("select and rename", async (side, { wait, say, note }) => {
    await side.click(await at(side, "Flaky test")); await away(side, wait); await wait(800); await say("selected")
    const row = await at(side, "Add a keyboard")
    for (const clickCount of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) await side.page.client.send("Input.dispatchMouseEvent", { type, ...row, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount })
    await away(side, wait); await wait(500); await say("renaming")
    await side.press("a", ["ctrl"]); await side.type("Renamed here"); await side.press("Enter"); await wait(1200)
    await say("renamed")
  }),
  step("drag", async (side, { wait, say }) => {
    const row = await at(side, "Add a keyboard"), folder = await at(side, "Later")
    await move(side, wait, row, { x: row.x, y: folder.y }, () => say("over a folder"))
    await away(side, wait); await say("dropped in a folder")
    const from = await at(side, "In work"), to = await at(side, "Projects")
    await move(side, wait, from, { x: from.x, y: to.y + 10 }, () => say("section dragged"))
    await away(side, wait); await say("section dropped")
  }),
  step("scroll", async (side, { wait, say }) => {
    await side.wheel({ x: 140, y: 400 }, { y: 180 }); await away(side, wait); await wait(1200); await say("a bit down")
    await side.wheel({ x: 140, y: 300 }, { y: 1500 }); await away(side, wait); await wait(1200); await say("end")
    await side.wheel({ x: 140, y: 300 }, { y: -3000 }); await away(side, wait); await wait(1200); await say("top")
  }, { height: 620 }),
  step("dark", async (side, { say }) => { await say("dark") }, { theme: "dark" }),
  step("rtl", async (side, { wait, shot, note }) => { await wait(500); note("drawn", true); await shot("rtl") }, { locale: "ar" }),
  step("menus", async (side, { wait, note, shot }) => {
    for (const what of ["Add a keyboard", "relay-desk"]) {
      const row = await at(side, what)
      await side.click(row, { button: "right" }); await wait(700); note(`${what}: menu`, (await side.evaluate(ITEMS)).map((name) => name.replace("Alt + Click", ""))); await shot(`menu of ${what}`)
      await side.press("Escape"); await wait(500); note(`${what}: closed`, await side.evaluate(ITEMS))
    }
  }),
  ...[60, 195].map((x) => ({ name: `phone hold at ${x}`, width: 390, height: 844, touch: true, query, setup, run: async (side, { wait, note, shot }) => {
    const { client } = side.page
    await side.waitText("What are we", { timeoutMs: 60_000 }); await wait(8000)
    await side.click({ label: "Open sessions and projects" }); await wait(2500)
    const row = (await side.find({ contains: "Міграція" })).filter(({ cy }) => cy > 100 && cy < 700)[0]
    await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: row.cy }] }); await wait(700)
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await wait(900)
    note("menu", await side.evaluate(ITEMS)); await shot("menu")
    // A screen reader presses without a finger: at once after the lift, such a click must still count.
    if (x === 195) await side.evaluate(`(() => { ${DEEP} all(document).find((e) => e.getAttribute("role") === "menuitem" && e.textContent.includes("Mark as unread") && e.getClientRects().length).click() })()`)
    else await side.press("Escape")
    await wait(900); note("closed", await side.evaluate(ITEMS))
  } })),
  {
  name: "a press after a late engine", query: () => "?page-dom=shell,sidebar",
  run: async (side, { note, wait }) => {
    const { client } = side.page
    const shown = async () => (await side.texts()).some(({ text, box }) => text === "Archive" && box.x < 285)
    await side.waitText("Archive", { timeoutMs: 60_000 })
    await client.send("Page.addScriptToEvaluateOnNewDocument", { source: hold })
    await side.evaluate("location.reload()").catch(() => undefined)
    await wait(HELD_MS + 4000)
    await side.waitText("Archive", { timeoutMs: 60_000 })
    const [{ cx, cy }] = await side.find({ contains: "Pages" })
    for (const state of ["folded", "unfolded"]) {
      await side.click({ x: cx, y: cy })
      await wait(800)
      note(`Archive while ${state}`, await shown())
    }
  },
},
]
