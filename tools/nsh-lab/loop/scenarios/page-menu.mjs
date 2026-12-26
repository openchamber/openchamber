// Menu, ContextMenu, Submenu and Select of the page layer (packages/nsh/src/web/page), tried in Chrome on elements the
// scenario made itself. React's side notes what is expected, as in page-events.mjs.
import { scenario } from "./page-events.mjs"

const PARTS = `
  const { Menu, ContextMenu, MenuItem, MenuSeparator, Submenu, Select } = modules.get("nsh/base")
  const child = (id, width, height, props = {}, ...children) => el("view", { id, style: { width, height, flexShrink: 0 }, ...props }, ...children)
  const trigger = (id, props) => child(id, 80, 20, { role: "button", ...props })
  const at = (left, top, node) => el("view", { style: { position: "absolute", left, top } }, node)
  const tells = (name) => ({ onOpen: say(name + " opened"), onClose: say(name + " closed"), onCancel: say(name + " cancel"), onOpenChange: say(name, (e) => e.open + " " + e.reason) })
  const LOOKS = { popupStyle: { padding: 4, borderWidth: 1, width: 140 }, offset: 4, align: "start", presentation: "popover" }
  const item = (id, props = {}) => MenuItem({ testID: id, style: { height: 24, flexShrink: 0 }, onSelect: say("chose " + id), get children() { return el("text", {}, props.text ?? id) }, ...props })
  const sub = (id, props, items) => Submenu(Object.defineProperties({ trigger: child(id, 130, 24, {}, el("text", {}, id)), onOpenChange: say(id, (e) => e.open + " " + e.reason), get children() { return items() } }, Object.getOwnPropertyDescriptors(props)))
  const menu = (id, items, props = {}) => Menu({ ...tells(id), ...LOOKS, trigger: trigger(id), get children() { return items() }, ...props })`
const parts = (body) => ({ toString: () => `({ el, say, refs, nsh, modules }) => { ${PARTS}\n return [${body}] }` })

const there = (on, ...ids) => on.reads(`return ${JSON.stringify(ids)}.filter((id) => q(id))`)
const beside = (on, id, other) => on.reads(`const e = q("${id}"); if (!e) return null; const b = e.getBoundingClientRect(), t = q("${other}").getBoundingClientRect(); return [b.x - t.x, b.y - t.y].map(Math.round)`)
const mine = (on) => async () => (await on.heard()).filter((line) => !line.startsWith("ENGINE"))
const attributes = (on, id, ...names) => on.reads(`return ${JSON.stringify(names)}.map((name) => q("${id}").getAttribute(name))`)

