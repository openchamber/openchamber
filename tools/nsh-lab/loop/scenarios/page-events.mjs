// What the page layer (packages/nsh/src/web/page) hears and does, tried in Chrome with a real mouse, fingers and keys on
// elements it made itself, inside a view of the engine that listens to the same events. React has no such elements, so its
// side notes what is expected and `pair` compares NSH with that.
const HAS_REALM = `Array.from(window.frames).some((each) => { try { return !!each.__nsh_browser_realm } catch { return false } })`
const FRAME = `const frame = Array.from(window.frames).find((each) => { try { return each.__nsh_browser_realm } catch { return false } }), modules = frame.__nsh_browser_realm.modules, rt = modules.get("nsh:rt"), nsh = modules.get("nsh"), seam = frame.__nsh_page;`

// The layer's own context for the engine view a page is held in, as the open page of Settings has it: what the engine draws
// inside a page, and a dialog, are attached to that view.
const HOST_KEY = `(() => { ${FRAME} const roots = (r) => [r, ...[...r.querySelectorAll("*")].flatMap((e) => e.shadowRoot ? roots(e.shadowRoot) : [])]
  for (const r of roots(document)) for (const e of r.querySelectorAll(".pg *")) for (let at = e.$page?.owner?.context; at; at = at.parent) if (seam.engine.isNode(at.value)) { window.__hostKey = at.key; return true }
  return false })()`

const build = (source) => `(() => { ${FRAME}
  const log = window.__heard = []
  const say = (name, read = () => "") => (event) => { log.push((name + " " + (read(event) ?? "")).trim()) }
  const refs = window.__refs = {}
  const el = (tag, props = {}, ...children) => {
    const node = rt.element(tag)
    const { id, ...rest } = props
    if (id) { refs[id] = null; rt.prop(node, "testID", id); rt.prop(node, "ref", (ref) => { refs[id] = ref }) }
    for (const [name, value] of Object.entries(rest)) rt.prop(node, name, value)
    for (const child of children) rt.append(node, typeof child === "string" ? rt.text(child) : child)
    return node
  }
  const box = (id, props = {}, ...children) => el("view", { id, style: { width: 160, height: 32, flexShrink: 0 }, ...props }, ...(children.length ? children : [el("text", {}, id)]))
  nsh.mount(() => {
    const outer = rt.element("view")
    rt.prop(outer, "class", "absolute inset-0 bg-background")
    rt.prop(outer, "style", { zIndex: 1000 })
    for (const name of ["onPress", "onLongPress", "onKeyDown", "onWheel", "onContextMenu", "onTouchStart", "onMouseUp"]) rt.prop(outer, name, say("ENGINE " + name))
    const host = rt.element("view")
    rt.prop(host, "class", "h-full w-full")
    rt.append(outer, host)
    let page; seam.within(true, () => { page = rt.element("view") })
    page.classList.add("pg")
    page.style.cssText = "display:flex;flex-direction:column;width:100%;height:100%;font:14px sans-serif"
    seam.hold(host, page)
    seam.within(true, () => { const owner = seam.reactive.getOwner(); owner.context = { parent: owner.context, key: window.__hostKey, value: host }; const made = (${source})({ el, box, say, refs, nsh, rt, seam, modules }); for (const each of [made].flat()) rt.append(page, each) })
    return outer
  })
})()`

const at = async (side, id) => side.evaluate(`(() => { const roots = (r) => [r, ...[...r.querySelectorAll("*")].flatMap((e) => e.shadowRoot ? roots(e.shadowRoot) : [])]; for (const r of roots(document)) { const e = r.querySelector('[data-testid="${id}"]'); if (e) { const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 } } } return null })()`)
const heard = (side) => side.evaluate("window.__heard.splice(0)")
const focused = (side) => side.evaluate(`(() => { let n = document.activeElement; while (n?.shadowRoot?.activeElement) n = n.shadowRoot.activeElement; return n?.getAttribute("data-testid") ?? "" })()`)

