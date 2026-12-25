// Settings controls by keyboard and by size: a focused checkbox shows a fill and no ring, the voice sliders take presses at both ends.
const SEARCH = { sel: "input[placeholder='Search settings']" }
const MUTE = "Mute mobile push while desktop is active"
const FOCUSED = `(() => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement; return e?.getAttribute("aria-label") })()`
const open = async (side, wait, section) => {
  await side.waitText("Issues and PRs", { timeoutMs: 30_000 }); await wait(1500)
  await side.click({ label: "Settings" }); await side.wait(SEARCH); await wait(1500)
  const [field] = await side.find(SEARCH)
  const { box } = (await side.texts()).find(({ text, box }) => text === section && box.x < field.x + field.w && box.y > field.y)
  await side.click({ x: Math.round(box.x + 10), y: Math.round(box.y + box.h / 2) }); await wait(2500)
}
const sliders = async (side, { note, shot, wait }) => {
  const line = async (label) => (await side.texts()).filter(({ text }) => text.trim() === label).at(-1).box
  const row = await line("Speech pitch")
  const { x: start } = await line("Speech volume").then(({ x, w }) => ({ x: x + w + 12 }))
  const middle = row.y + row.h / 2
  const value = async () => (await side.texts()).filter(({ text, box }) => /^[\d.]+$/.test(text.trim()) && box.x > row.x + 100 && Math.abs(box.y + box.h / 2 - middle) < 8).map(({ text }) => text.trim())
  const percent = (await side.texts()).filter(({ text, box }) => text.trim() === "100%" && box.x > row.x + 100).map(({ box }) => Math.round(box.h / 4))
  note("100% stands in one line", percent.length === 1)
  await shot("sliders")
  const end = (await side.texts()).find(({ text, box }) => text.trim() === "1.0" && Math.abs(box.y + box.h / 2 - middle) < 8).box
  const last = end.x + end.w - 42 - 12
  for (const [name, x] of [["start", start + 3], ["end", last - 3], ["middle", (start + last) / 2]]) {
    await side.click({ x: Math.round(x), y: Math.round(middle) }); await wait(400); note(`pressed at the ${name}`, await value())
  }
  await shot("pressed")
}
export const scenarios = [
  { name: "checkbox", height: 1000, run: async (side, { note, shot, wait }) => {
    await open(side, wait, "Notifications")
    const [box] = await side.find({ label: MUTE })
    await side.click({ x: Math.round(box.cx), y: Math.round(box.cy) }); await wait(600)
    for (let i = 0; i < 70 && await side.evaluate(FOCUSED) !== MUTE; i++) { await side.press("Tab"); await wait(60) }
    await wait(1000); note("focused", await side.evaluate(FOCUSED)); await shot("focused")
  } },
  { name: "slider", height: 1000, run: async (side, tools) => { await open(side, tools.wait, "Voice"); await sliders(side, tools) } },
  { name: "tablet slider", width: 1024, height: 1000, touch: true, query: ({ sessions }) => `?session=${sessions.main}&settings=voice`, run: async (side, tools) => {
    await side.waitText("Speech pitch", { timeoutMs: 30_000 }); await tools.wait(1500); await sliders(side, tools)
  } },
]
