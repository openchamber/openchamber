// The app's own menus and lists drawn by the page layer, against React: the sidebar's display menu, a chat's context menu
// with a submenu, a Settings list on the desktop and on a tablet. `engine` plays the same with the layer off.
const DEEP = `const all = (r) => [...r.querySelectorAll("*")].flatMap((e) => [e, ...(e.shadowRoot ? all(e.shadowRoot) : [])]);`
const OPEN = `(() => { ${DEEP} return all(document).filter((e) => /^(menuitem|menuitemcheckbox|menuitemradio|option)$/.test(e.getAttribute("role") ?? "") && e.getClientRects().length && !e.closest("[inert]")).map((e) => (e.getAttribute("aria-label") || e.textContent).trim().replace(/(Alt \\+ Click|Ctrl \\+ K, .+)$/, "")) })()`
const FOCUSED = `(() => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement; return e && /menuitem|option|combobox|button/.test(e.getAttribute("role") ?? e.tagName.toLowerCase()) ? (e.getAttribute("aria-label") || e.textContent).trim() : "none" })()`
const FOCUS_ROW = `(() => { ${DEEP} const at = all(document).filter((e) => e.tabIndex >= 0 && e.getClientRects().length && e.getBoundingClientRect().x < 280 && /Sidebar: keep the scroll/.test(e.getAttribute("aria-label") || e.textContent))[0]; at.focus() })()`
const FOCUS_SUB = `(() => { ${DEEP} all(document).filter((e) => e.getAttribute("role") === "menuitem" && e.getAttribute("aria-haspopup") && e.getClientRects().length)[0]?.focus() })()`
const BY_PAGE = `(() => { ${DEEP} return all(document).filter((e) => e.classList.contains("pg-menu")).length })()`

// The boxes of the open menus, outermost first.
const BOXES = `(() => { ${DEEP} return all(document).filter((e) => e.getAttribute("role") === "menu" && e.getClientRects().length && !e.closest("[inert]")).map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round) }) })()`
const LAST_SUB = FOCUS_SUB.replace("[0]?.focus()", ".at(-1)?.focus()")

const surfaces = [["page", "sidebar,shell,settings"], ["engine", "none"]]
const on = (side, { note, wait }, surface) => ({
  items: async (what) => note(what, await side.evaluate(OPEN)),
  fonts: async (what) => { const all = await side.evaluate(OPEN); const at = all.indexOf("Inter"); note(what, at < 0 ? [] : all.slice(at, at + 11)) },
  focus: async (what) => note(what, await side.evaluate(FOCUSED)),
  drawn: async () => { if (side.kind === "nsh") { const levels = await side.evaluate(BY_PAGE); if ((levels > 0) !== (surface !== "none")) throw new Error(`${levels} levels drawn by the page with page-dom=${surface}`) } },
  press: async (key, modifiers) => { await side.press(key, modifiers); await wait(250) },
})
const scenario = (name, query, run, more = {}) => surfaces.map(([by, surface]) => ({
  name: `${name} ${by}`, ...more, query: ({ sessions }) => `?session=${sessions.main}${query}&page-dom=${surface}`,
  run: async (side, tools) => { await side.waitText(more.waits ?? "Issues and PRs", { timeoutMs: 30_000 }); await tools.wait(6000); await run(side, tools, on(side, tools, surface)) },
}))

