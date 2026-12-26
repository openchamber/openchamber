// Every section of Settings drawn by the page layer, on the desktop and on the phone, a picture of each beside React's.
// It prints what the page could not draw in a section (`cannot draw`), which has to be nothing before the surface is on by default.
const SEARCH = { sel: "input[placeholder='Search settings']" }
const SESSIONS = { label: "Open sessions and projects" }
const SECTIONS = ["General", "Appearance", "Chat", "Notifications", "Sessions", "Routing", "Shortcuts", "Voice", "Integrations", "Extensions", "Usage", "About",
  "Projects", "Machines", "External tunnel", "Git", "Providers", "Web search", "Agents", "Behavior", "Commands", "MCP", "Plugins", "Magic prompts", "Snippets", "Skills", "Skills catalog"]
const DEEP = `const deep = (root, act) => { for (const e of root.querySelectorAll("*")) { act(e); if (e.shadowRoot) deep(e.shadowRoot, act) } };`
const LACKS = `(() => { const all = new Set(); const look = (page) => { try { for (const what of page.__pageLacks ?? []) all.add(String(what)) } catch {} ; for (let i = 0; i < page.frames.length; i++) { try { look(page.frames[i]) } catch {} } }; look(window); return JSON.stringify([...all]) })()`
const DRAWN = `(() => { ${DEEP} let found = false; deep(document, (e) => { if (e.classList.contains("pg")) found = true }); return found })()`
// Engine parts that the page cannot draw yet may lie over the button, so it is pressed as an element and not at its place.
const BACK = `(() => { ${DEEP} let button; deep(document, (e) => { if (e.getAttribute("aria-label") === "Back to settings") button = e }); button?.click(); return !!button })()`

const rows = async (side, phone) => {
  const [field] = await side.find(SEARCH)
  const [from, to] = phone ? [50, 62] : [field.x - 24, field.x + 60]
  return (await side.texts()).filter(({ box }) => box.x >= from && box.x < to && box.y > field.y + field.h + 6)
}

const walk = (name, from, to, phone) => ({
  name, theme: "dark", ...(phone ? { touch: true, width: 390, height: 844 } : { width: 1400, height: 1000 }),
  query: ({ sessions }) => `?session=${sessions.main}&page-dom=settings${phone ? "" : "&settings=general"}`,
  run: async (side, { note, shot, wait, kind }) => {
    if (phone) {
      await side.wait(SESSIONS, { timeoutMs: 30_000 }); await wait(3000)
      await side.click(SESSIONS); await wait(1500)
      await side.click({ label: "Settings" })
    } else await side.waitText("Running work", { timeoutMs: 30_000 })
    await side.wait(SEARCH); await wait(1500)
    if (kind !== "react" && !await side.evaluate(DRAWN)) throw new Error("Settings is not page DOM")
    const [field] = await side.find(SEARCH)
    const over = phone ? { x: 200, y: 500 } : { x: Math.round(field.x + 60), y: Math.round(field.y + 300) }
    let known = []
    for (const section of SECTIONS.slice(from, to)) {
      const find = async () => (await rows(side, phone)).find(({ text }) => text.trim() === section)
      let row = await find()
      if (phone && !row && ["Shortcuts", "External tunnel"].includes(section)) continue
      for (let i = 0; i < 8 && (!row || row.box.y > field.y + 690); i++) { await side.wheel(over, { y: 240 }); await wait(400); row = await find() }
      if (!row) throw new Error(`no row ${section}`)
      await side.click({ x: Math.round(row.box.x + 10), y: Math.round(row.box.y + row.box.h / 2) })
      await wait(1800)
      if (!phone) { await side.page.mouse("mouseMoved", { x: 5, y: 5 }); await wait(400) }
      note(`${section}: open`, phone ? (await side.find(SEARCH)).length === 0 : (await side.find(SEARCH)).length === 1)
      await shot(section.replace(/\W+/g, "-").toLowerCase())
      const now = JSON.parse(await side.evaluate(LACKS))
      const missing = now.filter((what) => !known.includes(what))
      known = now
      if (missing.length) console.log(`${kind} ${section}: cannot draw ${missing.join(", ")}`)
      if (phone) { await side.evaluate(BACK); await side.wait(SEARCH); await wait(700) }
    }
  },
})

export const scenarios = [false, true].flatMap((phone) => [[0, 10], [10, 18], [18, 27]].map(([from, to], i) => walk(`${phone ? "phone" : "desktop"} ${i + 1}`, from, to, phone)))
