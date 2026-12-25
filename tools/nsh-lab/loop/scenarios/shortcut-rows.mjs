// The Shortcuts page builds the rows of one window first. Nobody may see the others arrive, also on a tall window or at another font size; Tab goes through the finished page.
const watch = ({ x, y }) => `(() => { window.__rows = new Promise((done) => { const t0 = performance.now(), log = []
  const scroller = () => { let e = document.elementFromPoint(${x}, ${y}); while (e?.shadowRoot) { const n = e.shadowRoot.elementFromPoint(${x}, ${y}); if (!n || n === e) break; e = n }
    while (e && !(e.scrollHeight > e.clientHeight + 200 && /auto|scroll/.test(getComputedStyle(e).overflowY))) e = e.parentElement ?? e.getRootNode().host; return e }
  const tick = () => { const list = window.__kit.texts().filter((t) => t.text === "Edit")
    const box = scroller(), view = box?.getBoundingClientRect() ?? { top: 60, bottom: innerHeight }
    if (list.length) log.push({ at: Math.round(performance.now() - t0), all: list.length, seen: list.filter((t) => t.box.y + t.box.h > view.top && t.box.y < view.bottom).length, bottom: Math.round(view.bottom), long: box?.scrollHeight })
    performance.now() - t0 < 2500 ? requestAnimationFrame(tick) : done(log) }
  requestAnimationFrame(tick) }); return true })()`
const open = async (side, wait) => {
  await side.waitText("Issues and PRs", { timeoutMs: 30_000 }); await wait(3000)
  await side.click({ label: "Settings" }); const search = { sel: "input[placeholder='Search settings']" }
  await side.wait(search); await wait(2000)
  return again(side)
}
const again = async (side) => {
  const [field] = await side.find({ sel: "input[placeholder='Search settings']" }), right = field.x + field.w + 14
  return async (name) => {
    const row = (await side.texts()).find(({ text, box }) => text === name && box.x > field.x - 40 && box.x < right - 40 && box.y > field.y + field.h)
    await side.click({ x: Math.round(row.box.x + 10), y: Math.round(row.box.y + row.box.h / 2) })
    return { x: right + 300, y: field.y + 300 }
  }
}
const arriving = async (side, go, { wait, note, shot, kind }) => {
  const at = await go("Notifications"); await wait(800)
  await side.evaluate(watch(at)); await go("Shortcuts")
  const log = await side.evaluate("window.__rows"), end = log.at(-1)
  console.log(`R ${kind}: first ${JSON.stringify(log[0])} whole ${JSON.stringify(log.find((l) => l.all === end.all))} end ${JSON.stringify(end)} lengths ${[...new Set(log.map((l) => l.long))]}`)
  note("rows in the end", end.all)
  note("rows in view stay the same from the first frame", log.every((l) => l.seen === end.seen))
  note("the scroll length stays the same", end.long > 1000 && log.every((l) => Math.abs(l.long - end.long) <= 3))
  await shot("page")
}
const arrive = async (side, tools) => arriving(side, await open(side, tools.wait), tools)
const sized = (percent) => ({ height: 1500, query: ({ sessions }) => `?session=${sessions.main}&settings=appearance`, run: async (side, tools) => {
  const size = { sel: '[aria-label="Font size percentage"]' }
  await side.wait(size, { timeoutMs: 30_000 }); await tools.wait(1500)
  await side.click(size); await tools.wait(200); await side.press("a", ["ctrl"]); await side.paste(String(percent)); await tools.wait(1500)
  await arriving(side, await again(side), tools)
} })
export const scenarios = [
  { name: "rows arrive", run: arrive },
  { name: "rows arrive on a tall window", height: 1900, run: arrive },
  { name: "rows arrive at 150%", ...sized(150) },
  { name: "rows arrive at 60%", ...sized(60) },
  { name: "rows arrive on a tablet", touch: true, width: 1000, height: 1300, run: arrive },
  { name: "a late row from another page", run: async (side, { wait, note, shot }) => {
    const go = await open(side, wait), at = await go("Notifications"); await wait(800)
    await side.click({ sel: "input[placeholder='Search settings']" }); await side.type("Copy session ID"); await wait(1000)
    await go("Copy session ID"); await wait(2000)
    const row = (await side.texts()).find(({ text, box }) => text === "Copy session ID" && box.x > at.x - 300 && box.y > 60 && box.y < 780)
    await shot("row"); note("in view", Boolean(row))
  } },
  { name: "scroll at once", run: async (side, { wait, note, shot }) => {
    const go = await open(side, wait)
    await go("Notifications"); await wait(800)
    const at = await go("Shortcuts")
    await side.wheel(at, { y: 9000 }); await wait(800)
    note("last rows", (await side.texts()).filter(({ text, box }) => /^(Edit|Clear)$/.test(text) && box.y > 60 && box.y < 760).length)
    note("last shortcut", (await side.texts()).filter(({ box }) => box.x > at.x - 290 && box.x < at.x - 100 && box.y < 780).at(-1)?.text)
    await shot("end")
  } },
  { name: "tab through", run: async (side, { wait, note, shot }) => {
    const go = await open(side, wait)
    const at = await go("Shortcuts"); await wait(1200)
    const field = (await side.find({ sel: "input[placeholder='Search']" })).find(({ x }) => x > at.x - 300)
    await side.click({ x: Math.round(field.cx), y: Math.round(field.cy) }); await wait(300)
    for (let i = 0; i < 70; i++) { await side.press("Tab"); await wait(25) }
    await wait(500)
    const where = await side.evaluate(`(() => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement; const b = e.getBoundingClientRect(); return { y: b.y, label: (e.getAttribute("aria-label") || e.textContent).trim() } })()`)
    const text = (await side.texts()).find(({ text: t, box }) => /[a-z]/.test(t) && !/^(Edit|Clear|Ctrl)/.test(t) && box.x > 440 && Math.abs(box.y + box.h / 2 - where.y - 12) < 6)
    note("focus after 70 tabs", [where.label, text?.text]); await shot("focus")
  } },
]
