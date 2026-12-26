// The phone's bottom sheet, full-screen page and session details: the browser runs their motion, so a busy
// page does not stop it, and each rests where React's does.
const SESSIONS = { label: "Open sessions and projects" }
const PANELS = [
  // The composer's model button: its name is also in the message above it.
  ["sheet", { x: 104, y: 807 }],
  ["page", { label: "Settings" }],
  ["details", { label: "Open session metadata" }],
]
// Counts frames in which the panel itself is moved by the browser: a transform transition, or React's keyframes
// for the session details. A fade of the backdrop or of the page's content does not count.
const WATCH = `(() => { const w = window.__run = { frames: 0 }; const until = performance.now() + 1200
  const look = () => { if (document.getAnimations().some((a) => { const e = a.effect?.target
      return a.playState === "running" && e?.offsetWidth >= 300 && (a.transitionProperty === "transform" || /^session-metadata/.test(a.animationName ?? "")) })) w.frames++
    if (performance.now() < until) requestAnimationFrame(look) }
  look() })()`
const dialogs = (side) => side.evaluate(`JSON.stringify([...document.querySelectorAll('[role="dialog"]')].filter((e) => { const r = e.getBoundingClientRect(), c = getComputedStyle(e)
  return r.width > 0 && r.x >= 0 && r.x < innerWidth && c.visibility === "visible" && c.opacity !== "0" }).length)`)
export const scenarios = [{
  name: "phone sheets", touch: true, width: 390, height: 844,
  run: async (side, { note, wait, shot }) => {
    await side.wait(SESSIONS, { timeoutMs: 30_000 })
    await wait(3000)
    for (const [name, open] of PANELS) {
      if (name === "page") {
        await side.click(SESSIONS)
        await wait(1500)
      }
      const before = +(await dialogs(side))
      await side.evaluate(WATCH)
      await side.click(open)
      await wait(1500)
      note(`${name} moved by the browser`, await side.evaluate("window.__run.frames > 3"))
      if (+(await dialogs(side)) <= before) throw new Error(`The ${name} did not open`)
      await shot(name)
      await side.press("Escape")
      await wait(700)
      note(`${name} closes on Escape`, +(await dialogs(side)) <= before)
      if (name === "page" && await side.evaluate(`[...document.querySelectorAll('[aria-label="Close"]')].some((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.x >= 0 && r.x < innerWidth && getComputedStyle(e).visibility === "visible" })`)) {
        await side.click({ label: "Close" })
        await wait(700)
      }
    }
  },
}]