// The layer starts with the first surface that is on.
const query = ({ sessions }) => `?session=${sessions.main}&settings=general&page-dom=settings`
/** Other parts of the page layer (popover, menu, dialog) build their scenarios with it too. */
export const scenario = (name, source, run) => ({ name, query, run: async (side, tools) => {
  const nsh = side.kind !== "react"
  if (nsh) {
    await side.waitText("Running work", { timeoutMs: 30_000 })
    // The page can load itself once more as it opens, and takes a harness built too early with it.
    for (let same = 0, i = 0; same < 15 && i < 150; i++) { same = await side.evaluate(HAS_REALM).catch(() => false) ? same + 1 : 0; await tools.wait(100) }
    await side.waitText("Running work", { timeoutMs: 30_000 })
    for (let i = 0; i < 100 && !(await side.evaluate(HOST_KEY)); i++) await tools.wait(100)
    await side.press("Escape"); await tools.wait(600)
    await side.evaluate(build(source.toString()))
  }
  await tools.wait(300)
  const on = {
    is: async (what, expect, read = () => heard(side)) => { tools.note(what, nsh ? await read() : expect) },
    click: async (id, options) => { if (nsh) await side.click(await at(side, id), options); await tools.wait(80) },
    double: async (id) => { if (!nsh) return; const p = await at(side, id); for (const clickCount of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) await side.page.client.send("Input.dispatchMouseEvent", { type, ...p, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount }); await tools.wait(80) },
    hover: async (id, ms = 120) => { if (nsh) await side.page.mouse("mouseMoved", await at(side, id)); await tools.wait(ms) },
    hold: async (id, ms) => { if (!nsh) return; const p = await at(side, id); await side.page.mouse("mouseMoved", p); await side.page.client.send("Input.dispatchMouseEvent", { type: "mousePressed", ...p, button: "left", buttons: 1, clickCount: 1 }); await tools.wait(ms); await side.page.client.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...p, button: "left", buttons: 0, clickCount: 1 }); await tools.wait(80) },
    drag: async (id, by) => { if (nsh) await side.drag(await at(side, id), { ms: 200, ...by }); await tools.wait(120) },
    wheel: async (id, by) => { if (nsh) await side.wheel(await at(side, id), { steps: 1, ...by }); await tools.wait(200) },
    touch: async (id, moves, ms = 30) => {
      if (!nsh) return
      const p = await at(side, id), send = (type, touchPoints) => side.page.client.send("Input.dispatchTouchEvent", { type, touchPoints })
      await send("touchStart", [p]); await tools.wait(ms)
      for (const [x, y] of moves) { await send("touchMove", [{ x: p.x + x, y: p.y + y }]); await tools.wait(30) }
      await send("touchEnd", []); await tools.wait(120)
    },
    files: async (id, types) => {
      if (!nsh) return
      const p = await at(side, id), data = { items: [], files: ["/etc/hostname"], dragOperationsMask: 1 }
      for (const type of types) { await side.page.client.send("Input.dispatchDragEvent", { type, ...p, data }); await tools.wait(120) }
    },
    press: async (key, modifiers) => { if (nsh) await side.press(key, modifiers); await tools.wait(80) },
    type: async (text) => { if (nsh) await side.type(text); await tools.wait(80) },
    enter: async (id) => { if (nsh) await on.reads(`q(${JSON.stringify(id)}).focus()`)(); await tools.wait(150) },
    does: async (code) => { const result = nsh ? await side.evaluate(`(async () => { ${FRAME} const refs = window.__refs; ${code} })()`) : undefined; await tools.wait(150); return result },
    reads: (code) => () => side.evaluate(`(async () => { ${FRAME} const refs = window.__refs; const q = (id) => { const roots = (r) => [r, ...[...r.querySelectorAll("*")].flatMap((e) => e.shadowRoot ? roots(e.shadowRoot) : [])]; for (const r of roots(document)) { const e = r.querySelector('[data-testid="' + id + '"]'); if (e) return e } }; ${code} })()`),
    focused: () => focused(side),
    heard: () => nsh ? heard(side) : [],
    wait: tools.wait,
  }
  await run(on)
} })

