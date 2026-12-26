// The menu behind More in the phone's sessions drawer: its items and their places, the arrow keys, Escape,
// and that a chosen page opens.
const SESSIONS = { label: "Open sessions and projects" }
const items = (side) => side.evaluate(`JSON.stringify([...document.querySelectorAll('[role="menuitem"]')].map((e) => [e, e.getBoundingClientRect()]).filter(([, r]) => r.width > 0)
  .map(([e, r]) => { const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); let n = w.nextNode(); while (n && !n.data.trim()) n = w.nextNode(); const words = document.createRange(); if (n) words.selectNodeContents(n)
    return [e.textContent.trim(), Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height), "text at", n ? Math.round(words.getBoundingClientRect().x) : null] }))`)
const drawerOpen = (side) => side.evaluate(`[...document.querySelectorAll('[aria-label="New chat"], [role="button"], button')].some((e) => { const r = e.getBoundingClientRect(); return /^New chat$/.test(e.textContent.trim()) && r.width > 0 && r.x >= 0 && r.x < innerWidth && getComputedStyle(e).visibility === "visible" })`)
const focused = (side) => side.evaluate(`(() => { const e = document.activeElement, id = e?.getAttribute("aria-activedescendant"); return ((id && document.getElementById(id)) || e)?.textContent?.trim().slice(0, 40) ?? "" })()`)
export const scenarios = [{
  name: "phone More menu", touch: true, width: 390, height: 844,
  run: async (side, { note, wait, shot }) => {
    await side.wait(SESSIONS, { timeoutMs: 30_000 })
    await wait(3000)
    await side.click(SESSIONS)
    await wait(1500)
    await side.click({ label: "More" })
    await wait(700)
    const open = await items(side)
    if (open === "[]") throw new Error("More opened no menu")
    note("items", open)
    await shot("menu")
    await side.press("ArrowDown")
    await wait(100)
    await side.press("ArrowDown")
    await wait(100)
    note("item reached by the arrow keys", await focused(side))
    await side.press("Escape")
    await wait(700)
    note("items after Escape", await items(side))
    note("drawer after Escape", await drawerOpen(side))
    if (!await drawerOpen(side)) { await side.click(SESSIONS); await wait(1500) }
    await side.click({ label: "More" })
    await wait(700)
    await side.click({ text: "Archive" })
    await wait(1500)
    note("items after choosing Archive", await items(side))
    note("the archive is on screen", await side.evaluate(`[...document.querySelectorAll("*")].some((e) => { const r = e.getBoundingClientRect(); return e.childElementCount === 0 && e.textContent.trim() === "No archived sessions" && r.width > 0 && r.x >= 0 && r.x < innerWidth })`))
    await shot("archive")
  },
}]
