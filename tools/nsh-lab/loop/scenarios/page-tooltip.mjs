// The `tooltip` prop and Tooltip of the page layer (packages/nsh/src/web/page), tried in Chrome on elements the scenario
// made itself. React's side notes what is expected, as in page-events.mjs.
import { scenario } from "./page-events.mjs"

const PARTS = `
  const { Tooltip } = modules.get("nsh/base")
  const counts = window.__made = {}
  const child = (id, width, height, props = {}, ...children) => el("view", { id, style: { width, height, flexShrink: 0 }, ...props }, ...children)
  window.__alive ??= 0
  const hint = (id, props = {}) => () => { counts[id] = (counts[id] ?? 0) + 1; window.__alive++; nsh.cleanup(() => { window.__alive-- }); return Tooltip({ testID: id, delay: 300, get children() { return child(id + " body", 100, 20) }, ...props }) }
  const at = (left, top, node) => el("view", { style: { position: "absolute", left, top } }, node)
  const button = (id, props = {}, ...children) => { const { tooltip = hint(id + "?"), ...rest } = props; const node = child(id, 80, 20, { role: "button", onPress: say(id), ...rest }, ...children); rt.bindProp(node, "tooltip", tooltip); return node }
  const tells = (name) => ({ onOpen: say(name + " opened"), onClose: say(name + " closed"), onOpenChange: say(name, (e) => e.open + " " + e.reason) })`
const parts = (body) => ({ toString: () => `({ el, say, refs, nsh, rt, modules }) => { ${PARTS}\n return [${body}] }` })

const there = (on, ...ids) => on.reads(`return ${JSON.stringify(ids)}.filter((id) => q(id))`)
const made = (on) => on.reads("return Object.keys(window.__made)")
const mine = async (on) => (await on.heard()).filter((line) => !line.startsWith("ENGINE"))

