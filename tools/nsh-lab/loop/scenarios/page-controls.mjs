// Checkbox, switch, tabs, slider, color picker and file drop drawn by the page layer (packages/nsh/src/web/page/components),
// by mouse, finger and key. `picker` has no counterpart in React, which opens the browser's own: there React's side notes what is expected.
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const DEEP = `const all = (r) => [...r.querySelectorAll("*")].flatMap((e) => [e, ...(e.shadowRoot ? all(e.shadowRoot) : [])]);`
const FOCUS = `(() => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement; return e && e !== document.body ? [e.getAttribute("role") ?? (e.type === "range" ? "slider" : e.type), (e.getAttribute("aria-label") ?? e.textContent ?? "").slice(0, 50), e.matches(":focus-visible") ? "ring" : "no ring"].join(" | ") : "nothing" })()`
const named = (label, read) => `(() => { ${DEEP} const e = all(document).find((e) => (e.getAttribute?.("aria-label") ?? "") === ${JSON.stringify(label)} && window.__kit.shown(e) && (/^(switch|checkbox|slider|textbox)$/.test(e.getAttribute("role") ?? "") || e.matches("input"))); return e ? (${read})(e) : null })()`
const state = (label) => named(label, `(e) => e.getAttribute("aria-checked") ?? e.getAttribute("aria-valuenow") ?? e.value`)

const enter = async (side) => {
  const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 }
  await side.page.client.send("Input.dispatchKeyEvent", { type: "keyDown", ...key, text: "\r" })
  await side.page.client.send("Input.dispatchKeyEvent", { type: "keyUp", ...key })
}

const page = (name, section, run, more = {}) => ({ name, query: ({ sessions }) => `?session=${sessions.main}&settings=${section}&page-dom=settings`, ...more, run: async (side, tools) => {
  await side.wait({ sel: "input[placeholder='Search settings']" }, { timeoutMs: 30_000 }); await tools.wait(3000)
  const box = async (label) => side.evaluate(named(label, `(e) => { const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width } }`))
  await run(side, {
    ...tools, box,
    track: (label) => side.evaluate(named(label, `(e) => { const b = (e.matches("input") ? e : e.parentElement.parentElement).getBoundingClientRect(); return { x: b.x, y: b.y + b.height / 2, w: b.width } }`)),
    is: async (what, label) => { await tools.wait(500); tools.note(what, await side.evaluate(state(label))) },
    focus: async (what) => { await tools.wait(150); tools.note(what, await side.evaluate(FOCUS)) },
  })
} })

const toggles = (label, neighbour) => async (side, { box, is, focus, shot }) => {
  await side.click(await box(label)); await is("a click", label); await focus("the focus after it")
  await side.press(" "); await is("Space", label); await focus("shows its ring")
  await enter(side); await is("Enter", label)
  await side.press("Tab"); await focus("Tab"); await side.press("Tab", ["shift"]); await focus("back")
  await shot("focused")
  await side.click(await box(neighbour)); await is("the neighbour", neighbour); await is("and this one stays", label)
}

