// Popover, HoverCard and <Overlay> of the page layer (packages/nsh/src/web/page), tried in Chrome on elements the scenario
// made itself. React's side notes what is expected, as in page-events.mjs.
import { scenario } from "./page-events.mjs"

const PARTS = `
  const { Popover, HoverCard } = modules.get("nsh/base")
  const child = (id, width, height, props = {}, ...children) => el("view", { id, style: { width, height, flexShrink: 0 }, ...props }, ...children)
  const popup = (id, width = 120, height = 60, ...children) => child(id, width, height, {}, ...children)
  const trigger = (id, props) => child(id, 80, 20, { role: "button", ...props })
  const tells = (name) => ({
    onOpen: say(name + " opened"), onClose: say(name + " closed"), onCancel: say(name + " cancel"),
    onOpenChange: say(name, (e) => e.open + " " + e.reason),
  })
  const at = (left, top, node) => el("view", { style: { position: "absolute", left, top } }, node)`
const parts = (body) => ({ toString: () => `({ el, say, refs, nsh, modules }) => { ${PARTS}\n return [${body}] }` })

const place = (on, id) => on.reads(`const e = q("${id}"); if (!e) return null; const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(Math.round)`)
const beside = (on, id, trigger) => on.reads(`const e = q("${id}"); if (!e) return null; const b = e.getBoundingClientRect(), t = q("${trigger}").getBoundingClientRect(); return [b.x - t.x, b.y - t.y].map(Math.round)`)
const there = (on, ...ids) => on.reads(`return ${JSON.stringify(ids)}.filter((id) => q(id))`)