export const scenarios = [
  scenario("menu", parts(`
    (window.__late = () => nsh.keymap.bind("escape", say("shortcut")), null),
    at(300, 200, menu("m", () => [item("one"), item("off", { disabled: true }), item("two", { checked: true, closeOnSelect: false }), MenuSeparator({ testID: "line", style: { height: 1 } }), item("three", { checked: false, role: "menuitemradio" })])),
    at(600, 200, trigger("next", { onPress: say("next") }))
  `), async (on) => {
    const said = mine(on)
    await on.click("m"); await on.wait(200); await on.is("a press opens", ["m true triggerPress", "m opened"], said)
    await on.is("below its trigger", [5, 29], beside(on, "one", "m"))
    await on.is("the trigger says so", ["true", "menu"], attributes(on, "m", "aria-expanded", "aria-haspopup"))
    await on.is("roles and states", [["menuitem", null, null], ["menuitem", null, "true"], ["menuitemcheckbox", "true", null], ["menuitemradio", "false", null]],
      on.reads('return ["one", "off", "two", "three"].map((id) => ["role", "aria-checked", "aria-disabled"].map((name) => q(id).getAttribute(name)))'))
    await on.is("no item has the focus", "", on.focused)
    await on.press("ArrowDown"); await on.is("down goes in", "one", on.focused)
    await on.press("ArrowDown"); await on.is("past what is off", "two", on.focused)
    await on.press("Enter"); await on.is("one that stays open", ["chose two"], said); await on.is("does", ["one"], there(on, "one"))
    await on.press("ArrowDown"); await on.press("ArrowDown"); await on.is("around the end", "one", on.focused)
    await on.press("End"); await on.is("End", "three", on.focused)
    await on.press("o"); await on.is("a letter", "one", on.focused)
    await on.press("Escape"); await on.wait(100); await on.is("Escape closes", ["m cancel", "m false cancel", "m closed"], said); await on.is("the focus is back", "m", on.focused)
    await on.press("ArrowUp"); await on.wait(200); await on.is("Up opens at the end", "three", on.focused); await said()
    await on.press("Tab"); await on.wait(100); await on.is("Tab closes", ["m false focus", "m closed"], said); await on.is("and goes on behind the trigger", "next", on.focused)
    await on.press("Tab", ["shift"]); await on.is("back", "m", on.focused)
    await on.press(" "); await on.wait(200); await on.is("Space opens at the start", "one", on.focused); await said()
    await on.press(" "); await on.wait(100); await on.is("Space chooses", ["chose one", "m false select", "m closed"], said); await on.is("the focus is back again", "m", on.focused)
    await on.click("m"); await on.wait(200); await on.hover("two"); await on.is("the pointer takes the focus", "two", on.focused)
    await on.press("ArrowDown"); await on.is("the keys go on from it", "three", on.focused)
    await on.hover("off"); await on.hover("line"); await on.is("one that is off takes nothing", "three", on.focused); await said()
    await on.click("off"); await on.wait(100); await on.is("nor a press", ["one"], there(on, "one")); await said()
    await on.click("next"); await on.wait(200); await on.is("a press outside", ["m cancel", "m closed", "m false pressOutside", "next"], async () => (await said()).sort())
    await on.click("m"); await on.wait(200); await on.click("m"); await on.wait(200); await on.is("the trigger closes it", [], there(on, "one"))
    await on.does(`let n = document.activeElement; while (n?.shadowRoot?.activeElement) n = n.shadowRoot.activeElement; n.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", repeat: true, bubbles: true, composed: true, cancelable: true }))`); await on.wait(200); await on.is("a key still held opens nothing", [], there(on, "one"))
    await on.click("m"); await on.wait(200); await on.does("window.__late()"); await said(); await on.press("Escape"); await on.wait(100); await on.is("Escape comes before a shortcut bound later", ["m cancel", "m false cancel", "m closed"], said)
  }),
  scenario("submenu", parts(`
    at(300, 200, menu("m", () => [item("first"), sub("more", { offset: -4, alignOffset: 4 }, () => [item("a"), sub("deep", {}, () => [item("x"), item("y")]), item("b")]), sub("other", {}, () => [item("c")]), item("last")])),
    at(600, 500, menu("held", () => { const open = nsh.signal(false); window.__open = open; return [item("above"), sub("ruled", { get open() { return open() }, onOpenChange: (e) => { say("ruled", () => e.open + " " + e.reason)(); open.set(e.open) } }, () => [item("inner")])] }))
  `), async (on) => {
    const said = mine(on)
    await on.click("m"); await on.wait(200); await said()
    await on.hover("more"); await on.wait(300); await on.is("the pointer opens it", ["more true hover"], said)
    await on.is("beside its row", [136, 4], beside(on, "a", "more"))
    await on.hover("last"); await on.is("a row on the way leaves it", ["a"], there(on, "a"))
    await on.hover("a"); await on.wait(500); await on.is("reached in time, it stays", ["a"], there(on, "a"))
    await on.hover("deep"); await on.wait(300); await on.hover("x"); await on.is("one inside it", ["a", "x"], there(on, "a", "x")); await said()
    await on.hover("last"); await on.wait(500); await on.is("the pointer elsewhere closes both", ["deep false hover", "more false hover"], async () => (await said()).sort()); await on.is("both", [], there(on, "a", "x"))
    await on.hover("more", 20); await on.hover("other"); await on.wait(300); await on.is("swept over, one does not open", ["other true hover"], said)
    await on.press("ArrowUp"); await on.wait(100); await on.is("a key on another row closes it", ["other false focus"], said); await on.is("and is there", "more", on.focused)
    await on.press("ArrowRight"); await on.wait(200); await on.is("Right goes in", "a", on.focused)
    await on.press("ArrowDown"); await on.press("Enter"); await on.wait(200); await on.is("Return goes further", "x", on.focused)
    await on.press("ArrowLeft"); await on.wait(100); await on.is("Left leaves", "deep", on.focused)
    await on.press("Escape"); await on.wait(100); await on.is("so does Escape", "more", on.focused); await on.is("and says so", ["more true triggerPress", "deep true triggerPress", "deep false cancel", "more false cancel"], said)
    await on.press("ArrowRight"); await on.wait(200); await on.press("b"); await on.is("letters stay in the level", "b", on.focused); await said()
    await on.press("Enter"); await on.wait(200); await on.is("a choice closes all", ["chose b", "m false select", "more false select", "m closed"], async () => { const all = await said(); return ["chose b", "m false select", "more false select", "m closed"].filter((line) => all.includes(line)) }); await on.is("the focus is back", "m", on.focused)
    await on.click("held"); await on.wait(200); await on.click("ruled"); await on.wait(200); await on.is("the app's own, pressed", ["held true triggerPress", "held opened", "ruled true triggerPress"], said); await on.is("shows", ["inner"], there(on, "inner"))
    await on.does("window.__open.set(false)"); await on.is("closes when the app says so", [], there(on, "inner")); await said()
    await on.press("Escape"); await on.wait(100); await on.is("Escape then closes the menu", [], there(on, "above"))
  }),
  scenario("made again", parts(`
    at(300, 200, (() => { const round = nsh.signal(0); window.__again = () => round.set(round() + 1); window.__less = () => round.set(-1); return menu("m", () => () => { const n = round(); return n < 0 ? [item("one"), item("two")] : [item("one"), item("two"), item("three")] }) })())
  `), async (on) => {
    await on.click("m"); await on.wait(200); await on.press("ArrowDown"); await on.press("ArrowDown"); await on.press("ArrowDown"); await on.is("on the last", "three", on.focused)
    await on.does("window.__again()"); await on.wait(100); await on.is("items made again keep the place", "three", on.focused)
    await on.press("ArrowUp"); await on.is("the keys go on", "two", on.focused); await on.press("ArrowDown")
    await on.does("window.__less()"); await on.wait(100); await on.is("one that is gone gives it to the last", "two", on.focused)
    await on.press("Escape"); await on.wait(200); await on.is("the focus is back", "m", on.focused)
  }),
  scenario("right to left", parts(`
    el("view", { style: { position: "absolute", left: 600, top: 200, direction: "rtl" } }, menu("m", () => [item("first"), sub("more", {}, () => [item("a")])]))
  `), async (on) => {
    await on.click("m"); await on.wait(200); await on.press("ArrowDown"); await on.press("ArrowDown"); await on.is("on the row", "more", on.focused)
    await on.press("ArrowLeft"); await on.wait(200); await on.is("Left goes in", "a", on.focused)
    await on.is("it opens to the left", true, on.reads('return q("a").getBoundingClientRect().right <= q("more").getBoundingClientRect().left'))
    await on.press("ArrowRight"); await on.wait(100); await on.is("Right leaves", "more", on.focused)
  }),
  scenario("context", parts(`
    at(300, 200, ContextMenu({ ...tells("outer"), ...LOOKS, offset: -5, alignOffset: 2, margin: 5, collisionSide: "shift", trigger: child("area", 200, 120, { style: { width: 200, height: 120, padding: 20 } },
      ContextMenu({ ...tells("inner"), ...LOOKS, trigger: child("row", 100, 30, { focusable: true, onPress: say("pressed row") }), get children() { return [item("in row")] } })), get children() { return [item("in area"), item("second")] } })),
    at(700, 200, ContextMenu({ ...tells("off"), ...LOOKS, disabled: true, trigger: child("dead", 100, 30), get children() { return [item("never")] } })),
    at(300, 500, (() => { const open = nsh.signal(false), other = nsh.signal(0); window.__open = open; window.__other = other; return ContextMenu({ ...LOOKS, offset: 0, get open() { other(); return open() }, onOpenChange: (e) => open.set(e.open), trigger: child("asked", 100, 30), get children() { return [item("by app"), item("by app 2")] } }) })()),
    at(700, 320, ContextMenu({ ...tells("card"), ...LOOKS, trigger: child("card", 200, 60, {}, child("in card", 60, 20, { focusable: true, onPress: say("in card") })), get children() { return [item("of card")] } }))
  `), async (on) => {
    const said = mine(on)
    await on.click("area", { button: "right" }); await on.wait(200); await on.is("a right click opens it", ["outer true contextMenu", "outer opened"], said)
    await on.is("at the pointer", [107, 60], beside(on, "in area", "area")); await on.is("with no item focused", "", on.focused)
    await on.click("in area", { button: "right" }); await on.wait(100); await on.is("a right click in it opens nothing", ["in area"], there(on, "in area", "in row"))
    await on.press("Escape"); await on.wait(200); await said()
    await on.click("row", { button: "right" }); await on.wait(200); await on.is("the inner one wins", ["inner true contextMenu", "inner opened"], said)
    await on.press("Escape"); await on.wait(200); await said()
    await on.touch("row", [], 700); await on.wait(200); await on.is("a held finger opens it, once, and presses nothing", ["inner true longPress", "inner opened"], said)
    await on.is("it stays when the finger lifts", ["in row"], there(on, "in row")); await on.press("Escape"); await on.wait(200)
    await on.touch("row", [], 60); await on.wait(500); await on.is("a tap does not", ["pressed row"], async () => (await said()).filter((line) => !line.startsWith("inner")))
    await on.touch("row", [[0, 30], [0, 40]], 60); await on.wait(500); await on.is("nor a finger that moves", [], there(on, "in row")); await said()
    await on.click("dead", { button: "right" }); await on.wait(200); await on.is("disabled", [], there(on, "never"))
    await on.does("window.__open.set(true)"); await on.wait(200); await on.is("opened by the app: the first item", "by app", on.focused); await on.is("at its trigger", [5, 35], beside(on, "by app", "asked"))
    await on.press("ArrowDown"); await on.does("window.__other.set(1)"); await on.wait(100); await on.is("the app's state read again changes nothing", "by app 2", on.focused)
    await on.press("Escape"); await on.wait(200); await said()
    await on.enter("in card"); await on.press("F10", ["shift"]); await on.wait(200); await on.is("asked for by key on a button inside", ["card true contextMenu", "card opened"], async () => (await said()).filter((line) => line.startsWith("card")))
    await on.is("it opens at that button", [5, 29], beside(on, "of card", "in card")); await on.is("on the first item", "of card", on.focused)
    await on.press("Escape"); await on.wait(200); await on.is("and gives it the focus back", "in card", on.focused); await said()
    const fingers = (...ids) => on.does(`const at = (() => { const roots = (r) => [r, ...[...r.querySelectorAll("*")].flatMap((e) => e.shadowRoot ? roots(e.shadowRoot) : [])]; for (const r of roots(document)) { const e = r.querySelector('[data-testid="card"]'); if (e) return e } })(); const { x, y } = at.getBoundingClientRect(); for (const pointerId of ${JSON.stringify(ids)}) at.dispatchEvent(new PointerEvent("pointerdown", { pointerId, isPrimary: pointerId === 91, pointerType: "touch", clientX: x + 150 + pointerId - 91, clientY: y + 40, bubbles: true, composed: true }))`)
    await fingers(91, 92); await on.wait(500); await on.is("two fingers open nothing", [], there(on, "of card")); await said()
  }),
  scenario("long", parts(`
    at(300, 200, menu("m", () => Array.from({ length: 80 }, (_, i) => item("row" + i, { text: (i === 60 ? "Zone " : "Row ") + i })), { collisionPadding: 10 }))
  `), async (on) => {
    const room = on.reads('const last = q("row79").parentNode, view = last.getBoundingClientRect(), box = last.parentNode.getBoundingClientRect(); return [Math.round(innerHeight - box.bottom), last.scrollHeight > last.clientHeight]')
    await on.click("m"); await on.wait(300); await on.is("it ends inside the window and scrolls", [10, true], room)
    const inView = (id) => on.reads(`const row = q("${id}").getBoundingClientRect(), view = q("${id}").parentNode.getBoundingClientRect(); return row.top >= view.top - 1 && row.bottom <= view.bottom + 1`)
    await on.press("z"); await on.is("a letter reaches a row far down", "row60", on.focused); await on.is("and shows it", true, inView("row60"))
    await on.hover("row60"); await on.hover("row58"); await on.press("Home"); await on.wait(300); await on.is("Home, with the mouse resting over the list", "row0", on.focused); await on.is("shows the start", true, inView("row0"))
    const page = on.reads('const view = q("row0").parentNode; return "row" + (Math.floor(view.clientHeight / 24) - 1) === q("row0").getRootNode().activeElement.getAttribute("data-testid")')
    await on.press("PageDown"); await on.is("a page ends at the last row in view", true, page)
    await on.press("End"); await on.is("End", "row79", on.focused); await on.is("shows the end", true, inView("row79"))
  }),
  scenario("select", parts(`
    at(300, 200, (() => { const value = nsh.signal("5"); return Select({ ...tells("s"), items: Array.from({ length: 400 }, (_, i) => ({ value: String(i), title: (i === 300 ? "Zone " : "Row ") + i, disabled: i === 6, group: i < 3 ? "First" : i < 8 ? "Second" : null })),
      get value() { return value() }, onChange: (e) => { say("change", () => e.value)(); value.set(e.value) }, accessibilityLabel: "Pick", collisionPadding: 10, offset: 4, align: "start", listStyle: { padding: 4 },
      renderItem: (entry) => child("item" + entry.value, 100, 24, {}, el("text", {}, entry.title)), renderGroup: (group) => child("group" + group.title, 100, 20), trigger: trigger("s", { style: { width: 160, height: 20 } }) }) })()),
    at(700, 200, trigger("next", { onPress: say("next") }))
  `), async (on) => {
    const said = mine(on)
    const lit = on.reads('let n = document.activeElement; while (n?.shadowRoot?.activeElement) n = n.shadowRoot.activeElement; return n?.querySelector("[data-testid]")?.getAttribute("data-testid") ?? n?.getAttribute("data-testid") ?? ""')
    await on.click("s"); await on.wait(400); await on.is("a press opens", ["s true triggerPress", "s opened"], said)
    await on.is("the chosen one is lit", "item5", lit); await on.is("sections", ["groupFirst", "groupSecond"], there(on, "groupFirst", "groupSecond"))
    await on.is("as wide as its trigger", 160, on.reads('return Math.round(q("item0").closest(".pg-box").getBoundingClientRect().width)'))
    await on.is("rows far away are not built", [], there(on, "item200", "item399"))
    await on.is("what a screen reader hears", ["listbox", "option", "true", "Row 5"], on.reads('const row = q("item5").closest("[role=option]"); return [row.closest("[role=listbox]").getAttribute("role"), "option", row.getAttribute("aria-selected"), row.getAttribute("aria-label")]'))
    await on.press("ArrowDown"); await on.is("past what is off", "item7", lit)
    await on.press("z"); await on.wait(300); await on.is("a letter reaches a row that was not built", "item300", lit)
    await on.press("End"); await on.wait(300); await on.is("End", "item399", lit); await on.press("ArrowDown"); await on.wait(300); await on.is("around", "item0", lit)
    await on.press("Enter"); await on.wait(200); await on.is("Return chooses", ["change 0", "s false select", "s closed"], said); await on.is("the focus is back", "s", on.focused)
    await on.press("z"); await on.is("a letter on the closed one chooses", ["change 300"], said)
    await on.press("ArrowDown"); await on.wait(400); await on.is("opens at a far choice", "item300", lit); await said()
    await on.press("Tab"); await on.wait(200); await on.is("Tab closes", ["s false focus", "s closed"], said); await on.is("and goes on", "next", on.focused)
    await on.click("s"); await on.wait(300); await on.press("Home"); await on.wait(300); await on.click("item6"); await on.wait(100); await on.is("one that is off stays", ["item0"], there(on, "item0")); await said()
    await on.click("item1"); await on.wait(200); await on.is("a press chooses", ["change 1", "s false select", "s closed"], said)
    await on.click("s"); await on.wait(300); await on.press("Escape"); await on.wait(200); await on.is("Escape", ["s true triggerPress", "s opened", "s cancel", "s false cancel", "s closed"], said)
    const again = () => on.does(`let n = document.activeElement; while (n?.shadowRoot?.activeElement) n = n.shadowRoot.activeElement; n.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", repeat: true, bubbles: true, composed: true, cancelable: true }))`)
    await on.press("Enter"); await on.wait(300); await on.press("Enter"); await on.wait(200); await said(); await again(); await on.wait(200); await on.is("Return still held does not open it again", [], said)
  }),
]