export const scenarios = [
  scenario("press", ({ box, el, say }) => [
    box("plain", { onPress: say("plain", (e) => e.clickCount), onFocus: say("focus"), onBlur: say("blur") }),
    box("parts", { onPressDown: say("down"), onPressUp: say("up"), onPress: say("press") }),
    box("long", { onLongPress: say("held"), delayLongPress: 200, onPress: say("press") }),
    el("view", { id: "around", onPress: say("around"), style: { padding: 8 } }, box("inner", { onPress: say("inner") }), box("off", { onPress: say("off"), disabled: true }), el("view", { disabled: true }, box("fenced", { onPress: say("fenced") })), box("quiet")),
    el("view", { focusable: false }, box("tool", { onPress: say("tool") })),
    box("nothing"),
  ], async (on) => {
    await on.click("plain"); await on.is("one click is one press, and only of the page", ["ENGINE onTouchStart", "focus", "ENGINE onMouseUp", "plain 1"]); await on.is("and gives it the focus", "plain", on.focused)
    await on.click("tool"); await on.is("a tool of the focused one leaves it there", "plain", on.focused); await on.heard()
    await on.double("plain"); await on.is("a double click counts", ["ENGINE onTouchStart", "ENGINE onMouseUp", "plain 1", "ENGINE onTouchStart", "ENGINE onMouseUp", "plain 2"])
    await on.click("parts"); await on.is("in, out and press", ["down", "ENGINE onTouchStart", "blur", "up", "ENGINE onMouseUp", "press"])
    await on.hold("long", 400); await on.is("a long press is no press", ["ENGINE onTouchStart", "held", "ENGINE onMouseUp"])
    await on.click("long"); await on.is("a short one is", ["ENGINE onTouchStart", "ENGINE onMouseUp", "press"])
    await on.click("inner"); await on.is("the innermost takes it", ["ENGINE onTouchStart", "ENGINE onMouseUp", "inner"])
    await on.click("off"); await on.is("a disabled control stops it", ["ENGINE onTouchStart", "ENGINE onMouseUp"])
    await on.click("fenced"); await on.is("and so does one in a disabled view", ["ENGINE onTouchStart", "ENGINE onMouseUp"])
    await on.click("quiet"); await on.is("the control around takes a press on its content", ["ENGINE onTouchStart", "ENGINE onMouseUp", "around"])
    await on.click("nothing"); await on.is("what the page leaves goes on to the view, once", ["ENGINE onTouchStart", "ENGINE onMouseUp", "ENGINE onPress"])
    const ring = on.reads('return [q("plain").matches(":focus"), q("plain").matches(":focus-visible")]')
    await on.heard(); await on.does("refs.plain.focus()"); await on.is("focus() after a press shows no ring", [true, false], ring)
    await on.press("x"); await on.is("a key typed later shows it", [true, true], ring)
    await on.is("and is no second focus", ["focus", "ENGINE onKeyDown"])
    await on.does("refs.plain.blur(); refs.plain.focus()"); await on.is("and so does focus() after a key", [true, true], ring)
  }),
  scenario("drag", ({ box, el, say }) => [
    box("row", { onPress: say("row") }),
    box("slow", { onLongPress: say("held"), delayLongPress: 200, onPress: say("slow") }),
    el("view", { id: "message", onPress: say("message"), style: { alignSelf: "flex-start" } }, el("view", { selectable: true }, el("text", { id: "reads" }, "some words to read and to select"))),
    el("text", { id: "words", selectable: true, onPress: say("words"), style: { alignSelf: "flex-start" } }, "some words to read and to select"),
    el("view", { selectable: true, style: { alignSelf: "flex-start", flexDirection: "row", gap: 8 } }, el("text", { id: "beside" }, "words beside"), el("view", { role: "button", onPress: say("lab", (e) => e.clickCount) }, el("text", { id: "label" }, "label of a button"))),
    el("view", { onPress: say("card"), style: { alignSelf: "flex-start" } }, el("view", { selectable: true }, el("text", {}, "words around"), el("view", { role: "button", onPress: say("inside", (e) => e.clickCount) }, el("text", { id: "inside" }, "a button inside")))),
  ], async (on) => {
    const pressed = async () => (await on.heard()).filter((each) => !each.startsWith("ENGINE"))
    const selected = on.reads("return getSelection().toString().length > 0")
    await on.drag("row", { x: 40, steps: 4 }); await on.is("a control is pressed, as a click in a browser", ["row"], pressed)
    await on.drag("slow", { x: 40, steps: 4, ms: 500 }); await on.is("a mouse that moved holds nothing down", ["slow"], pressed)
    for (const [id, name] of [["reads", "message"], ["words", "words"]]) {
      await on.drag(id, { x: 40, steps: 4 }); await on.is(`${id}: selecting is no press`, [], pressed); await on.is(`${id}: selected`, true, selected)
      await on.click(id); await on.is(`${id}: a click on what is selected only lets go of it`, [], pressed); await on.is(`${id}: nothing selected`, false, selected)
      await on.click(id); await on.is(`${id}: the next one is a press`, [name], pressed)
    }
    for (const [id, name] of [["label", "lab"], ["inside", "inside"]]) {
      await on.double(id); await on.is(`${id}: quick clicks in selectable text both press`, [`${name} 1`, `${name} 2`], pressed)
      await on.wait(700); await on.click(id); await on.is(`${id}: and so does the next`, [`${name} 1`], pressed)
    }
    await on.drag("beside", { x: 110, steps: 6 }); await on.is("words selected up to a button", true, selected); await on.is("press nothing", [], pressed)
    await on.click("label"); await on.is("and the button is pressed at once", ["lab 1"], pressed)
  }),
  scenario("mouse", ({ box, el, say }) => [
    el("view", { id: "row", onMouseEnter: say("in row"), onMouseLeave: say("out row"), style: { padding: 8 } }, box("a", { onMouseEnter: say("in a", (e) => e.pointerType), onMouseLeave: say("out a") }), box("b", { onMouseMove: say("move b", (e) => Math.round(e.position.y)), onMouseUp: say("up b", (e) => e.button) })),
    box("menu", { onContextMenu: say("menu", (e) => [e.pointerType, Math.round(e.position.x)].join()), onPress: say("pressed") }),
    box("wheel", { onWheel: say("wheel", (e) => e.delta.y) }),
    el("scroll", { id: "scroll", onScroll: say("scroll", (e) => e.offset.y), onScrollEnd: say("end", (e) => e.offset.y), style: { height: 100, width: 160 } }, el("view", { style: { height: 600 } })),
    el("scroll", { id: "kept", style: { height: 100, width: 160 } }, box("taker", { onWheel: say("taker", (e) => e.delta.y) }), el("view", { style: { height: 600 } })),
  ], async (on) => {
    await on.hover("a"); await on.is("enter from outside in", ["in row", "in a mouse"])
    await on.hover("b"); await on.is("inside the row only the child changes", ["out a", "move b 16"])
    await on.click("b"); await on.is("release", ["ENGINE onTouchStart", "up b left", "ENGINE onPress"], async () => (await on.heard()).filter((l) => !l.startsWith("move") && !l.startsWith("ENGINE onMouseUp")))
    await on.hover("menu"); await on.is("leave", ["out row"])
    await on.click("menu", { button: "right" }); await on.is("context menu, no press", ["menu mouse,80", "ENGINE onMouseUp"])
    await on.wheel("wheel", { y: 40 }); await on.is("a wheel listener takes the wheel", ["wheel 40"])
    await on.wheel("taker", { y: 60 }); await on.is("and keeps it from the scroller around it", ["taker 60"]); await on.is("which stays", 0, on.reads('return q("kept").scrollTop'))
    await on.heard(); await on.wheel("scroll", { y: 120 }); await on.wait(500)
    await on.is("a scroller scrolls and says where it stopped", ["scroll 120", "end 120"], async () => { const all = await on.heard(); return [all.filter((l) => l.startsWith("scroll")).at(-1), ...all.filter((l) => !l.startsWith("scroll"))] })
  }),
  scenario("keys", ({ box, el, say, nsh }) => {
    nsh.keymap.bind("mod+j", say("mod+j"))
    nsh.keymap.bind("ctrl+j", say("ctrl+j"))
    window.__bindEnter = () => nsh.keymap.bind("enter", say("bound enter"), { when: "always", forFocus: true, overFocused: true })
    nsh.keymap.bind("escape", say("bound escape"))
    return [
      box("one", { onPress: say("one"), onFocus: say("focus one"), onBlur: say("blur one") }),
      el("view", { id: "group", onFocusIn: say("group in"), onFocusOut: say("group out"), onKeyDown: say("group key", (e) => e.key + (e.defaultPrevented ? " taken" : "")), style: { padding: 4 } },
        box("two", { onPress: say("two"), onKeyDown: say("two key", (e) => e.key), onKeyUp: say("two up", (e) => e.key) }),
        box("three", { onPress: say("three"), captureKeys: ["ArrowDown", "Enter"] })),
      box("skipped", { focusable: false, onPress: say("skipped") }),
      box("off", { disabled: true, onPress: say("off") }),
      el("view", { disabled: true }, box("inside off", { onPress: say("inside off") }), el("input", { id: "field off" })),
      box("reader", { focusable: true }),
    ]
  }, async (on) => {
    await on.does("refs.one.focus()"); await on.is("focus()", ["focus one"]); await on.is("focused", "one", on.focused)
    await on.press("Enter"); await on.is("Return presses once", ["ENGINE onKeyDown", "one"])
    await on.press(" "); await on.is("Space presses once", ["ENGINE onKeyDown", "one"])
    await on.press("Tab"); await on.is("Tab", ["blur one", "group in", "two up Tab"], async () => (await on.heard()).filter((l) => !/onKey/.test(l))); await on.is("second stop", "two", on.focused)
    await on.press("x"); await on.is("keys bubble, inner first, and go on to the view", ["two key x", "group key x", "ENGINE onKeyDown", "two up x"])
    await on.press("Tab"); await on.is("third stop", "three", on.focused); await on.heard()
    await on.press("ArrowDown"); await on.is("a captured key", ["group key ArrowDown taken"])
    await on.press("Enter"); await on.is("a captured Return presses nothing", ["group key Enter taken"])
    await on.press("Tab"); await on.is("past what is off", "reader", on.focused); await on.is("group left", ["group key Tab", "ENGINE onKeyDown", "group out"], async () => (await on.heard()).sort((a, b) => a.startsWith("group out") - b.startsWith("group out")))
    await on.press("Tab", ["shift"]); await on.is("back", "three", on.focused); await on.heard()
    await on.does("refs.two.focus()"); await on.heard()
    await on.press("j", ["ctrl"]); await on.is("a shortcut fires once", ["ctrl+j"], async () => (await on.heard()).filter((l) => l.includes("+j")).slice(-1))
    await on.does("refs.one.focus(); window.__unbind = window.__bindEnter()"); await on.heard()
    await on.press("Enter"); await on.is("a binding for the focus comes before the control", ["bound enter"])
    await on.does("window.__unbind()")
    await on.press("Escape"); await on.is("Escape", ["bound escape"])
    await on.does("refs.one.blur()"); await on.is("blur()", ["blur one"])
  }),
  scenario("touch", ({ box, say, modules }) => {
    const pan = modules.get("nsh/gesture").PanResponder.create({ onStartShouldSetPanResponder: () => false, onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 4, onPanResponderGrant: say("grant"), onPanResponderMove: say("moved", (_) => ""), onPanResponderRelease: say("release") })
    const x = modules.get("nsh/animated").createAnimatedValue(0)
    return [
      box("raw", { onTouchStart: say("start"), onTouchMove: say("move"), onTouchEnd: say("end"), onPress: say("raw press") }),
      box("responder", { ...pan.panHandlers, onPress: say("responder press") }),
      box("pan", { pan: { x }, onPanStart: say("pan start"), onPanEnd: say("pan end", (e) => Math.round(e.translation.x) + (e.cancelled ? " cancelled" : "")), onPress: say("pan press") }),
      box("held", { onLongPress: say("held"), onPress: say("held press") }),
      el("scroll", { id: "swiped", onScrollDragStart: say("swipe"), style: { height: 80, width: 160, flexShrink: 0 } }, box("on it", { onPress: say("pressed") }), el("view", { style: { height: 400 } })),
    ]
  }, async (on) => {
    await on.touch("raw", []); await on.is("a tap", ["start", "ENGINE onTouchStart", "end", "raw press"])
    await on.drag("raw", { x: 8, steps: 1 }); await on.is("a mouse touches too", ["start", "ENGINE onTouchStart", "move", "end", "ENGINE onMouseUp", "raw press"])
    await on.drag("responder", { x: 60, steps: 4 }); await on.is("a responder takes the drag, no press", ["ENGINE onTouchStart", "grant", "moved", "release", "ENGINE onMouseUp"], async () => [...new Set(await on.heard())])
    await on.click("responder"); await on.is("a click on it is a press", ["ENGINE onTouchStart", "ENGINE onMouseUp", "responder press"])
    await on.drag("pan", { x: 60, steps: 6 }); await on.is("pan", ["ENGINE onTouchStart", "pan start", "pan end 60", "ENGINE onMouseUp"])
    await on.click("pan"); await on.is("no pan, a press", ["ENGINE onTouchStart", "ENGINE onMouseUp", "pan press"])
    await on.touch("held", [], 700); await on.is("a finger held", ["ENGINE onTouchStart", "held"])
    await on.touch("held", [[0, 6], [0, 30]]); await on.is("a finger that moves presses nothing", ["ENGINE onTouchStart"])
    await on.touch("on it", [[0, -8], [0, -20], [0, -40]]); await on.is("a finger that scrolls says so and presses nothing", ["ENGINE onTouchStart", "swipe"])
  }),
  scenario("files", ({ box, el, say }) => [
    el("view", { id: "zone", onFileDragEnter: say("enter", (e) => e.mimeTypes.length), onFileDragLeave: say("leave"), onFileDrop: say("drop", (e) => e.files.map((f) => f.name + (f.file ? " read" : "")).join()), style: { padding: 8 } }, box("inside")),
    box("outside"),
  ], async (on) => {
    await on.files("inside", ["dragEnter", "dragOver"]); await on.is("files come in", ["enter 1"])
    await on.files("outside", ["dragOver", "dragCancel"]); await on.is("and leave", ["leave"])
    await on.files("inside", ["dragEnter", "dragOver", "drop"]); await on.is("and drop", ["enter 1", "drop hostname read"])
  }),
  scenario("names and refs", ({ box, el, say, refs }) => [
    box("button", { onPress: say("b"), accessibilityLabel: "Save", accessibilityHint: "Keeps it", accessibilityState: { expanded: false, hasPopup: true } }),
    box("switch", { role: "switch", accessibilityState: { checked: true }, onPress: say("s") }),
    box("slider", { role: "slider", focusable: true, accessibilityValue: { min: 0, max: 10, now: 4, text: "four" } }),
    box("heading", { role: "header", accessibilityLevel: 2 }),
    box("live", { accessibilityLiveRegion: "polite" }),
    box("hidden", { accessibilityElementsHidden: true, onPress: say("h") }),
    box("box", { role: "combobox", focusable: true, ref: undefined, accessibilityState: { hasPopup: true } }),
    el("text", { id: "words", selectable: true, onSelectionChange: say("selected", (e) => e.text) }, "some words"),
    el("scroll", { id: "list", style: { height: 60, width: 160, flexShrink: 0 } }, el("view", { style: { height: 300 } }), box("last")),
  ], async (on) => {
    const attrs = (id, ...names) => on.reads(`return ${JSON.stringify(names)}.map((n) => q("${id}").getAttribute(n))`)
    await on.is("button", ["button", "Save", "Keeps it", "false", "true", "0"], attrs("button", "role", "aria-label", "aria-description", "aria-expanded", "aria-haspopup", "tabindex"))
    await on.is("switch", ["switch", "true"], attrs("switch", "role", "aria-checked"))
    await on.is("slider", ["slider", "0", "10", "4", "four"], attrs("slider", "role", "aria-valuemin", "aria-valuemax", "aria-valuenow", "aria-valuetext"))
    await on.is("heading", ["heading", "2"], attrs("heading", "role", "aria-level"))
    await on.is("live", ["polite"], attrs("live", "aria-live"))
    await on.is("hidden", ["true", null], attrs("hidden", "aria-hidden", "tabindex"))
    await on.is("combobox", ["combobox", "listbox"], attrs("box", "role", "aria-haspopup"))
    await on.does("refs.words.selectAll()"); await on.is("selectAll", ["selected some words"])
    await on.does("refs.words.clearSelection()"); await on.is("clearSelection", ["selected"])
    await on.is("measure", [160, 32], on.reads("const { bounds } = await refs.button.measure(); return [bounds.size.width, bounds.size.height]"))
    await on.does("refs.list.scrollTo({ y: 50, animated: false })"); await on.is("scrollTo", 50, on.reads('return q("list").scrollTop'))
    await on.does("refs.list.scrollToEnd({ animated: false })"); await on.is("scrollToEnd", 272, on.reads('return q("list").scrollTop'))
    await on.does("refs.list.scrollTo({ y: 0, animated: false }); refs.last.reveal({ animated: false })"); await on.is("reveal", 272, on.reads('return q("list").scrollTop'))
  }),
]

