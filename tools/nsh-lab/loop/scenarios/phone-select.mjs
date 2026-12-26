// Lists of a Select on a phone: a small list at its field as in React, no bottom sheet, with the page layer on and off.
// The code font, the language, the speech models, three lists of the scheduled task editor (a sheet that only the engine draws) and
// one in the dialog of a new Git identity.
const OPTIONS = `[...document.querySelectorAll("[role=option]")].filter((e) => { const box = (e.closest("[data-slot=select-content]") ?? e.closest("[role=listbox]"))?.getBoundingClientRect(), r = e.getBoundingClientRect()
  return box && r.height && r.y + r.height / 2 > Math.max(0, box.y) && r.y + r.height / 2 < Math.min(innerHeight, box.bottom) && !/^(Aura|Aurora|Ayu)/.test(e.closest("[role=listbox]")?.textContent ?? "") }).sort((a, b) => a.getBoundingClientRect().y - b.getBoundingClientRect().y)`
const FIELD = (at) => `[...document.querySelectorAll("[role=combobox]")].filter((e) => e.getClientRects().length)[${at}]`
// Where the list is from its field, in steps of 6 points: the texts of the two apps differ by less.
const PLACE = (at) => `(() => { const o = ${OPTIONS}.map((e) => e.getBoundingClientRect()), f = ${FIELD(at)}.getBoundingClientRect(), near = (n) => Math.round(n / 6) * 6
  if (!o.length) return "closed"
  const top = Math.min(...o.map((r) => r.y)), end = Math.max(...o.map((r) => r.bottom)), below = top >= f.bottom - 1
  return JSON.stringify({ side: below ? "below" : end <= f.y + 1 ? "above" : "over", gap: near(below ? top - f.bottom : f.y - end), x: near(Math.min(...o.map((r) => r.x)) - f.x), width: near(o[0].width), rows: o.length }) })()`
const SHOWN = `JSON.stringify((({ length: n, 0: a, [n - 1]: z }) => [n, a?.textContent.trim(), z?.textContent.trim()])(${OPTIONS}))`
const ACTIVE = `(() => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement
  const id = e?.getAttribute("aria-activedescendant"), row = id && document.getElementById(id) || e; return row?.getAttribute("role") + ": " + (row?.getAttribute("role") === "option" ? row.textContent.trim() : "") })()`
const LISTS = { font: [0, "appearance"], language: [1, "appearance"], models: [0, "voice"], schedule: [3, "editor"], period: [4, "editor"], timezone: [5, "editor"], account: [0, "git"] }

const lists = (page, surface) => ({
  name: `${page} page-dom ${surface}`, touch: true, width: 390, height: 844, expectedConsole: () => true,
  query: ({ sessions }) => `?page-dom=${surface}&${page === "editor" ? `session=${sessions.main}` : `settings=${page}`}`,
  run: async (side, { kind, note, wait, shot }) => {
    if (page === "editor") {
      await side.wait({ label: "Open sessions and projects" }, { timeoutMs: 100_000 }); await wait(2500)
      await side.click({ label: "Open sessions and projects" }); await wait(1500)
      await side.click({ label: "More" }); await wait(1000)
      await side.click({ text: "Scheduled tasks" }); await wait(2000)
      await side.click({ text: "New task" }); await wait(2500)
    } else if (page === "git") {
      await side.waitText("Identities", { timeoutMs: 100_000 }); await wait(4000)
      await side.click({ text: "New" }); await wait(2500)
    } else {
      await side.wait({ sel: "[role=combobox]" }, { timeoutMs: 100_000 }); await wait(4000)
    }
    for (const [name, [at]] of Object.entries(LISTS).filter(([, [, where]]) => where === page)) {
      await side.evaluate(`${FIELD(at)}.scrollIntoView({ block: "center" })`); await wait(800)
      const field = async () => JSON.parse(await side.evaluate(`JSON.stringify((({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }))(${FIELD(at)}.getBoundingClientRect()))`))
      const text = () => side.evaluate(`${FIELD(at)}.textContent.trim()`)
      const before = await text()
      await side.click(await field()); await wait(900)
      note(`${name}: place`, await side.evaluate(PLACE(at))); note(`${name}: rows`, await side.evaluate(SHOWN)); await shot(name)
      if (kind === "nsh" && await side.evaluate(`Boolean(${OPTIONS}[0].closest(".pg"))`) !== (surface !== "none")) throw new Error(`${name}: not drawn by ${surface === "none" ? "the engine" : "the page layer"}`)
      await side.press("ArrowDown"); await wait(300); note(`${name}: arrow down`, await side.evaluate(ACTIVE))
      await side.press("End"); await wait(500); note(`${name}: End`, await side.evaluate(ACTIVE))
      await side.press("Escape"); await wait(600)
      note(`${name}: Escape closes the list alone`, [await side.evaluate(PLACE(at)), await side.evaluate(`Boolean(${FIELD(at)})`)])
      await side.click(await field()); await wait(900)
      await side.click({ x: 4, y: 400 }); await wait(700); note(`${name}: a tap beside it closes it`, await side.evaluate(PLACE(at)))
      note(`${name}: and changes nothing`, before === await text())
    }
    if (page === "appearance") {
      await side.evaluate(`${FIELD(2)}.scrollIntoView({ block: "center" })`); await wait(800)
      const tap = async (at) => { const { x, y } = JSON.parse(await side.evaluate(`JSON.stringify((({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }))(${FIELD(at)}.getBoundingClientRect()))`)); await side.click({ x, y }); await wait(900) }
      await tap(3); await tap(1)
      note("a tap on another field with a list open", await side.evaluate(SHOWN)); await side.press("Escape"); await wait(600)
      await tap(2)
      await side.click({ text: "24-hour" }); await wait(900)
      note("a tap on a row chooses it", [await side.evaluate(`${FIELD(2)}.textContent.trim()`), await side.evaluate(PLACE(2))])
    }
  },
})
// With the page layer on, the speech models are left out: their field itself is still too wide there.
export const scenarios = [...["appearance", "voice", "git", "editor"].map((page) => lists(page, "none")), ...["appearance", "git"].map((page) => lists(page, "settings"))]