export const scenarios = [
  scenario("pointer", parts(`
    at(300, 200, el("view", { style: { flexDirection: "row" } }, button("a", { tooltip: hint("a?", tells("a")) }), button("b"), button("c", { tooltip: hint("c?", { delay: Infinity }) }))),
    at(300, 300, button("plain", { tooltip: () => child("words", 60, 20) })),
    at(300, 340, button("none", { tooltip: () => undefined })),
    at(300, 380, button("off", { tooltip: hint("off?", { disabled: true, delay: 0 }) })),
    at(300, 420, button("faded", { tooltip: hint("faded?", { delay: 0, class: "transition-opacity duration-300", startingClass: "opacity-0", endingClass: "opacity-0" }) })),
    at(700, 500, child("away", 80, 20))
  `), async (on) => {
    await on.is("nothing is made for a trigger that nobody came to", [], made(on))
    await on.hover("a"); await on.is("not at once", [], there(on, "a?"))
    await on.wait(400); await on.is("after its delay", ["a?"], there(on, "a?"))
    await on.is("centered above, with a gap of 4", [-10, -24], on.reads('const b = q("a?").getBoundingClientRect(), t = q("a").getBoundingClientRect(); return [b.x - t.x, b.y - t.y].map(Math.round)'))
    await on.is("it describes its trigger", true, on.reads('return q("a").getAttribute("aria-describedby") === q("a?").id && q("a?").getAttribute("role") === "tooltip"'))
    await on.is("the pointer goes through it", "none", on.reads('return getComputedStyle(q("a?")).pointerEvents'))
    await on.hover("b"); await on.is("the neighbour shows at once and the first one goes", ["b?"], there(on, "a?", "b?"))
    await on.is("the trigger is described no longer", null, on.reads('return q("a").getAttribute("aria-describedby")'))
    await on.is("in this order", ["a true hover", "a opened", "a false hover", "a closed"], () => mine(on))
    await on.hover("c"); await on.wait(500); await on.is("an endless delay never ends", [], there(on, "a?", "b?", "c?"))
    await on.hover("a"); await on.is("the pause was too long to show at once", [], there(on, "a?"))
    await on.wait(400); await on.click("a"); await on.wait(500); await on.is("a press hides it for as long as the pointer stays", [], there(on, "a?"))
    await on.hover("b"); await on.is("and the neighbour waits its delay", [], there(on, "b?"))
    await on.click("b"); await on.wait(500); await on.is("a press ends the wait", [], there(on, "b?"))
    await on.hover("plain"); await on.wait(300); await on.is("a plain element waits half a second", [], there(on, "words"))
    await on.wait(300); await on.is("and shows", ["words"], there(on, "words"))
    await on.hover("none"); await on.wait(600); await on.hover("off"); await on.wait(300); await on.is("nothing and a disabled one show nothing", [], there(on, "words", "off?"))
    await on.hover("faded"); await on.wait(500); await on.is("it came", "1", on.reads('return getComputedStyle(q("faded?")).opacity'))
    await on.hover("away"); await on.is("the way out is played", ["faded?"], there(on, "faded?"))
    await on.wait(600); await on.is("and ends", [], there(on, "faded?"))
    await on.wait(400); await on.is("its effects end too, only those of the focused trigger stay", 1, on.reads("return window.__alive"))
  }),
  scenario("under a resting pointer", parts(`
    (() => { window.__first = nsh.signal(true); return at(300, 200, el("view", {}, () => window.__first() ? button("first") : null, button("second"))) })(),
    el("scroll", { id: "scroller", style: { position: "absolute", left: 600, top: 200, width: 100, height: 100 } }, child("space", 80, 100), button("row"), child("rest", 80, 600)),
    (() => { window.__tip = nsh.signal("one"); window.__with = nsh.signal(true); return at(300, 400, el("view", {}, () => window.__with() ? button("changes", { tooltip: () => { const id = window.__tip(); return id ? Tooltip({ testID: id, delay: 0, children: child(id + " body", 40, 20) }) : undefined } }) : null)) })()
  `), async (on) => {
    await on.hover("first"); await on.wait(400); await on.does("window.__first.set(false)"); await on.wait(600)
    await on.is("what the page moved under the mouse shows nothing", [], there(on, "first?", "second?"))
    await on.does(""); await on.hover("second"); await on.wait(400); await on.is("until the mouse moves", ["second?"], there(on, "second?"))
    await on.hover("scroller"); await on.does("refs.scroller.scrollTo({ y: 60, animated: false })"); await on.wait(900)
    await on.is("what a scroll brought there shows", ["row?"], there(on, "row?"))
    await on.does("refs.scroller.scrollTo({ y: 300, animated: false })"); await on.wait(500); await on.is("and goes with the scroll", [], there(on, "row?"))
    await on.hover("changes"); await on.wait(200); await on.does('window.__tip.set("two")'); await on.is("another tooltip takes its place", ["two"], there(on, "one", "two"))
    await on.does("window.__tip.set(null)"); await on.is("none", [], there(on, "one", "two"))
    await on.does('window.__tip.set("two")'); await on.hover("changes"); await on.is("one that comes back under the pointer shows when it moves", ["two"], there(on, "one", "two"))
    await on.does('window.__tip.set("three")'); await on.does("window.__with.set(false)"); await on.is("it goes with its trigger", [], there(on, "three"))
  }),
  scenario("keys", parts(`
    at(300, 200, el("view", { style: { flexDirection: "row" } }, button("a", { tooltip: hint("a?", tells("a")) }), button("b", {}, child("in b", 20, 10, { role: "button", onPress: say("in b") })), child("c", 80, 20, { role: "button", onPress: say("c") }))),
    (() => { const open = nsh.signal(undefined); return at(300, 300, button("held", { onFocusIn: () => open.set(true), onFocusOut: () => open.set(undefined), tooltip: hint("held?", { get open() { return open() }, onOpenChange: say("held", (e) => e.open + " " + e.reason) }) })) })()
  `), async (on) => {
    await on.click("a"); await on.wait(400); await on.is("the focus of a press shows none", [], there(on, "a?"))
    await on.press("x"); await on.is("nor does a key after it", [], there(on, "a?")); await mine(on)
    await on.press("Tab"); await on.is("Tab shows it at once", ["b?"], there(on, "a?", "b?"))
    await on.press("Tab"); await on.is("the focus inside keeps it", ["b?"], there(on, "b?"))
    await on.press("Tab"); await on.is("it goes with the focus", [], there(on, "b?"))
    await on.press("Tab", ["shift"]); await on.press("Tab", ["shift"]); await on.press("Tab", ["shift"])
    await on.is("and back", ["a?"], there(on, "a?", "b?")); await on.is("because of the focus", ["a true focus", "a opened"], () => mine(on))
    await on.press("Enter"); await on.is("Return presses and hides it", [], there(on, "a?"))
    await on.is("in this order", ["a", "a closed", "a false hover"], async () => (await mine(on)).sort())
    for (let i = 0; i < 4; i++) await on.press("Tab")
    await on.is("one that the app opens follows the app", ["held?"], there(on, "held?")); await mine(on)
    await on.press("Tab", ["shift"]); await on.is("and closes with it", [], there(on, "held?"))
  }),
  scenario("a finger", parts(`
    (() => { const open = nsh.signal(undefined); let timer; return at(300, 200, button("a", {
      onTouchStartCapture: () => { timer = setTimeout(() => { if (window.__made["a?"]) open.set(true) }, 300) }, onTouchEndCapture: () => { clearTimeout(timer); setTimeout(() => open.set(undefined), 500) },
      tooltip: hint("a?", { get open() { return open() } }) })) })(),
    at(300, 300, button("b", { tooltip: hint("b?", { delay: 0 }) }))
  `), async (on) => {
    await on.touch("b", []); await on.is("a tap shows none", [], there(on, "b?"))
    await on.touch("a", [], 500); await on.is("a tooltip is ready for the app to open it under a finger", ["a?"], there(on, "a?"))
    await on.wait(700); await on.is("until the app closes it", [], there(on, "a?"))
  }),
]