export const scenarios = [
  scenario("place", parts(`
    at(300, 300, Popover({ placement: "bottom", align: "start", offset: 4, trigger: trigger("below"), children: popup("belows") })),
    at(300, 340, Popover({ placement: "top", align: "center", offset: 6, trigger: trigger("above"), children: popup("aboves") })),
    at(300, 380, Popover({ placement: "right", align: "end", alignOffset: -10, trigger: trigger("right"), children: popup("rights") })),
    at(300, 420, Popover({ placement: "left", align: "center", offset: 3, trigger: trigger("left"), children: popup("lefts") })),
    at(300, 10, Popover({ placement: "top", offset: 4, trigger: trigger("flips"), children: popup("flipped") })),
    at(2, 460, Popover({ placement: "bottom", align: "end", collisionPadding: 8, trigger: trigger("edge"), children: popup("inside") })),
    at(500, 300, (() => { const room = nsh.signal(undefined); return Popover({ placement: "bottom", align: "start", collisionPadding: { top: 4, right: 8, bottom: 14, left: 8 },
      onPosition: ({ available }) => room.set(available.height), trigger: trigger("tall"),
      children: () => child("fitted", 120, Math.min(3000, room() ?? 3000)) }) })()),
    (() => { const area = child("area", 200, 120, { style: { position: "absolute", left: 700, top: 300, width: 200, height: 120 } }); return area })(),
    at(800, 320, Popover({ placement: "bottom", align: "start", get collisionBoundary() { return refs.area }, trigger: trigger("bound"), children: popup("held") }))
  `), async (on) => {
    const tries = async (what, trigger, id, expect) => {
      await on.click(trigger); await on.wait(200); await on.is(what, expect, beside(on, id, trigger)); await on.press("Escape"); await on.wait(200)
    }
    await tries("below, at its start", "below", "belows", [0, 24])
    await tries("above, in the middle", "above", "aboves", [-20, -66])
    await tries("right, at its end, 10 further", "right", "rights", [80, -30])
    await tries("left, in the middle", "left", "lefts", [-123, -20])
    await tries("no room above: below", "flips", "flipped", [-20, 24])
    await tries("kept 8 from the edge of the window", "edge", "inside", [6, 20])
    await on.click("tall"); await on.wait(300)
    await on.is("onPosition limits the height and the popup stays under its trigger", [0, 20, 14], on.reads('const b = q("fitted").getBoundingClientRect(), t = q("tall").getBoundingClientRect(); return [b.x - t.x, b.y - t.y, innerHeight - b.bottom].map(Math.round)'))
    await on.press("Escape"); await on.wait(200)
    await tries("inside its boundary", "bound", "held", [-20, 20])
  }),
  scenario("right to left", parts(`
    el("view", { style: { position: "absolute", left: 500, top: 300, direction: "rtl" } }, Popover({ placement: "bottom", align: "start", offset: 4, alignOffset: 10, trigger: trigger("start"), children: popup("starts") })),
    el("view", { style: { position: "absolute", left: 500, top: 400, direction: "rtl" } }, Popover({ placement: "right", align: "start", offset: 4, trigger: trigger("side"), children: popup("sides") }))
  `), async (on) => {
    await on.click("start"); await on.wait(200)
    await on.is("start is the right edge, and alignOffset goes left", [-50, 24], beside(on, "starts", "start"))
    await on.is("the popup reads right to left too", "rtl", on.reads('return getComputedStyle(q("starts")).direction'))
    await on.press("Escape"); await on.wait(200); await on.click("side"); await on.wait(200)
    await on.is("right stays right", [84, 0], beside(on, "sides", "side"))
  }),
  scenario("close", parts(`
    at(300, 200, Popover({ ...tells("a"), placement: "bottom", align: "start", trigger: trigger("a"), children: popup("as", 120, 60, trigger("in a", { onPress: say("pressed in a") })) })),
    at(500, 200, trigger("next", { onPress: say("next") })),
    at(300, 320, Popover({ ...tells("b"), placement: "bottom", trigger: trigger("b"), children: popup("bs", 120, 60, Popover({ ...tells("c"), placement: "right", trigger: trigger("c"), children: popup("cs") })) })),
    at(300, 440, (() => { const open = nsh.signal(false); return Popover({ get open() { return open() }, onOpenChange: (e) => { say("d", () => e.open + " " + e.reason)(); if (e.reason === "triggerPress") open.set(e.open) },
      closeOnEscape: false, closeOnPressOutside: false, trigger: trigger("d"), children: popup("ds") }) })()),
    at(700, 200, (() => { let drop = nsh.keymap.bind("escape", say("shortcut")); const again = () => queueMicrotask(() => { drop(); drop = nsh.keymap.bind("escape", say("shortcut")) });
      const open = nsh.signal(false), told = tells("f"); window.__openF = () => open.set(true)
      return Popover({ ...told, get open() { return open() }, onOpenChange: (e) => { told.onOpenChange(e); open.set(e.open) }, placement: "bottom", trigger: el("view", { id: "f", style: { width: 120, height: 24 } }, el("input", { id: "message", onFocus: again, onBlur: again, style: { width: 120, height: 24 } })),
        children: el("view", { id: "fs", style: { width: 120, height: 60 } }, trigger("in f", { onPress() {} }), child("captor", 80, 20, { focusable: true, captureKeys: ["Escape"], onKeyDown: say("captor", (e) => e.key) })) }) })()),
    at(300, 560, Popover({ popupClass: "transition-opacity duration-300", popupStartingClass: "opacity-0", popupEndingClass: "opacity-0", trigger: trigger("e"), children: popup("es") }))
  `), async (on) => {
    const mine = async () => (await on.heard()).filter((line) => !line.startsWith("ENGINE"))
    await on.click("a"); await on.wait(200); await on.is("a press opens", ["a true triggerPress", "a opened"], mine)
    await on.is("the trigger says so", ["true", "dialog"], on.reads('return ["aria-expanded", "aria-haspopup"].map((n) => q("a").getAttribute(n))'))
    await on.click("as"); await on.is("a press inside leaves it", ["as"], there(on, "as"))
    await on.press("Tab"); await on.is("Tab goes in", "in a", on.focused)
    await on.press("Tab"); await on.is("and out behind the trigger", "next", on.focused)
    await on.press("Tab", ["shift"]); await on.is("and back", "in a", on.focused); await mine()
    await on.press("Escape"); await on.wait(100); await on.is("Escape closes", ["a cancel", "a false cancel", "a closed"], mine); await on.is("the focus is back", "a", on.focused)
    await on.press("Enter"); await on.wait(200); await on.is("Return opens it again", ["a true triggerPress", "a opened"], mine)
    await on.click("next"); await on.wait(200); await on.is("a press outside closes it and still presses", ["a cancel", "a closed", "a false pressOutside", "next"], async () => (await mine()).sort())
    await on.click("a"); await on.wait(200); await on.click("a"); await on.wait(200); await on.is("the trigger closes it too", [], there(on, "as")); await mine()
    await on.click("b"); await on.wait(200); await on.click("c"); await on.wait(200); await on.is("one in another", ["bs", "cs"], there(on, "bs", "cs"))
    await on.click("cs"); await on.is("a press in the inner is no press outside the outer", ["bs", "cs"], there(on, "bs", "cs"))
    await on.press("Escape"); await on.wait(150); await on.is("Escape closes the inner", ["bs"], there(on, "bs", "cs"))
    await on.press("Escape"); await on.wait(150); await on.is("then the outer", [], there(on, "bs", "cs")); await mine()
    await on.click("d"); await on.wait(150); await on.press("Escape"); await on.click("next"); await on.wait(150); await on.is("one that must stay does", ["ds"], there(on, "ds"))
    await on.click("d"); await on.wait(150); await on.is("until its trigger is pressed", [], there(on, "ds"))
    await mine(); await on.click("message"); await on.wait(300); await on.does("window.__openF()"); await on.wait(200); await on.enter("in f"); await on.wait(100); await on.is("opened from a field", "in f", on.focused); await mine()
    await on.press("Escape"); await on.wait(200); await on.is("Escape comes before a shortcut bound again since", ["f cancel", "f false cancel", "f closed"], mine)
    await on.click("message"); await on.wait(300); await on.does("window.__openF()"); await on.wait(200); await on.enter("captor"); await on.wait(100); await mine(); await on.press("Escape"); await on.wait(200)
    await on.is("content that captures Escape keeps the popup", ["captor", true, []], async () => [await on.focused(), (await there(on, "fs")()).length === 1, (await mine()).filter((line) => line.startsWith("f "))])
    await on.enter("in f"); await on.press("Escape"); await on.wait(200)
    await on.click("e"); await on.wait(600); await on.press("Escape"); await on.wait(100); await on.is("the way out is played", ["es"], there(on, "es"))
    await on.wait(600); await on.is("and ends", [], there(on, "es"))
  }),
  scenario("hover", parts(`
    at(300, 200, HoverCard({ ...tells("card"), placement: "bottom", offset: 6, openDelay: 300, closeDelay: 200, trigger: trigger("h"), children: popup("hs") })),
    at(700, 500, child("away", 80, 20))
  `), async (on) => {
    await on.hover("h"); await on.is("not at once", [], there(on, "hs"))
    await on.wait(500); await on.is("after its delay", ["hs"], there(on, "hs"))
    await on.hover("hs"); await on.wait(500); await on.is("stays under the pointer", ["hs"], there(on, "hs"))
    await on.hover("away"); await on.wait(500); await on.is("goes when the pointer left both", [], there(on, "hs"))
    await on.is("in this order", ["card true hover", "card opened", "card false hover", "card closed"], async () => (await on.heard()).filter((line) => line.startsWith("card")))
  }),
  scenario("from a list", parts(`
    el("view", { style: { position: "absolute", left: 300, top: 100, width: 240, height: 200 } }, nsh.List({ ref: (list) => { refs.list = list }, each: Array.from({ length: 2000 }, (_, i) => i), estimatedItemSize: 20, style: { height: 200, width: 240 },
      keyExtractor: (i) => String(i),
      children: (item) => { const i = item(); return i % 10 === 1 ? Popover({ placement: "right", align: "start", trigger: trigger("row" + i), children: popup("of" + i) }) : child("plain" + i, 80, 20) } })),
    at(800, 500, child("away", 80, 20))
  `), async (on) => {
    await on.wait(300); await on.click("row1"); await on.wait(200)
    await on.is("opens beside its row", [80, 0], beside(on, "of1", "row1"))
    await on.does("refs.list.scrollTo({ y: 20000, animated: false })"); await on.wait(500)
    await on.is("its row stays built far away, its neighbour does not", ["of1", "row1"], there(on, "of1", "row1", "row11"))
    await on.is("the popup waits at the edge of the window", [380, 0, 120, 60], place(on, "of1"))
    await on.press("Escape"); await on.wait(200); await on.does("refs.row1.blur(); refs.list.scrollTo({ y: 24000, animated: false })"); await on.wait(500)
    await on.is("closed and without the focus, it lets the row go", [], there(on, "of1", "row1"))
  }),
  scenario("overlay", parts(`
    (() => { const shown = nsh.signal(true); window.__shown = shown; return [
      el("scroll", { id: "scroller", style: { position: "absolute", left: 300, top: 200, width: 200, height: 200 } }, child("tall", 100, 60), child("anchor", 100, 20), child("rest", 100, 900)),
      at(700, 200, child("away", 80, 20)),
      () => shown() ? el("overlay", { anchor: refs.anchor, placement: "right", align: "start", offset: 5, onPressOutside: say("outside"), onCancel: say("cancel") }, popup("beside")) : null,
      () => shown() ? el("overlay", { class: "absolute", style: { right: 20, bottom: 30 } }, popup("corner")) : null,
      () => shown() ? el("overlay", { anchor: { x: 600, y: 400 }, placement: "bottom", align: "start", margin: 0 }, popup("point")) : null,
    ] })()
  `), async (on) => {
    const mine = async () => (await on.heard()).filter((line) => !line.startsWith("ENGINE"))
    await on.wait(300)
    await on.is("without an anchor its own style places it", [20, 30], on.reads('const b = q("corner").getBoundingClientRect(); return [innerWidth - b.right, innerHeight - b.bottom].map(Math.round)'))
    await on.is("at a point", [600, 400, 120, 60], place(on, "point"))
    await on.does("refs.scroller.scrollTo({ y: 40, animated: false })"); await on.wait(200)
    await on.is("follows what it stands beside", [105, 0], beside(on, "beside", "anchor"))
    await on.click("beside"); await on.is("inside", [], mine)
    await on.click("away"); await on.is("outside", ["outside"], mine)
    await on.press("Escape"); await on.is("Escape", ["cancel"], mine)
    await on.does("window.__shown?.set(false)"); await on.is("gone", [], there(on, "beside", "corner", "point"))
  }),
]
