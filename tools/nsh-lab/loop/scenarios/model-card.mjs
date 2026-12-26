// The card over the composer's model button: it stays while the pointer is on it and goes when the pointer leaves.
const go = async (side, wait, from, to, step = 10) => {
  const n = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / step))
  for (let i = 1; i <= n; i++) { await side.page.mouse("mouseMoved", { x: from.x + (to.x - from.x) * i / n, y: from.y + (to.y - from.y) * i / n }); await wait(16) }
}
const press = async (side, at) => { await side.page.mouse("mousePressed", at, { button: "left", buttons: 1, clickCount: 1 }); await side.page.mouse("mouseReleased", at, { button: "left", buttons: 0, clickCount: 1 }) }
const start = async (side, tools) => {
  const { wait, note } = tools
  await side.waitText("Issues and PRs", { timeoutMs: 30_000 }); await wait(2500)
  let spot
  for (let i = 0; i < 40 && !spot; i++) {
    const all = await side.find({ contains: "Sonnet" }); console.log("targets", all.map(({ cx, cy }) => [Math.round(cx), Math.round(cy)].join()).join(" "))
    spot = all.filter(({ cy }) => cy > 740).at(-1); if (!spot) await wait(250)
  }
  const at = { x: spot.cx, y: spot.cy }, off = { x: 640, y: 400 }
  const text = async (what) => (await side.texts()).find((t) => what.test(t.text.trim()))
  const card = async () => (await text(/^capabilities$/i))?.box
  const open = async () => { await go(side, wait, off, at, 40); await wait(100); await side.page.mouse("mouseMoved", { x: at.x + 4, y: at.y }); await wait(1300); return card() }
  const away = async (from) => { await go(side, wait, from, off, 60); await wait(700) }
  return { at, off, text, card, open, away, say: async (name) => note(name, !!await card()) }
}
export const scenarios = [
  { name: "reach", run: async (side, tools) => {
    const { wait, note, shot } = tools, { at, off, text, card, open, away, say } = await start(side, tools)
    await go(side, wait, off, at, 60); await wait(350); await say("shown before 600 ms")
    await wait(1000); const box = await card()
    const known = async () => { const row = (await text(/^knowledge$/i))?.box; return (await side.texts()).find((t) => row && Math.abs(t.box.y - row.y) < 5 && t.box.x > row.x + 60 && t.box.x < row.x + 260)?.text }
    // Either app may still wait for the model's details when its card opens.
    for (let i = 0; box && i < 100 && !/\d{4}/.test(await known() ?? ""); i++) await wait(100)
    note("opens", !!box); await shot("open"); if (!box) return
    note("knowledge", await known())
    const name = await text(/^release$/i), inside = { x: box.x + 20, y: box.y + 40 }
    note("card stands over its button", Math.abs(box.x - at.x) < 100 && box.y < at.y - 300 && name?.box.y < at.y)
    await go(side, wait, at, { x: at.x, y: inside.y }, 6); await go(side, wait, { x: at.x, y: inside.y }, inside); await wait(1200); await say("stays on the card"); await shot("inside")
    await press(side, inside); await wait(500); await say("stays after a click on it")
    await go(side, wait, inside, { x: at.x, y: inside.y }); await go(side, wait, { x: at.x, y: inside.y }, at, 6); await wait(700); await say("stays back on the button")
    await go(side, wait, at, inside, 6); await wait(300); await say("stays on the way up again")
    const badge = { x: box.x + 10, y: box.y + 33 }
    await go(side, wait, inside, badge); await wait(1000)
    const title = await side.evaluate(`(()=>{let e=document.elementFromPoint(${badge.x},${badge.y});for(;e;e=e.parentElement){const t=e.getAttribute("title");if(t)return t}return null})()`)
    note("badge hint", title ?? (await text(/^tool calling$/i))?.text ?? null); await say("card under a badge hint"); await shot("badge")
    await go(side, wait, badge, { x: inside.x + 420, y: inside.y }, 30); await wait(400); await say("after leaving the card sideways"); await shot("left")
  } },
  { name: "leave", run: async (side, tools) => {
    const { wait, note } = tools, { at, off, open, away, say } = await start(side, tools)
    note("opens", !!await open()); await go(side, wait, at, { x: at.x, y: at.y + 60 }, 10); await wait(400); await say("after leaving the button down")
    await go(side, wait, { x: at.x, y: at.y + 60 }, off, 60)
    note("opens again", !!await open()); await go(side, wait, at, { x: at.x - 260, y: at.y }, 20); await wait(400); await say("after leaving the button sideways")
  } },
  { name: "press", run: async (side, tools) => {
    const { wait, note, shot } = tools, { at, text, open, say, away } = await start(side, tools), menu = async () => (await side.texts()).some(({ text }) => /navigate/i.test(text)), place = async () => { const b = (await text(/^capabilities$/i))?.box; return b ? Math.abs(b.x - at.x) < 60 : false }
    note("opens", !!await open()); await press(side, at); await wait(900); note("card over the button after a click", await place()); note("menu after one click", await menu()); await shot("menu")
    await side.press("Escape"); await wait(900); await say("card after the menu closes"); note("menu after Escape", await menu())
    await away(at)
    note("opens again", !!await open()); await side.press("Escape"); await wait(600); await say("card after Escape"); note("menu after the second Escape", await menu())
    await wait(900); await say("card 1.5 s after Escape")
  } },
  { name: "walk", run: async (side, tools) => {
  const { wait, note, shot } = tools
  await side.waitText("Issues and PRs", { timeoutMs: 30_000 }); await wait(2500)
  const at = { x: 1250, y: 600 }
  await side.page.mouse("mouseMoved", at); await side.page.mouse("mousePressed", at, { button: "left", buttons: 1, clickCount: 1 }); await side.page.mouse("mouseReleased", at, { button: "left", buttons: 0, clickCount: 1 })
  const card = async () => (await side.texts()).find((t) => /^capabilities$/i.test(t.text.trim()))?.box
  const focused = () => side.evaluate(`(()=>{let e=document.activeElement;while(e?.shadowRoot?.activeElement)e=e.shadowRoot.activeElement;const r=e?.getBoundingClientRect();return e?[e.tagName,(e.getAttribute("aria-label")||e.textContent||"").slice(0,40),Math.round(r.x),Math.round(r.y)].join("|"):null})()`)
  const trail = []; let box
  for (let i = 0; i < 40; i++) {
    await side.press("Tab", ["shift"]); await wait(250); trail.push(await focused())
    const last = trail.at(-1) ?? ""
    if (/Sonnet/.test(last)) { await wait(900); box = await card(); break }
    if (/TEXTAREA|contenteditable/i.test(last)) break
  }
  console.log(side.name ?? "side", JSON.stringify(trail))
  note("last focus", trail.at(-1)?.split("|").slice(1, 2).join()); note("trail", trail.map((one) => one?.split("|")[1]).join(" ; ")); note("card on keyboard focus", !!box); await shot("focus")
  if (box) { await side.press("Escape"); await wait(600); note("card after Escape", !!await card()) }
} },
]
