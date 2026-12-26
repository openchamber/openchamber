// Dialog of the page layer (packages/nsh/src/web/page), tried in Chrome on dialogs the scenario made itself. React's side
// notes what is expected, as in page-events.mjs.
import { scenario } from "./page-events.mjs"

const PARTS = `
  const { Dialog, Popover } = modules.get("nsh/base")
  const child = (id, width, height, props = {}, ...children) => el("view", { id, style: { width, height, flexShrink: 0 }, ...props }, ...children)
  const button = (id, props) => child(id, 80, 20, { role: "button", onPress: () => {}, ...props })
  const at = (left, top, node) => el("view", { style: { position: "absolute", left, top } }, node)
  const held = window.__held = {}
  const dialog = (name, props, inside) => {
    const open = held[name] = nsh.signal(false)
    return Dialog({
      get open() { return open() },
      onOpen: say(name + " opened"), onClose: say(name + " closed"), onCancel: say(name + " cancel"),
      onOpenChange: (e) => { say(name, () => e.open + " " + e.reason)(); open.set(e.open) },
      backdropStyle: { backgroundColor: "#0008" }, backdropTestID: name + " backdrop",
      class: "flex-1 items-center justify-center pointer-events-none",
      ...props,
      get children() { return el("view", { id: name + " box", class: "pointer-events-auto", style: { width: 300, height: 200 } }, ...inside()) },
    })
  }
  const opens = (name, props) => button("open " + name, { onPress: () => held[name].set(true), ...props })`
const parts = (body) => ({ toString: () => `({ el, say, refs, nsh, rt, seam, modules }) => { ${PARTS}\n return [${body}] }` })

const there = (on, ...ids) => on.reads(`return ${JSON.stringify(ids)}.filter((id) => q(id))`)

