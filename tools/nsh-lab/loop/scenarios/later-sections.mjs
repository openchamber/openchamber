// A second opening of General and Sessions builds the sections below the visible edge after the page shows. Nobody may see that: the view and the scroll length stay as they are from the first frame, a wheel and a search reach the finished page.
const watch = ({ x, y }, first) => `(() => { window.__page = new Promise((done) => { const t0 = performance.now(), log = []
  const scroller = () => { let e = document.elementFromPoint(${x}, ${y}); while (e?.shadowRoot) { const n = e.shadowRoot.elementFromPoint(${x}, ${y}); if (!n || n === e) break; e = n }
    while (e && !(e.scrollHeight > e.clientHeight + 100 && /auto|scroll/.test(getComputedStyle(e).overflowY))) e = e.parentElement ?? e.getRootNode().host; return e }
  const tick = () => { const box = scroller(), view = box?.getBoundingClientRect()
    const list = view ? window.__kit.texts().filter((t) => t.box.x >= view.left) : []
    if (list.some((t) => t.text === ${JSON.stringify(first)})) log.push({ at: Math.round(performance.now() - t0), all: list.filter((t) => t.box.y >= view.top).length, long: box.scrollHeight,
      seen: list.filter((t) => t.box.y >= view.top && t.box.y + t.box.h < view.bottom).map((t) => t.text + "@" + Math.round(t.box.y)).join("|") })
    performance.now() - t0 < 2500 ? requestAnimationFrame(tick) : done(log) }
  requestAnimationFrame(tick) }); return true })()`
const LAST = { General: ["Message stream transport", "Privacy", "Send anonymous usage reports"], Sessions: ["Compaction", "Prompt cache"] }
const PAGES = [["General", "OpenChamber Tools"], ["Sessions", "New sessions"]]
const open = async (side, wait) => {
  await side.waitText("Issues and PRs", { timeoutMs: 60_000 }); await wait(3000)
  await side.click({ label: "Settings" }); const search = { sel: "input[placeholder='Search settings']" }
  await side.wait(search); await wait(2000)
  return goer(side)
}
const goer = async (side) => {
  const [field] = await side.find({ sel: "input[placeholder='Search settings']" }), right = field.x + field.w + 14
  return async (name) => {
    const row = (await side.texts()).find(({ text, box }) => (text === name || (text.endsWith("…") && name.startsWith(text.slice(0, -1)))) && box.x > field.x - 40 && box.x < right - 40 && box.y > field.y + field.h)
    await side.click({ x: Math.round(row.box.x + 10), y: Math.round(row.box.y + row.box.h / 2) })
    return { x: right + 300, y: field.y + 300 }
  }
}
const arriving = async (side, go, { wait, note, shot, kind }, compared = true) => {
  for (const [name, first] of PAGES) {
    await go(name); await wait(2500)
    const at = await go("Notifications"); await wait(1000)
    await side.evaluate(watch(at, first)); await go(name)
    const log = await side.evaluate("window.__page"), end = log.at(-1), late = log.find((l) => l.all === end.all)
    console.log(`R ${kind} ${name}: first ${log[0].at} ms ${log[0].all} texts, whole ${late.at} ms ${end.all} texts, lengths ${[...new Set(log.map((l) => l.long))]}, views ${new Set(log.map((l) => l.seen)).size}`)
    const changed = log.find((l) => l.seen !== end.seen)
    if (kind !== "react" && changed) throw Error(`${name}: the view changed after the first frame: ${changed.seen}\n${end.seen}`)
    if (kind !== "react" && log.some((l) => Math.abs(l.long - end.long) > 1)) throw Error(`${name}: the scroll length changed`)
    if (compared) note(`${name}: scroll length`, end.long)
    else note(`${name}: long`, end.long > 1500)
    await shot(name.toLowerCase())
  }
}
const arrive = async (side, tools) => arriving(side, await open(side, tools.wait), tools)
export const scenarios = [
  { name: "sections arrive", height: 1000, run: arrive },
  { name: "sections arrive on a tall window", height: 1900, run: arrive },
  { name: "sections arrive on a tablet", touch: true, width: 1000, height: 1300, run: async (side, tools) => arriving(side, await open(side, tools.wait), tools, false) },
  { name: "sections arrive at 150%", height: 1500, query: ({ sessions }) => `?session=${sessions.main}&settings=appearance`, run: async (side, tools) => {
    const size = { sel: '[aria-label="Font size percentage"]' }
    await side.wait(size, { timeoutMs: 60_000 }); await tools.wait(1500)
    await side.click(size); await tools.wait(200); await side.press("a", ["ctrl"]); await side.paste("150"); await tools.wait(1500)
    await arriving(side, await goer(side), tools)
  } },
  { name: "scroll at once", height: 1000, run: async (side, { wait, note, shot }) => {
    const go = await open(side, wait)
    for (const [name] of PAGES) {
      await go(name); await wait(2500); await go("Notifications"); await wait(1000)
      const at = await go(name)
      await side.wheel(at, { y: 9000 }); await wait(1000)
      note(`${name}: last texts`, (await side.texts()).filter(({ box }) => box.x > at.x - 290 && box.y > 500 && box.y < 900).map(({ text }) => text).filter((text) => LAST[name].includes(text)))
      await shot(`end-${name.toLowerCase()}`)
    }
  } },
  { name: "a late setting from another page", height: 1000, run: async (side, { wait, note, shot }) => {
    const go = await open(side, wait)
    await go("General"); await wait(2500); const at = await go("Notifications"); await wait(1000)
    await side.click({ sel: "input[placeholder='Search settings']" }); await side.type("anonymous usage"); await wait(1000)
    await go("Send anonymous usage reports"); await wait(2500)
    note("in view", (await side.texts()).some(({ text, box }) => text === "Send anonymous usage reports" && box.x > at.x - 300 && box.y > 60 && box.y < 930)); await shot("setting")
  } },
]
