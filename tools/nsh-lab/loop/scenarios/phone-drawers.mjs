// Both drawers of a phone: where they rest after opening, that the browser runs their slide, and that they
// leave the page when closed. A slide run by page code stops while the page is busy.
//
// RECORDED DIFFERENCE FROM REACT: Tab stays inside NSH's open sessions drawer, and closing it from the
// keyboard gives the focus back to the button that opened it. React lets Tab walk on to the page under the
// drawer, which is hidden from screen readers at that moment. The lead decided on Dec 26 not to copy that.
const DRAWERS = [
  ["sessions", { label: "Open sessions and projects" }],
  ["workspace", { label: "Open workspace panel, uncommitted changes" }],
]
const closeButtons = (side) => side.evaluate(`JSON.stringify([...document.querySelectorAll('[aria-label="Close"]')].map((e) => e.getBoundingClientRect())
  .filter((r) => r.width > 0 && r.x >= 0 && r.x < innerWidth).map((r) => [Math.round(r.x), Math.round(r.y)]))`)
// What Tab and a screen reader still reach in a closed drawer: nothing that is drawn invisible counts.
const reachable = (side) => side.evaluate(`[...document.querySelectorAll('[role="dialog"]')].some((e) => getComputedStyle(e).visibility === "visible" && !e.closest("[aria-hidden=true]"))`)
const FOCUS = `(() => { const e = document.activeElement; return { inside: !!e?.closest('[role="dialog"]'), label: e?.getAttribute("aria-label") ?? "" } })()`
const keyboard = async (side, { note, wait, kind }) => {
  const [, open] = DRAWERS[0]
  await side.evaluate(`document.querySelector('[aria-label="${open.label}"]').focus()`)
  await side.press("Enter")
  await wait(1500)
  let left = 0, controls = new Set()
  for (const modifiers of [[], ["shift"]]) for (let i = 0; i < 90; i++) {
    await side.press("Tab", modifiers)
    await wait(20)
    const { inside, label } = await side.evaluate(FOCUS)
    if (!inside) left++
    else if (label) controls.add(label)
  }
  console.log(`${kind}: Tab left the drawer ${left} times and reached ${controls.size} controls in it`)
  if (kind !== "react" && (left > 0 || !controls.has("Close") || !controls.has("Settings"))) throw new Error(`Tab left the open drawer ${left} times and reached ${[...controls].join(", ")}`)
  await side.press("Escape")
  await wait(1000)
  note("Escape closes the drawer", await closeButtons(side))
  const { label } = await side.evaluate(FOCUS)
  console.log(`${kind}: after Escape the focus is on "${label}"`)
  if (kind !== "react" && label !== open.label) throw new Error("The focus did not go back to the button that opened the drawer")
}
export const scenarios = [{
  name: "phone drawers", touch: true, width: 390, height: 844,
  run: async (side, { note, wait, kind }) => {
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
      note(`${name} reachable when closed`, await reachable(side))
      if (name === "sessions") {
        await side.evaluate("(() => { window.__made = 0; new MutationObserver((l) => { for (const m of l) for (const n of m.addedNodes) window.__made += 1 + (n.querySelectorAll?.('*').length ?? 0) }).observe(document.body, { subtree: true, childList: true }) })()")
        await side.click(open)
        await wait(1500)
        note("a second opening keeps the list", await side.evaluate("window.__made < 100"))
        note("sessions open again", await closeButtons(side))
        await side.click({ label: "Close" })
        await wait(1000)
      }
    }
    await keyboard(side, { note, wait, kind })
  },
}]
