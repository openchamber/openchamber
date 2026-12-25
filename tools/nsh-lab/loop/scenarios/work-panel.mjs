// The Work panel by keyboard: a menu opened again, sections reordered, hints of rows under focus.
const active = `(()=>{let a=document.activeElement;while(a?.shadowRoot?.activeElement)a=a.shadowRoot.activeElement;return a?.getAttribute?.("aria-label") || a?.textContent?.trim().slice(0,40) || a?.tagName})()`
const ready = async (side, wait) => { await side.waitText("Issues and PRs", { timeoutMs: 30_000 }); await wait(1500) }
const menu = async (side) => (await side.find({ text: "Select sessions" })).length > 0
export const scenarios = [{ name: "menu again", run: async (side, { note, shot, wait }) => {
  await ready(side, wait)
  await side.click({ label: "Display mode" }); await wait(500); note("opened", await menu(side))
  await side.press("Escape"); await wait(500); note("closed", await menu(side)); note("focus after Escape", await side.evaluate(active))
  await side.press(" "); await wait(500); note("Space opens it again", await menu(side)); await shot("again")
  await side.press("Escape"); await wait(500); await side.press("ArrowDown"); await wait(500); note("Down opens it again", await menu(side))
} }, { name: "sections", run: async (side, { note, shot, wait }) => {
  await ready(side, wait)
  await side.click({ label: "Choose sections" }); await wait(800); await shot("dialog")
  const names = ["Session", "Project", "Usage", "Context sources", "Turn stats", "Subagents", "MCP", "Pinned messages"]
  const order = async () => (await side.texts()).filter(({ text, box }) => names.includes(text.trim()) && box.x > 450 && box.x < 950).sort((a, b) => a.box.y - b.box.y).map(({ text }) => text.trim())
  note("order", await order())
  await side.press("Tab"); await wait(300); note("Tab reaches", await side.evaluate(active))
  // Reordering by key is left out: React lifts the row, but its dialog keeps the arrows and Escape from dnd-kit, so the row never moves and stays lifted.
  const project = (await side.texts()).find(({ text, box }) => text.trim() === "Project" && box.x > 450 && box.x < 950).box
  await side.click({ x: project.x + 5, y: project.y + 5 }); await wait(400); await shot("hidden"); note("Show all offered", (await side.find({ text: "Show all" })).length > 0)
  await side.press("Escape"); await wait(600); note("closed", (await side.find({ text: "Panel sections" })).length === 0); await shot("end")
} }, { name: "row hints", run: async (side, { note, shot, wait }) => {
  await ready(side, wait)
  const shown = async () => new Set((await side.texts()).filter(({ box }) => box.x > 700).map(({ text }) => text.trim()))
  await side.click({ label: "Choose sections" }); await wait(600); await side.press("Escape"); await wait(600); note("focus after closing", await side.evaluate(active))
  const before = await shown()
  for (let step = 0; step < 2; step++) { await side.press("Tab"); await wait(80) }
  await wait(900)
  note("row under focus", await side.evaluate(active))
  note("hint", [...await shown()].some((text) => !before.has(text) && text.startsWith("Share of the prompt read")))
  await shot("hint")
  await side.press("Escape"); await wait(500); note("hint after Escape", [...await shown()].some((text) => text.startsWith("Share of the prompt read")))
} }]
scenarios.push({ name: "rows in other sections", run: async (side, { note, shot, wait }) => {
  await ready(side, wait)
  const rows = async () => (await side.texts()).filter(({ box }) => box.x > 1100 && box.x < 1400 && box.y > 60).sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x).map(({ text }) => text.trim())
  await side.waitText("27 skills", { timeoutMs: 30_000 }); await side.waitText("Prompt cache", { timeoutMs: 30_000 }); await wait(1500)
  for (const [title, inside] of [["Turn stats", "Whole turn"], ["Context sources", "MCP servers"]]) {
    await side.click({ text: title }); await side.waitText(inside, { timeoutMs: 10_000 }); await wait(600)
  }
  note("rows", (await rows()).join("").replaceAll(" ", "")); await shot("open")
} })
scenarios.push({ name: "Tab order", run: async (side, { note, shot, wait }) => {
  await ready(side, wait); await side.waitText("27 skills", { timeoutMs: 30_000 }); await side.waitText("Prompt cache", { timeoutMs: 30_000 }); await wait(1500)
  // The name a screen reader gets. NSH names a row by its texts, without the space between them.
  const name = `(()=>{let a=document.activeElement;while(a?.shadowRoot?.activeElement)a=a.shadowRoot.activeElement;const by=a?.getAttribute("aria-labelledby");const text=by?by.split(" ").map((id)=>document.getElementById(id)?.textContent??"").join(" "):a?.getAttribute("aria-label")||a?.textContent||"";return text.replace(/\\s+/g,"")||"unnamed "+a?.tagName})()`
  await side.click({ label: "Choose sections" }); await wait(600); await side.press("Escape"); await wait(600)
  const stops = [await side.evaluate(name)]
  while (stops.length < 30 && stops.at(-1) !== "Configurepanels") { await side.press("Tab"); await wait(100); stops.push(await side.evaluate(name)) }
  note("stops", stops); await shot("last")
  const back = []
  for (let step = 1; step < stops.length; step++) { await side.press("Tab", ["shift"]); await wait(100); back.push(await side.evaluate(name)) }
  note("Shift+Tab goes back", back.reverse().join() === stops.slice(0, -1).join()); await wait(500); await shot("first")
  await side.press(" "); await wait(800); note("Space opens Sections", (await side.find({ text: "Panel sections" })).length > 0)
  await side.press("Escape"); await wait(600); for (let step = 0; step < 7; step++) { await side.press("Tab"); await wait(100) }
  note("on the rail", await side.evaluate(name)); await side.press("F10", ["shift"]); await wait(600); note("menu", (await side.find({ text: "Move panel to the bottom" })).length > 0); await shot("menu")
  await side.press("Escape"); await wait(500); note("focus after the menu", await side.evaluate(name))
} })
