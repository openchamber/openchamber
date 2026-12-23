// Movement in every direction, one scenario per kind: sideways and width, scale, the wheel, a drag, and all of it reduced.
const ready = async (side, wait) => { await side.wait({ contains: "Explored codebase" }, { timeoutMs: 30_000 }); await wait(1500) }
const SIDEBAR = { react: { sel: 'aside:has([aria-label="Search sessions"])' }, nsh: { sel: '[data-testid="shell-sidebar-pane"]' } }
const CHAT = { react: { sel: '[data-scrollbar="chat"]' }, nsh: { sel: "#transcript, [data-testid=transcript]" } }
// The panel's width, then how the chat beside it goes along. Only the two areas: a panel that uncovers a hundred lines
// one after the other says the same thing a hundred times.
const panel = async (side, { motion, wait, kind }) => {
  await ready(side, wait)
  for (const [area, root] of [["the panel", SIDEBAR], ["the chat beside it", CHAT]]) {
    for (const label of ["close", "open"]) {
      await motion(`${label} sessions, ${area}`, () => side.click({ label: "Open sessions" }), { root: root[kind === "react" ? "react" : "nsh"], contents: false })
      await wait(400)
    }
  }
}

export const scenarios = [
  { name: "sideways", run: panel },
  { name: "reduced", reducedMotion: true, run: panel },
  { name: "scale", run: async (side, { motion, wait }) => {
    await ready(side, wait)
    // The first opening also loads the menu's code.
    await side.click({ label: "Display mode" }); await wait(1000)
    await side.press("Escape"); await wait(600)
    await motion("open a menu", () => side.click({ label: "Display mode" }), { root: { sel: '[role="menu"]' }, contents: false, ms: 600 })
    await wait(200)
    await motion("close the menu", () => side.press("Escape"), { root: { sel: '[role="menu"]' }, contents: false, ms: 600 })
  } },
  { name: "wheel", run: async (side, { motion, wait, note }) => {
    await ready(side, wait)
    const over = { contains: "Explored codebase" }
    await motion("scroll the chat up", () => side.wheel(over, { y: -240 }), { root: over, contents: false })
    note("a line is still there", await side.count(over) > 0)
  } },
  { name: "drag", run: async (side, { motion, wait, kind, note }) => {
    await ready(side, wait)
    const handle = { label: "Resize left panel" }
    const before = (await side.find(handle))[0].cx
    await motion("widen the sessions", () => side.drag(handle, { x: 80 }), { root: SIDEBAR[kind === "react" ? "react" : "nsh"], contents: false, ms: 800 })
    await wait(300)
    note("widened by", Math.round((await side.find(handle))[0].cx - before))
  } },
]