export const scenarios = [
  scenario("open and close", parts(`
    at(300, 200, opens("a")), at(300, 240, button("behind", { onPress: say("behind") })),
    dialog("a", {}, () => [button("one"), el("input", { id: "field", style: { height: 24 } }), button("two", { onPress: say("two") })]),
    at(300, 280, opens("b")), dialog("b", { animation: "fade", closeOnEscape: false, closeOnBackdropPress: false }, () => [button("in b", { onPress: () => held.b.set(false) })]),
    at(300, 320, opens("c")), dialog("c", { animation: "none", autoFocus: false }, () => [button("in c")]),
    at(300, 360, opens("d")), (held.d = nsh.signal(false), null), Dialog({ get open() { return held.d() }, animation: "none", onOpenChange: (e) => say("d", () => e.open + " " + e.reason)(), backdropClass: "bg-black", children: child("in d", 100, 100) })
  `), async (on) => {
    const mine = async () => (await on.heard()).filter((line) => !line.startsWith("ENGINE"))
    await on.click("open a"); await on.wait(500)
    await on.is("says it opened", ["a opened"], mine)
    await on.is("the first control has the focus", "one", on.focused)
    await on.press("Tab"); await on.is("Tab goes on", "field", on.focused)
    await on.press("Tab"); await on.press("Tab"); await on.is("and round", "one", on.focused)
    await on.press("Tab", ["shift"]); await on.is("and back round", "two", on.focused)
    await on.press("Enter"); await on.is("keys press inside", ["two"], mine)
    await on.press("Escape"); await on.wait(600)
    await on.is("Escape closes", ["a cancel", "a false cancel", "a closed"], mine); await on.is("gone", [], there(on, "a box"))
    await on.is("the focus is back", "open a", on.focused)
    await on.click("open a"); await on.wait(500); await mine(); await on.click("behind"); await on.wait(600)
    await on.is("a press on the backdrop closes it and presses nothing", ["a cancel", "a false backdropPress", "a closed"], mine)
    await on.click("open b"); await on.wait(300); await mine(); await on.press("Escape"); await on.click("behind"); await on.wait(300)
    await on.is("one that must stay does", ["b cancel", "b cancel"], mine); await on.is("still there", ["b box"], there(on, "b box"))
    await on.click("in b"); await on.wait(400); await on.is("until the app closes it", ["b closed"], mine)
    await on.click("open c"); await on.wait(200); await on.is("autoFocus={false} gives the focus to nothing", "", on.focused)
    await on.press("Tab"); await on.is("Tab enters it", "in c", on.focused)
    await on.press("Escape"); await on.wait(200); await mine()
    await on.click("open d"); await on.wait(200); await on.press("Escape"); await on.wait(200)
    await on.is("an app that keeps open={true} still sees it close", [["d false cancel"], []], async () => [await mine(), await there(on, "in d")()])
  }),
  scenario("motion", parts(`
    dialog("rises", {}, () => [button("in rises")]), dialog("fades", { animation: "fade" }, () => [button("in fades")]),
    dialog("slides", { backdropStyle: undefined }, () => [button("in slides")]), dialog("keeps", {}, () => [el("input", { id: "in keeps", defaultValue: "kept" })]),
    (() => { const shown = nsh.signal(false); held.own = nsh.signal(false); return Dialog({ animation: "none", get open() { return held.own() }, onOpen: () => shown.set(true), onClose: () => shown.set(false),
      class: "flex-1 justify-end", backdropTestID: "own backdrop", get backdropClass() { return "bg-black transition-opacity duration-300 " + (shown() ? "" : "opacity-0") }, get children() { const box = el("view", { id: "own box", style: { height: 200 } }); seam.reactive.renderEffect(() => { rt.prop(box, "class", "transition-transform duration-300 " + (shown() ? "" : "translate-y-full")) }); return box } }) })()
  `), async (on) => {
    const LOOK = `const open = window.__held, later = (ms) => new Promise((done) => setTimeout(done, ms)), soon = () => new Promise((done) => frame.requestAnimationFrame(() => frame.requestAnimationFrame(done)))
      const look = (id) => { const e = q(id); if (!e) return "gone"; const s = getComputedStyle(e.parentNode); return (s.opacity < 1 ? "faint " : "") + (/[1-9]/.test(s.translate) ? "moved" : "") }`
    const moves = (id, name) => on.reads(`${LOOK}; const seen = []
      open["${name}"].set(true); await soon(); seen.push(look("${id}")); await later(500); seen.push(look("${id}"))
      open["${name}"].set(false); await soon(); await soon(); seen.push(look("${id}")); await later(600); seen.push(look("${id}")); return seen`)
    await on.is("the default rises and fades", ["faint moved", "", "faint ", "gone"], moves("rises box", "rises"))
    await on.is("fade", ["faint ", "", "faint ", "gone"], moves("fades box", "fades"))
    await on.is("without a backdrop it slides", ["moved", "", "moved", "gone"], moves("slides box", "slides"))
    await on.is("a sheet with its own motion leaves as it came", [200, true, "gone"], on.reads(`${LOOK}; const up = () => { const e = q("own box"); return e ? Math.round(innerHeight - e.getBoundingClientRect().top) : "gone" }
      open.own.set(true); await later(600); const stood = up(); open.own.set(false); await later(120); const going = up(); await later(700); return [stood, going > 0 && going < 200, up()]`))
    await on.is("its backdrop is one element that fades both ways", [true, true, 1, true], on.reads(`${LOOK}; const back = () => q("own backdrop"), faint = () => { const now = Number(getComputedStyle(back()).opacity); return now > 0 && now < 1 }
      open.own.set(true); await soon(); const first = back(); await later(150); const coming = faint(); await later(500); const same = back() === first, stood = Number(getComputedStyle(back()).opacity); open.own.set(false); await later(120); const going = faint(); await later(700); return [same, coming, stood, going]`))
    await on.is("opened again on its way out, it stands", [""], on.reads(`${LOOK}; open.fades.set(true); await later(300); open.fades.set(false); await later(40); open.fades.set(true); await later(600); return [look("fades box")]`))
    await on.does("window.__held.fades.set(false)")
    await on.is("a closing dialog keeps what it shows", "kept", on.reads(`const open = window.__held; open.keeps.set(true); await new Promise((done) => setTimeout(done, 500)); open.keeps.set(false); await new Promise((done) => setTimeout(done, 60)); return q("in keeps")?.value ?? "gone"`))
  }),
  scenario("nested", parts(`
    at(300, 200, opens("outer")),
    dialog("outer", {}, () => [button("in outer"), opens("inner"),
      Popover({ placement: "bottom", trigger: child("menu", 80, 20, { role: "button" }), children: child("menus", 120, 60, {}, button("in menu", { onPress: say("menu") })) }),
      dialog("inner", { backdropStyle: undefined }, () => [button("in inner")])])
  `), async (on) => {
    const mine = async () => (await on.heard()).filter((line) => !line.startsWith("ENGINE"))
    await on.click("open outer"); await on.wait(500); await on.click("open inner"); await on.wait(500)
    await on.is("both open", ["outer opened", "inner opened"], mine); await on.is("the inner has the focus", "in inner", on.focused)
    await on.press("Escape"); await on.wait(600); await on.is("Escape closes the inner", [["inner cancel", "inner false cancel", "inner closed"], ["outer box"]], async () => [await mine(), await there(on, "outer box", "inner box")()])
    await on.is("the focus is back in the outer", "open inner", on.focused)
    await on.click("menu"); await on.wait(300); await on.click("in menu"); await on.is("a popover in a dialog takes presses", ["menu"], mine)
    await on.press("Escape"); await on.wait(300); await on.is("Escape closes the popover", [["outer box"], []], async () => [await there(on, "outer box", "menus")(), await mine()])
    await on.click("open inner"); await on.wait(500); await mine(); await on.does("window.__held.outer.set(false)"); await on.wait(700)
    await on.is("closing the outer takes the inner along", [], there(on, "outer box", "inner box"))
    await on.click("open outer"); await on.wait(500); await on.is("it opens again", ["outer box"], there(on, "outer box", "inner box"))
  }),
]
