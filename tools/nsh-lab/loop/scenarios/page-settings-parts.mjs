// Parts of Settings that other scenarios pass by, with Settings drawn by the page layer: the model picker with its card, the theme list under the wheel, a field whose value changes under the edit, less motion and the screen over a restart.
const DEEP = `const all = (r) => [...r.querySelectorAll("*")].flatMap((e) => [e, ...(e.shadowRoot ? all(e.shadowRoot) : [])]);
  const shown = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 };
  const name = (e) => (e.getAttribute("aria-label") ?? e.getAttribute("placeholder") ?? "").trim();`
const named = (label, read) => `(() => { ${DEEP} const e = all(document).find((e) => name(e) === ${JSON.stringify(label)} && shown(e)); return e ? (${read})(e) : null })()`
const PLACE = `(e) => { e.scrollIntoView({ block: "center" }); const b = e.getBoundingClientRect(); return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) } }`
const FOCUSED = `(() => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement; return e?.getAttribute("aria-label") ?? e?.getAttribute("placeholder") ?? e?.tagName })()`
const press = async (side, wait, label) => {
  await side.evaluate(named(label, PLACE)); await wait(200)
  const place = await side.evaluate(named(label, PLACE))
  if (!place) throw new Error(`no ${label}`)
  await side.click(place); await wait(500)
}
const settings = (slug, name, run, more = {}) => ({ name, height: 1000, width: 1400, theme: "dark", query: ({ sessions }) => `?session=${sessions.main}&settings=${slug}&page-dom=settings`, ...more, run: async (side, tools) => {
  if (more.touch) await tools.wait(6000)
  else await side.wait({ sel: "input[placeholder='Search settings']" }, { timeoutMs: 30_000 })
  await tools.wait(3500)
  await run(side, tools)
} })

export const scenarios = [
  settings("sessions", "model picker", async (side, { note, shot, wait }) => {
    const trigger = (await side.texts()).find(({ text, box }) => text.includes("Claude Sonnet 5.5") && box.x > 600 && box.y > 100 && box.y < 300).box
    await side.click({ x: Math.round(trigger.x + 5), y: Math.round(trigger.y + trigger.h / 2) }); await wait(900)
    note("focus in the list", await side.evaluate(FOCUSED)); await shot("open")
    await side.type("haiku"); await wait(700); await shot("found")
    await side.press("ArrowDown"); await wait(200); await side.press("ArrowUp"); await wait(200); await shot("moved")
    await side.press("Enter"); await wait(900); await shot("chosen")
  }),
  settings("appearance", "field changed under the edit", async (side, { note, shot, wait }) => {
    const field = (await side.evaluate(`(() => { ${DEEP} return all(document).filter((e) => e.tagName === "INPUT" && shown(e)).map(name) })()`)).filter((label) => /size|percent/i.test(label)).at(-1)
    note("field", field)
    const value = async (step) => note(step, await side.evaluate(named(field, "(e) => e.value")))
    await press(side, wait, field); await side.type("1"); await wait(200); await value("typed")
    const place = await side.evaluate(named(field, PLACE))
    await side.click({ x: place.x + 80, y: place.y }); await wait(500); await value("after plus")
    await press(side, wait, field); await side.press("ArrowUp"); await wait(300); await value("arrow up")
    await side.type("9"); await wait(200); await side.press("Enter"); await wait(500); await value("entered"); await shot("entered")
  }),
  ...[{ name: "theme list" }, { name: "theme list on a phone", width: 393, height: 852, touch: true }].map(({ name, ...size }) => settings("appearance", name, async (side, { note, shot, wait }) => {
    const top = async (step) => note(step, await side.evaluate(`(() => { ${DEEP} let e = all(document).find((e) => e.getAttribute("role") === "listbox" && shown(e)); while (e && e.scrollHeight <= e.clientHeight + 1) e = e.parentElement; const { x, y } = e.getBoundingClientRect(); return { x: Math.round(x), y: Math.round(y), top: Math.round(e.scrollTop), all: e.scrollHeight } })()`))
    await top("opens at the chosen theme"); await shot("list")
    const over = size.touch ? { x: 200, y: 620 } : { x: 700, y: 560 }
    await side.wheel(over, { y: -100 }); await wait(900); await top("back"); await side.wheel(over, { y: 400 }); await wait(900); await top("to the end")
  }, size)),
  settings("general", "less motion", async (side, { note, shot, wait }) => {
    await press(side, wait, "Workflow tool"); await shot("switch")
    await press(side, wait, "Select terminal shell"); await shot("menu")
    await side.press("Escape"); await wait(300); note("focus", await side.evaluate(FOCUSED))
  }, { reducedMotion: true }),
  settings("general", "restart of OpenCode", async (side, { note, shot, wait }) => {
    // The lab has no shared service, so both apps log this one failure and say it in a toast.
    await side.evaluate(`(() => { for (const { console } of [window, ...Array.from(window.frames)]) { const log = console.error; console.error = (...words) => { if (!String(words[0]).includes("[reloadOpenCodeConfiguration]")) log(...words) } } })()`)
    await press(side, wait, "Use shared OpenCode service"); await wait(300); await shot("covered")
    await wait(5000); await shot("free again")
    note("back to off", await side.evaluate(named("Use shared OpenCode service", `(e) => e.getAttribute("aria-checked") ?? String(e.checked)`)))
  }),
  ...["settings", "none"].map((surface) => settings("skills.installed", `new file of a skill page-dom ${surface}`, async (side, { note, shot, wait }) => {
    const press = async (text) => { await side.waitText(text, { timeoutMs: 30_000 }); const { box } = (await side.texts()).filter((each) => each.text.trim() === text).at(-1); await side.click({ x: Math.round(box.x + 5), y: Math.round(box.y + box.h / 2) }); await wait(1500) }
    await press("pr-review"); await wait(1500); await side.wheel({ x: 1280, y: 300 }, { y: 2000 }); await wait(900)
    await press("Add file"); await side.waitText("Content")
    const { box } = (await side.texts()).filter(({ text }) => text.trim() === "Content").at(-1)
    await side.click({ x: Math.round(box.x + 200), y: Math.round(box.y + 60) }); await wait(400)
    await side.type("inside the dialog"); await wait(600)
    note("typed into the editor", (await side.texts()).some(({ text }) => text.includes("inside the dialog"))); await shot("typed")
  }, { query: () => `?settings=skills.installed&page-dom=${surface}` })),
]
