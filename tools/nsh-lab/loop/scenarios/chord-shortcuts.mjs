// The first key of a two-key shortcut waits: what the second key does, Escape over an open menu, and a page that has just loaded.
const HELP = "Keyboard shortcuts"
const opened = async (side, wait) => { for (let n = 0; n < 12; n++) { if (await side.count({ role: "dialog" })) return true; await wait(150) } return false }
const ready = async (side, wait) => { await side.wait({ label: "Start dictation" }, { timeoutMs: 40_000 }); await wait(3000) }
const menuOpen = async (side) => (await side.count({ role: "menu" })) > 0

export const scenarios = [
  { name: "right after a load", width: 1454, height: 900, run: async (side, { wait, state, note }) => {
    for (let round = 0; round < 3; round++) {
      await side.open(state, `?session=${state.sessions.main}`)
      await side.wait({ label: "Start dictation" }, { timeoutMs: 40_000 })
      await side.press("k", ["ctrl"]); await wait(400); await side.press("h")
      note(`load ${round}: ${HELP}`, await opened(side, wait))
      await side.press("Escape"); await wait(600)
    }
  } },
  { name: "escape with a menu open", width: 1454, height: 900, run: async (side, { wait, note }) => {
    await ready(side, wait)
    await side.click({ label: "Display mode" }); await wait(900); note("menu", await menuOpen(side))
    await side.press("k", ["ctrl"]); await wait(300); await side.press("Escape"); await wait(700)
    note("menu after the first key and Escape", await menuOpen(side))
    await side.press("h"); note("opened by H alone", await opened(side, wait))
  } },
  { name: "another key in between", width: 1454, height: 900, run: async (side, { wait, note }) => {
    await ready(side, wait)
    await side.press("k", ["ctrl"]); await wait(200); await side.press("w"); await wait(200); await side.press("h")
    note("opened", await opened(side, wait))
  } },
  { name: "typing after the first key", width: 1454, height: 900, run: async (side, { wait, note }) => {
    await ready(side, wait)
    const box = (await side.controls()).find(({ label }) => label === "Start dictation").box
    await side.click({ x: box.x - 400, y: box.y - 40 }); await wait(400)
    await side.press("k", ["ctrl"]); await wait(200)
    for (const key of ["w", "i", "t", "h"]) { await side.press(key); await wait(60) }
    await wait(800); note("dialog", await side.count({ role: "dialog" }) > 0)
    note("typed", (await side.texts()).some(({ text }) => text.trim() === "with"))
  } },
  { name: "escape in the message field", width: 1454, height: 900, run: async (side, { wait, note }) => {
    await ready(side, wait)
    const { box } = (await side.controls()).find(({ label }) => label === "Start dictation")
    await side.click({ x: box.x - 400, y: box.y - 40 }); await wait(400)
    await side.press("k", ["ctrl"]); await wait(200); await side.press("Escape"); await wait(300); await side.type("still here"); await wait(500)
    note("typed", (await side.texts()).some(({ text }) => text.trim() === "still here"))
  } },
]
