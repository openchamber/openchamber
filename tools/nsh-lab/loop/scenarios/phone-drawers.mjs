// Both drawers of a phone: where they rest after opening, that the browser runs their slide, and that they
// leave the page when closed. A slide run by page code stops while the page is busy.
const DRAWERS = [
  ["sessions", { label: "Open sessions and projects" }],
  ["workspace", { label: "Open workspace panel, uncommitted changes" }],
]
const closeButtons = (side) => side.evaluate(`JSON.stringify([...document.querySelectorAll('[aria-label="Close"]')].map((e) => e.getBoundingClientRect())
  .filter((r) => r.width > 0 && r.x >= 0 && r.x < innerWidth).map((r) => [Math.round(r.x), Math.round(r.y)]))`)
export const scenarios = [{
  name: "phone drawers", touch: true, width: 390, height: 844,
  run: async (side, { note, wait }) => {
    await side.wait(DRAWERS[1][1], { timeoutMs: 30_000 })
    await wait(3000)
    for (const [name, open] of DRAWERS) {
      await side.evaluate(`(() => { window.__runs = 0; const until = performance.now() + 1500
        const look = () => { if (document.getAnimations().some((a) => a.playState === "running")) window.__runs++; if (performance.now() < until) requestAnimationFrame(look) }
        look() })()`)
      await side.click(open)
      await wait(1700)
      note(`${name} slide run by the browser`, await side.evaluate("window.__runs > 3"))
      note(`${name} open`, await closeButtons(side))
      await side.click({ label: "Close" })
      await wait(1000)
      note(`${name} closed`, await closeButtons(side))
    }
  },
}]