const THEME = {
  metadata: { id: "dropped-dark", name: "Dropped", variant: "dark" },
  colors: {
    primary: { base: "#ffffff" },
    surface: { background: "#000000", foreground: "#ffffff", muted: "#111111", mutedForeground: "#eeeeee", elevated: "#222222" },
    interactive: { border: "#444444" },
    status: { error: "#ff0000", warning: "#ffaa00", success: "#00ff00", info: "#0000ff" },
    syntax: { base: { keyword: "#111111", string: "#222222", number: "#333333", function: "#444444", variable: "#555555", type: "#666666", comment: "#777777", operator: "#888888" } },
  },
}
const withPackage = async (act) => {
  const folder = mkdtempSync(join(tmpdir(), "page-controls-")), file = join(folder, "dropped.octheme")
  execFileSync("python3", ["-I", "-c", "import sys, zipfile; z = zipfile.ZipFile(sys.argv[1], 'w'); z.writestr('theme.json', sys.argv[2]); z.close()", file, JSON.stringify(THEME)])
  try { await act(file) } finally { rmSync(folder, { recursive: true, force: true }) }
}
export const scenarios = [
  page("checkbox", "notifications", toggles("Mute mobile push while desktop is active", "Enable notifications")),
  page("switch", "general", toggles("Workflow tool", "Shorten sleeping leads")),
  page("tabs", "chat", async (side, { focus, shot, wait }) => {
    await side.click({ text: "Messages" }); await wait(700); await focus("a clicked tab has the focus and no ring"); await shot("clicked")
  }),
  page("slider", "voice", async (side, { track, is, focus, shot }) => {
    const label = "Speech rate", { x, y, w } = await track(label)
    for (const part of [0.25, 0.8]) { await side.click({ x: x + w * part, y }); await is(`a click at ${part} of the track`, label) }
    await focus("the focus after it")
    await side.press("ArrowRight"); await is("an arrow", label); await focus("shows its ring")
    await side.press("Home"); await is("Home", label)
    await side.press("End"); await is("End", label)
    await shot("at the end")
    await side.click({ x: x + w * 0.4, y }, { button: "right" }); await is("the right button leaves it", label)
    await side.drag({ x: x + w * 0.2, y }, { x: w * 0.5 }); await is("a drag", label)
    await side.drag({ x: x + w * 0.7, y }, { x: w }); await is("a drag past the end", label)
    await side.drag({ x: x + w * 0.9, y }, { x: -w * 0.5, y: 90 }); await is("a drag that leaves the track goes on", label)
    await side.page.mouse("mouseMoved", { x: x + w * 0.1, y }); await is("after the release nothing follows", label)
  }),
  page("slider by finger", "voice", async (side, { track, is, note, wait }) => {
    await side.page.client.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 })
    const label = "Speech rate"
    const swipe = async (from, x, y) => {
      const send = (type, touchPoints) => side.page.client.send("Input.dispatchTouchEvent", { type, touchPoints })
      await send("touchStart", [from]); await wait(60)
      for (let i = 1; i <= 12; i++) { await send("touchMove", [{ x: from.x + x * i / 12, y: from.y + y * i / 12 }]); await wait(30) }
      await send("touchEnd", []); await wait(700)
    }
    const { x, y, w } = await track(label)
    await swipe({ x: x + w * 0.2, y }, w * 0.5, 0); await is("across, it drags", label)
    await swipe({ x: x - 60, y }, 0, -100); const beside = await track(label)
    note("a finger beside it scrolls the page", beside.y < y - 40)
    await swipe({ x: beside.x + w * 0.5, y: beside.y }, 0, 80); const over = await track(label)
    note("and so does one that starts on it", over.y > beside.y + 30)
    await swipe({ x: over.x + w * 0.2, y: over.y }, w * 0.3, 0); await is("which drags again after that", label)
  }, { height: 420 }),
  page("picker", "projects", async (side, { note, wait, shot, react }) => {
    const is = async (what, expect, read) => note(what, react ? expect : await read())
    const box = (label) => side.evaluate(named(label, `(e) => { const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 } }`))
    const area = `(() => { ${DEEP} const thumbs = all(document).filter((e) => e.getAttribute?.("role") === "slider" && e.getAttribute("aria-label") === "Custom color" && window.__kit.shown(e)); return thumbs.map((e) => { const b = e.getBoundingClientRect(), p = e.parentElement.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, now: Number(e.getAttribute("aria-valuenow")), left: p.x, top: p.y, w: p.width, h: p.height } }) })()`
    const hex = () => side.evaluate(`(() => { ${DEEP} const e = all(document).filter((e) => e.matches?.("input") && e.getAttribute("aria-label") === "Color hex code" && window.__kit.shown(e)).at(-1); return e?.value ?? e?.textContent })()`)
    const field = () => side.evaluate(`(() => { ${DEEP} const e = all(document).filter((e) => e.matches?.("input") && e.getAttribute("aria-label") === "Color hex code" && window.__kit.shown(e)).at(-1), b = e.getBoundingClientRect(); return { x: b.x, y: b.y + b.height / 2, w: b.width } })()`)
    const caret = `(() => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement; return [e?.getAttribute("aria-label"), e?.selectionStart, e?.selectionEnd].join(" ") })()`
    await side.click({ label: "Change icon and color" }); await wait(900)
    await shot("the color row")
    if (!react) { await side.click({ label: "Custom color" }); await wait(900) }
    await shot("open")
    await is("the hex field has the focus", "Color hex code", async () => (await side.evaluate(caret)).split(" ").slice(0, 3).join(" "))
    if (!react) { const at = await field(); await side.click({ x: at.x + at.w - 6, y: at.y }); await wait(200) }
    await is("a click behind the text puts the caret at its end", "Color hex code 7 7", () => side.evaluate(caret))
    if (!react) { const at = await field(); await side.click({ x: at.x + 9, y: at.y }); await wait(200) }
    await is("and one before it at the start", "Color hex code 0 0", () => side.evaluate(caret))
    if (!react) { await side.press("a", ["ctrl"]); await side.type("#3366cc"); await enter(side); await wait(400) }
    await is("Return takes the color", "#3366cc", hex)
    if (!react) { const [at] = await side.evaluate(area); await side.drag({ x: at.left + at.w / 2, y: at.top + at.h / 2 }, { x: at.w, y: -at.h }); await wait(300) }
    await is("a drag past the corner is the full color", "#0055ff", hex)
    if (!react) { const [, at] = await side.evaluate(area); await side.click({ x: at.left + at.w / 2, y: at.y }); await wait(300) }
    await is("a click in the middle of the hues", 180, async () => (await side.evaluate(area))[1].now)
    if (!react) { await side.press("ArrowRight"); await wait(200) }
    await is("an arrow moves the hue the click left the focus on", 181, async () => (await side.evaluate(area))[1].now)
    if (!react) { await side.press("Tab", ["shift"]); await side.press("ArrowDown"); await wait(200) }
    await is("and Down darkens in the field of colors", 99, async () => (await side.evaluate(area))[0].now)
    await shot("picked")
    if (!react) { await side.press("Escape"); await wait(600) }
    await is("Escape closes only the picker", [0, 1], async () => [(await side.evaluate(area)).length, await side.count({ label: "Custom color" })])
  }),
  page("theme drop", "appearance", async (side, { note, wait, shot }) => withPackage(async (file) => {
    const search = async () => (await side.find({ sel: "input[placeholder='Search themes']" }))[0] ?? (await side.find({ text: "Themes" }))[0]
    let at = await search()
    for (let i = 0; i < 12 && !(at && at.cy > 150 && at.cy < 500); i++) { await side.wheel({ x: 800, y: 600 }, { y: 200, steps: 2 }); await wait(300); at = await search() }
    const p = { x: Math.round(at.cx) - 60, y: Math.round(at.cy) + 60 }, data = { items: [], files: [file], dragOperationsMask: 1 }
    const send = async (type) => { await side.page.client.send("Input.dispatchDragEvent", { type, ...p, data }); await wait(250) }
    const invites = () => side.count({ contains: "Drop" })
    await send("dragEnter"); await send("dragOver"); note("the list invites the file", await invites() > 0); await shot("over")
    await send("dragCancel"); note("and stops when it leaves", await invites())
    await send("dragEnter"); await send("dragOver"); await send("drop"); await wait(2500)
    note("after the drop", (await side.texts()).map(({ text }) => text).filter((text, i, all) => text.includes("Dropped") && all.indexOf(text) === i)); await shot("dropped")
  })),
]
