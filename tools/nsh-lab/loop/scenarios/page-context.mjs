// The panels' frame and the phone's workspace drawer drawn as page DOM (`?page-dom=context`), against React; `engine` plays the same with the layer off.
import { execFileSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"

const DEEP = `const all = (r) => [...r.querySelectorAll("*")].flatMap((e) => [e, ...(e.shadowRoot ? all(e.shadowRoot) : [])]);`
const MENU = `(() => { ${DEEP} return all(document).filter((e) => /^menuitem/.test(e.getAttribute("role") ?? "") && e.getClientRects().length && !e.closest("[inert]")).map((e) => (e.getAttribute("aria-label") || e.textContent).trim()) })()`
const FOCUSED = `(() => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement; return (e?.getAttribute("aria-label") || e?.tagName || "none").trim().toLowerCase() })()`
const PARTS = `(() => { ${DEEP} return all(document).filter((e) => e.closest?.(".pg")).length })()`
const LACKS = `[...(window.__pageLacks ?? []), ...Array.from(window.frames).flatMap((f) => { try { return [...(f.__pageLacks ?? [])] } catch { return [] } })]`
const FRAMES = `(() => { ${DEEP} return all(document).filter((e) => e.tagName === "IFRAME" && e.getBoundingClientRect().width > 100 && getComputedStyle(e).visibility === "visible").map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.width].map((n) => Math.round(n / 4)) }) })()`

const setup = async ({ state }) => {
  mkdirSync(`${state.project}/notes`, { recursive: true })
  writeFileSync(`${state.project}/notes/one.md`, "# One\n\nFirst line\nSecond line\n")
  execFileSync("git", ["-C", state.project, "add", "notes/one.md"], { stdio: "pipe" })
}
// side.click counts every click as the first, and side.drag moves a mouse.
const doubleClick = async (side, point) => {
  for (const clickCount of [1, 2]) for (const [type, buttons] of [["mousePressed", 1], ["mouseReleased", 0]]) await side.page.client.send("Input.dispatchMouseEvent", { type, ...point, button: "left", buttons, clickCount })
}
const swipe = async (side, wait, { x, y }, by) => {
  const send = (type, touchPoints) => side.page.client.send("Input.dispatchTouchEvent", { type, touchPoints })
  await send("touchStart", [{ x, y }])
  for (let step = 1; step <= 10; step++) { await wait(20); await send("touchMove", [{ x: x + by * step / 10, y }]) }
  await send("touchEnd", []); await wait(1200)
}
const tools = (side, { note, wait, kind }, surface) => {
  const find = async (labelPrefix, from = 0) => (await side.find({ labelPrefix })).filter(({ x, w }) => x >= from && w > 0)[0]
  return {
    find,
    // RECORDED DIFFERENCE: with the layer off NSH leaves the focus on the rail's button. React and the page move it into the panel.
    focus: async (name) => { if (surface !== "none") note(name, await side.evaluate(FOCUSED)) },
    // React paints its terminal into a canvas, so only NSH's text can be read.
    typed: async (name, words) => { if (kind === "react") return; await side.waitText(words[0], { timeoutMs: 5000 }).catch(() => { throw Error(`${name}: no "${words[0]}" in the terminal`) }) },
    tap: async (label, from, options) => { const at = await find(label, from); if (!at) throw Error(`no "${label}"`); await side.click({ x: at.cx, y: at.cy }, options); await wait(1500); await side.still({ quiet: 400, limit: 6000 }) },
    box: async (name, label, from) => { const at = await find(label, from); note(name, at ? [at.x, at.y].map((n) => Math.round(n / 3)) : null) },
    drawn: async (name) => {
      if (kind === "react") return
      const parts = await side.evaluate(PARTS), lacks = await side.evaluate(LACKS)
      console.log(`${name}: ${parts} parts on the page, lacks ${JSON.stringify(lacks)}`)
      if ((parts > 60) !== surface.includes("context")) throw Error(`${parts} parts on the page with page-dom=${surface}`)
    },
    shows: async (name, words, from = 0) => { const all = (await side.texts()).filter(({ box }) => box.x >= from).map(({ text }) => text.trim()); note(name, words.filter((word) => all.some((text) => text.includes(word)))) },
  }
}
const ALL = "context,git,files,workflows,board"
const both = (name, run, more = {}) => [["page", "context"], ["all panels", ALL], ["with the sidebar", `shell,sidebar,${ALL}`], ["engine", "none"]].map(([by, surface]) => ({
  name: `${name} ${by}`, theme: "dark", width: 1454, height: 841, setup, expectedConsole: (text) => text.includes("cannot change to"), ...more,
  query: ({ sessions }) => `?session=${sessions.main}&page-dom=${surface}`,
  run: async (side, context) => { await side.waitText(more.waits ?? "Issues and PRs", { timeoutMs: 30_000 }); await context.wait(6000); await run(side, context, tools(side, context, surface)) },
}))
const RAIL = 1400, PANEL = 560

export const scenarios = [
  ...both("frame", async (side, { note, wait, shot }, { tap, box, find, focus, drawn, shows }) => {
    await tap("Git", RAIL); await wait(1500); await drawn("git")
    await box("opened", "Close panel", PANEL); await focus("focus after opening"); await shows("git", ["one.md", "Commit"], PANEL)
    const edge = (await side.find({ labelPrefix: "Close panel" })).find(({ x }) => x > PANEL) && { cx: 783, cy: 600 }
    await side.drag({ x: edge.cx, y: edge.cy }, { x: 90, ms: 400 }); await wait(900); await box("narrower by the mouse", "Stage all changes", PANEL)
    await tap("Expand panel", PANEL); await box("expanded", "Stage all changes"); await shot("expanded"); await tap("Collapse panel")
    await tap("Close panel", PANEL); await wait(600); note("closed", (await find("Close panel", PANEL)) === undefined); await shot("closed")
    await tap("Git", RAIL); await box("open again", "Stage all changes", PANEL); await shot("again")
  }),
  ...both("tabs", async (side, { note, wait, shot }, { tap, drawn, shows }) => {
    const strip = async (name) => note(name, (await side.controls()).filter(({ role, box }) => role === "tab" && box.x > PANEL && box.y < 100).sort((a, b) => a.box.x - b.box.x).map(({ label }) => label.split(":")[0]))
    await tap("Files", RAIL); await wait(1500); await drawn("files")
    for (const file of ["package.json", "README.md", "tsconfig.json"]) { const row = (await side.texts()).filter(({ text, box }) => text.trim() === file && box.x > 1150)[0].box; await doubleClick(side, { x: row.x + 10, y: row.y + 8 }); await wait(1500) }
    await strip("opened"); await shot("opened")
    if ((await side.controls()).filter(({ role, box }) => role === "tab" && box.x > PANEL && box.y < 100).length !== 3) throw Error("three files did not open three tabs")
    const tab = async (name) => (await side.controls()).find(({ label, role, box }) => role === "tab" && label.split(":")[0] === name && box.x > PANEL && box.y < 100)?.box
    const last = await tab("tsconfig.json")
    if (last) {
      await side.click({ x: last.x + 30, y: last.y + 15 }, { button: "right" }); await wait(700); note("the tab's menu", await side.evaluate(MENU)); await shot("menu")
      await side.press("Escape"); await wait(500); note("closed menu", await side.evaluate(MENU))
      await side.drag({ x: last.x + 30, y: last.y + 15 }, { x: -260, ms: 600 }); await wait(1000)
    }
    await strip("moved"); await shows("the editor", ["compilerOptions"], PANEL)
    await tap("Close tsconfig.json", PANEL).catch(() => note("close button", null)); await strip("one closed"); await shot("closed one")
  }),
  ...both("surfaces", async (side, { shot }, { tap, box, drawn, shows }) => {
    for (const [label, words] of [["Project knowledge", ["Notes", "Todo", "Plans"]], ["Context", ["Session Totals", "Last Assistant Message", "Raw Messages"]], ["Walkthrough", ["All uncommitted", "No walkthrough yet", "Generate walkthrough"]]]) {
      await tap(label, RAIL); await drawn(label); await box(`${label}: the panel`, "Close panel", PANEL); await shows(label, words, PANEL); await shot(label)
    }
  }),
  ...both("zones", async (side, { note, wait, shot }, { tap, box, drawn, shows, typed }) => {
    await tap("Terminal", RAIL); await wait(2500); await drawn("terminal")
    await side.type("echo first-$((1+1))"); await side.press("Enter"); await wait(1500); await typed("typed", ["first-2"])
    await tap("Terminal", RAIL, { button: "right" }); note("the rail's menu", await side.evaluate(MENU))
    await side.click({ text: "Move panel to the bottom" }); await wait(2500); await box("at the bottom", "Close panel"); await shot("bottom")
    await typed("keeps its text", ["first-2"])
    await side.click({ x: 700, y: 760 }); await side.type("echo second-$((2+2))"); await side.press("Enter"); await wait(1500); await typed("types there", ["second-4"])
    await tap("Git", RAIL); await wait(1500); await typed("both", ["second-4"]); await shows("both", ["one.md"]); await shot("both")
    await tap("Terminal", RAIL); await wait(1200); await box("closed below", "Close panel", PANEL); await shows("closed below: git", ["one.md"])
  }),
  ...both("browser", async (side, { note, wait, shot }, { tap, drawn }) => {
    await tap("Browser", RAIL); await wait(1500); await drawn("browser")
    await side.waitText("localhost:", { timeoutMs: 15_000 }); await wait(800)
    const server = (await side.texts()).filter(({ text, box }) => /^localhost:\d+$/.test(text.trim()) && box.x > PANEL)[0].box
    await side.click({ x: server.x - 120, y: server.y + server.h / 2 }); await wait(3500)
    note("a page", await side.evaluate(FRAMES)); await shot("page")
    await tap("Git", RAIL); note("behind another panel", await side.evaluate(FRAMES)); await tap("Browser", RAIL); await wait(1000); note("back", await side.evaluate(FRAMES))
  }),
  ...both("side chat", async (side, { note, wait, shot }, { drawn, shows, box }) => {
    const chat = (await side.texts()).find(({ text, box }) => box.x < 200 && text.includes("Sidebar: keep the scroll")).box
    await side.click({ x: chat.x + 30, y: chat.y + chat.h / 2 }, { button: "right" }); await wait(800); await side.click({ text: "Open in Side Panel" }); await wait(4000); await drawn("side chat")
    await box("its header", "Close panel", PANEL); await shot("open")
    await shows("its words", ["Sidebar: keep the scroll"], PANEL)
    // NSH has no message field here yet on either path; the piece "side-chat-composer" adds it.
    await side.click({ label: "Expand panel" }); await wait(1500); await shot("wide")
  }),
  ...both("drags", async (side, { note, wait, shot }, { find, tap, box, shows }) => {
    await tap("Git", RAIL); await wait(1000); const top = await find("Close panel", PANEL)
    await side.drag({ x: 1015, y: top.cy }, { x: -425, y: 660, ms: 700 }); await wait(2000); await box("the header dropped", "Close panel"); await box("its content", "Stage all changes"); await shot("dropped")
    await shows("git", ["one.md", "Commit"])
  }),
  ...both("drawer", async (side, { note, wait, shot }, { tap, box, drawn, shows }) => {
    await tap("Open workspace panel"); await wait(1200); await drawn("drawer"); await box("open", "Close"); await shot("open")
    for (const name of ["Files", "Terminal", "Git"]) { await tap(name); await wait(1500); await box(`${name}: the tab`, name) }
    await shows("git", ["Staged", "Commit"]); await tap("Close"); await wait(800); note("closed", (await side.find({ label: "Close" })).filter(({ x }) => x >= 0 && x < 390).length)
    await tap("Open workspace panel"); await wait(1000); await shows("again", ["Staged", "Commit"])
    const open = async () => (await side.find({ label: "Close" })).filter(({ x }) => x >= 0 && x < 390).length
    await swipe(side, wait, { x: 6, y: 420 }, 40); note("a short swipe leaves it", await open())
    await swipe(side, wait, { x: 200, y: 420 }, 150); note("a swipe from the middle leaves it", await open())
    await swipe(side, wait, { x: 6, y: 420 }, 220); note("closed by a swipe", await open()); if (await open()) throw Error("the swipe did not close the drawer")
    await tap("Open workspace panel"); await side.press("Escape"); await wait(1200); note("closed by Escape", (await side.find({ label: "Close" })).filter(({ x }) => x >= 0 && x < 390).length); await shot("end")
  }, { width: 390, height: 844, touch: true, waits: "3m 14s" }),
]
