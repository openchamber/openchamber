// The whole window as one page tree (`?page-dom=shell,...`) against React, with every surface on and with one of them left to the engine.
const ALL = ["shell", "sidebar", "chat", "settings", "context", "git", "files", "workflows", "board"]
const DEEP = `const all = (r) => [...r.querySelectorAll("*")].flatMap((e) => [e, ...(e.shadowRoot ? all(e.shadowRoot) : [])]);`
const LACKS = `[...(window.__pageLacks ?? []), ...Array.from(window.frames).flatMap((f) => { try { return [...(f.__pageLacks ?? [])] } catch { return [] } })]`
const DRAWN = `(() => { ${DEEP} const found = all(document); return { roots: found.filter((e) => e.classList?.contains("pg") && !e.closest(".nsh-modal") && !e.classList.contains("pg-layer")).length, page: found.filter((e) => e.closest?.(".pg")).length } })()`
const FOCUSED = `(() => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement; return (e?.getAttribute("aria-label") || e?.getAttribute("placeholder") || e?.textContent || e?.tagName || "none").trim().toLowerCase().slice(0, 40) })()`
const PAGES = [["Issues and PRs", ["Issues"]], ["Scheduled tasks", ["Scheduled tasks"]], ["Archive", ["No archived sessions"]], ["Stats", ["Daily activity", "History", "Longest streak"]], ["Integrations catalog", ["Featured", "Discover"]]]

const kit = (side, { note, wait, shot, kind }, phone) => {
  const places = async (words, from = 0) => {
    const texts = await side.texts()
    return words.map((word) => { const at = texts.find(({ text, box }) => text.includes(word) && box.x >= from && box.w > 0); return at ? [word, Math.round(at.box.x / 3), Math.round(at.box.y / 4)] : [word, null] })
  }
  return {
    places,
    drawn: async (name) => {
      if (kind === "react") return
      const { roots, page } = await side.evaluate(DRAWN), lacks = await side.evaluate(LACKS)
      console.log(`${name}: ${roots} roots, ${page} parts on the page, lacks ${JSON.stringify(lacks)}`)
      if (lacks.length) throw Error(`${name}: the page lacks ${lacks}`)
      if (page < 60) throw Error(`${name}: the window is not drawn by the page`)
    },
    row: async (text) => { const at = (await side.texts()).find(({ text: own, box }) => own.trim() === text && box.x < (phone ? 390 : 285)); if (!at) throw Error(`no "${text}"`); await side.click({ x: at.box.x + 5, y: at.box.y + at.box.h / 2 }); await wait(2500) },
    say: async (name, words, from) => { note(name, await places(words, from)); await shot(name) },
    focus: async (name) => note(name, await side.evaluate(FOCUSED)),
  }
}
const LEFT_TO_ENGINE = [["one tree", []], ["chat by the engine", ["chat"]], ["panels by the engine", ["context", "git", "files", "workflows", "board"]], ["settings by the engine", ["settings"]]]
const variants = (kind, more, run) => LEFT_TO_ENGINE.map(([name, off]) => ({ name: `${kind} ${name}`, theme: "dark", ...more, query: ({ sessions }) => `?session=${sessions.main}&page-dom=${ALL.filter((surface) => !off.includes(surface))}`, run }))
const desktop = async (side, tools) => {
  const { note, wait } = tools, { say, drawn, row, focus } = kit(side, tools)
  await side.waitText("Issues and PRs", { timeoutMs: 60_000 }); await side.waitText("retry.ts"); await wait(5000)
  await drawn("start"); await say("start", ["relay-desk", "Session", "Context sources", "3m 14s"])
  for (const [page, words] of PAGES) { await row(page); await drawn(page); await say(page, words, 285) }
  await side.press("p", ["ctrl"]); await wait(1200); await drawn("palette"); await say("palette", ["New Session", "Toggle Sidebar"], 285)
  await side.type("settings"); await wait(700); await say("palette found", ["Open Settings", "No results"], 285); await side.press("Escape"); await wait(700)
  await side.press(",", ["ctrl"]); await wait(2500); await drawn("settings"); await say("settings", ["Running work", "Appearance", "About"]); await focus("settings focus")
  await side.press("Escape"); await wait(800); note("settings closed", (await side.texts()).some(({ text }) => text === "Running work"))
  await side.press("b", ["ctrl"]); await wait(900); await say("sidebar hidden", ["Featured"]); await side.press("b", ["ctrl"]); await wait(900); await say("sidebar back", ["Featured", "relay-desk"])
}
const phone = async (side, tools) => {
  const { note, wait } = tools, { say, drawn } = kit(side, tools, true)
  const shown = async (words) => (await side.texts()).some(({ text, box }) => text.includes(words) && box.x >= 0 && box.x < 390 && box.w > 0)
  await side.wait({ label: "Open sessions and projects" }, { timeoutMs: 60_000 }); await side.waitText("retry.ts"); await wait(5000)
  await drawn("chat"); await say("chat", ["retry.ts", "3m 14s"])
  await side.click({ label: "Open sessions and projects" }); await wait(1500); await drawn("sessions"); await say("sessions", ["relay-desk", "In work"])
  await side.click({ label: "More" }); await wait(800); await say("more", ["Archive", "Stats"])
  await side.click({ text: "Archive" }); await wait(1500); await drawn("archive"); await say("archive", ["No archived sessions"]); await side.press("Escape"); await wait(1200); note("archive closed", !await shown("No archived sessions"))
  if (!await shown("relay-desk")) { await side.click({ label: "Open sessions and projects" }); await wait(1500) }
  await side.click({ label: "Settings" }); await wait(2500); await drawn("settings"); await say("settings", ["Appearance", "Notifications"])
  await side.click({ text: "Appearance" }); await wait(1800); await drawn("a section"); await say("a section", ["Theme"])
  await side.press("Escape"); await wait(1000); await side.press("Escape"); await wait(1200); note("settings closed", !await shown("Notifications"))
}
const lowPanel = async (side, tools) => {
  const { note, wait } = tools, { say } = kit(side, tools)
  await side.waitText("Issues and PRs", { timeoutMs: 60_000 }); await side.waitText("retry.ts"); await wait(5000)
  const [icon] = (await side.find({ labelPrefix: "Git" })).filter(({ x }) => x > 1380)
  if (!icon) throw Error("no Git on the rail")
  const mouse = (type, x, y, buttons) => side.page.client.send("Input.dispatchMouseEvent", { type, x, y, buttons, button: "left", clickCount: type === "mouseMoved" ? 0 : 1 })
  await side.click({ x: icon.cx, y: icon.cy }); await wait(2500)
  await mouse("mousePressed", icon.cx, icon.cy, 1); await wait(200)
  for (let step = 1; step <= 20; step++) { await mouse("mouseMoved", icon.cx - step * 35, icon.cy + step * 32, 1); await wait(30) }
  await wait(500); await mouse("mouseReleased", icon.cx - 700, icon.cy + 640, 0); await wait(2000)
  await say("Git below the chat", ["Changes", "Commit"], 285); note("its last row is in the window", (await side.texts()).some(({ text, box }) => text === "Commit" && box.y + box.h < 841))
}
export const scenarios = [...variants("desktop", { width: 1454, height: 841 }, desktop), ...variants("low panel", { width: 1454, height: 841 }, lowPanel).slice(0, 1), ...variants("phone", { width: 390, height: 844, touch: true }, phone)]
