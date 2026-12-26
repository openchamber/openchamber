// The theme list of Settings > Appearance opens with the chosen theme in view when Settings starts on that page, and the reader's
// own scroll stays. The phone's list of Settings pages comes back to its place after each search, also the second time, and keeps
// the reader's place when the window changes its height. Page layer on and off.
const LIST = `document.querySelector("[role=listbox]")`
const CHOSEN = `(() => { const box = ${LIST}, hit = [...box.querySelectorAll("[role=option]")].find((e) => e.textContent.trim() === "OpenChamber"), r = hit.getBoundingClientRect(), at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
  return Boolean(at) && at !== document.body && (hit.contains(at) || at.contains(hit) && !at.contains(box)) })()`
const PAGES = `[...document.querySelectorAll("*")].filter((e) => e.clientHeight > 150 && e.scrollHeight > e.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(e).overflowY) && /Agents/.test(e.textContent) && /Appearance/.test(e.textContent) && !/Color mode/.test(e.textContent)).at(-1)`
const FIELD = { sel: "input[placeholder='Search settings']" }
const search = (surface) => ({
  name: `Settings search page-dom ${surface}`, expectedConsole: () => true, touch: true, width: 390, height: 600, query: () => `?settings=appearance&page-dom=${surface}`,
  run: async (side, { note, wait, shot }) => {
    await side.waitText("Color mode", { timeoutMs: 100_000 }); await wait(3000)
    await side.click({ label: "Back to settings" }); await wait(1500)
    const at = () => side.evaluate(`Math.round((${PAGES}?.scrollTop ?? -1) / 10) * 10`)
    for (const [turn, top] of [["first", 120], ["second", 200]]) {
      await side.evaluate(`${PAGES}.scrollTop = ${top}`); await wait(600)
      const [field] = await side.find(FIELD)
      await side.click({ x: field.x + field.w / 2, y: field.y + field.h / 2 }); await side.type("mcp"); await wait(900)
      note(`${turn} search is on`, await at())
      for (let i = 0; i < 3; i++) await side.press("Backspace")
      await wait(900); note(`${turn} search over`, await at()); await shot(turn)
    }
    await side.evaluate(`${PAGES}.scrollTop = 60`); await wait(500)
    await side.page.client.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 560, deviceScaleFactor: 1, mobile: true }); await wait(900)
    note("place after a smaller window", await at())
  },
})
export const scenarios = [...["settings", "none"].flatMap((surface) => [true, false].map((wide) => ({
  name: `${wide ? "desktop" : "phone"} page-dom ${surface}`, expectedConsole: () => true, ...(wide ? { height: 900 } : { touch: true, width: 390, height: 844 }),
  query: () => `?settings=appearance&page-dom=${surface}`,
  run: async (side, { note, wait, shot }) => {
    await side.waitText("Color mode", { timeoutMs: 100_000 }); await wait(4000)
    note("the chosen theme shows", await side.evaluate(CHOSEN)); await shot("open")
    if (wide) return
    await side.evaluate(`(() => { let e = ${LIST}; while (e && e.scrollHeight <= e.clientHeight + 1) e = e.parentElement; e.scrollTop = 0 })()`); await wait(1500)
    note("a scroll back to the top stays", await side.evaluate(CHOSEN))
  },
}))), ...["settings", "none"].map(search)]