export const scenarios = [
  ...scenario("display menu", "", async (side, { shot, wait }, { items, focus, drawn, press }) => {
    await side.click({ label: "Display mode" }); await wait(600); await drawn(); await items("open"); await shot("open")
    await press("ArrowDown"); await focus("down"); await press("ArrowDown"); await focus("down again"); await press("End"); await focus("end"); await shot("end")
    await press("Escape"); await wait(300); await items("closed"); await focus("focus back")
    await side.press("ArrowDown"); await wait(600); await items("open by key"); await focus("on the first")
    await press("Escape"); await wait(300)
  }),
  ...scenario("chat menu", "", async (side, { shot, wait, note }, { items, focus, drawn, press }) => {
    const row = (await side.find({ contains: "Sidebar: keep the scroll" })).filter(({ x }) => x < 280)[0]
    await side.click({ x: row.x + 30, y: row.cy }, { button: "right" }); await wait(600); await drawn(); await items("open"); await shot("open")
    for (let i = 0; i < 4; i++) { await press("ArrowDown"); await focus(`down ${i + 1}`) }
    await press("Escape"); await wait(300); await items("closed")
    note("still there", (await side.find({ contains: "Sidebar: keep the scroll" })).length > 0)
    await side.click({ x: row.x + 30, y: row.cy }, { button: "right" }); await wait(500)
    await side.click({ x: 900, y: 300 }); await wait(500); await items("a press outside")
    // By key: from the button that has the focus, on the first item, into a submenu and back out.
    await side.click({ x: row.x + 30, y: row.cy }); await wait(1500)
    await side.evaluate(FOCUS_ROW); await wait(200); await focus("the row's button")
    await side.press("F10", ["shift"]); await wait(600); await items("open by key"); await press("ArrowDown"); await focus("first by key")
    await side.evaluate(FOCUS_SUB); await wait(300); await press("ArrowRight"); await wait(300); await items("submenu"); await focus("in the submenu"); await shot("submenu")
    await press("ArrowLeft"); await focus("out of the submenu"); await press("Escape"); await wait(300); await items("closed by key"); await focus("focus back on the button")
  }),
  // Without room below, a submenu lines up with the bottom of its row. The engine only moves it up into the window.
  ...scenario("low submenu", "", async (side, { shot, wait, note }, { press, drawn }) => {
    await side.click({ label: "Collapse Pages" }); await wait(800)
    const row = (await side.find({ contains: "Повтор запиту" })).filter(({ x }) => x < 280)[0]
    await side.click({ x: row.x + 30, y: row.cy }, { button: "right" }); await wait(600); await drawn()
    await side.evaluate(LAST_SUB); await wait(300); await press("ArrowRight"); await wait(600)
    note("menus", await side.evaluate(BOXES)); await shot("open")
  }, { height: 320 }).slice(0, 1),
  ...scenario("settings list", "&settings=appearance", async (side, { shot, wait, note }, { fonts, focus, drawn, press }) => {
    const [list] = await side.find({ sel: "[role=combobox]" })
    await side.click({ x: list.cx, y: list.cy }); await wait(700); await drawn(); await fonts("open"); await shot("open")
    await press("ArrowDown"); await focus("down"); await shot("down"); await press("Escape"); await wait(300); await fonts("closed"); await focus("focus back"); note("Settings stay open", (await side.find({ contains: "Color mode" })).length > 0)
  }, { height: 1000, waits: "Appearance" }),
  ...scenario("tablet list", "&settings=appearance", async (side, { shot, wait }, { fonts, drawn }) => {
    const [list] = await side.find({ sel: "[role=combobox]" })
    await side.click({ x: list.cx, y: list.cy }); await wait(900); await drawn(); await fonts("open"); await shot("open")
  }, { width: 1024, height: 1000, touch: true, waits: "Appearance" }),
  // The sheet with the chats has a z-index of its own: the menu must still be above it and take the tap.
  { name: "phone display menu", touch: true, width: 390, height: 1400, query: ({ sessions }) => `?session=${sessions.main}&page-dom=sidebar,shell`, run: async (side, { note, wait, shot }) => {
    await wait(6000); await side.click({ label: "Open sessions and projects" }); await wait(2500); await side.click({ label: "Display mode" }); await wait(900); await shot("open")
    await side.click({ contains: "Detailed rows" }); await wait(900); note("a tap chooses and closes", await side.evaluate(OPEN)); await shot("chosen")
  } },
]
