// Links inside the notes of Settings: the size of their words, and the place of what follows them on the Sessions page.
const READ = `(() => { const out = []; const walk = (n) => { for (const e of n.querySelectorAll("*")) { if (e.shadowRoot) walk(e.shadowRoot)
  for (const c of e.childNodes) { if (c.nodeType !== 3 || !c.data.trim()) continue; const g = document.createRange(); g.selectNodeContents(c); const b = g.getBoundingClientRect(); if (b.width) out.push({ text: c.data.trim(), size: getComputedStyle(e).fontSize, line: getComputedStyle(e).lineHeight, y: b.y + b.height / 2 }) } } }; walk(document); return out })()`
const page = (section, run) => [["desktop", { width: 1400, height: 1800 }], ["tablet", { width: 1000, height: 1400, touch: true }]].map(([name, options]) => ({ name: `${section} ${name}`, ...options, query: ({ sessions }) => `?session=${sessions.main}&settings=${section}`, run: async (side, tools) => {
  await side.wait({ sel: "input[placeholder='Search settings']" }, { timeoutMs: 30_000 }); await tools.wait(4000)
  const word = async (text) => (await side.evaluate(READ)).findLast((row) => row.text === text)
  await run(side, { ...tools, touch: options.touch, link: async (text) => { const row = await word(text); tools.note(text, row && [row.size, row.line]) } })
} }))
export const scenarios = [
  ...page("sessions", async (side, { note, shot, wait, link, touch }) => {
    await link("Open Providers")
    // The two apps round half pixels apart, so the distance is noted in steps of 4.
    // The words also stand elsewhere in the window, so each is taken from its side of the link.
    const rows = await side.evaluate(READ), at = rows.findLast(({ text }) => text === "Open Providers").y
    const title = rows.filter(({ text, y }) => text === "Usage limits" && y < at).sort((a, b) => b.y - a.y)[0]
    const next = rows.filter(({ text, y }) => text === "Compaction" && y > at).sort((a, b) => a.y - b.y)[0]
    note("from Usage limits to Compaction", Math.round((next.y - title.y) / 4)); await shot("page")
    if (touch) return
    const { box } = (await side.texts()).find(({ text }) => text === "Accept everything")
    await side.page.mouse("mouseMoved", { x: box.x + 20, y: box.y + 48 }); await wait(200)
    await side.page.mouse("mouseMoved", { x: box.x + 20, y: box.y + 8 }); await wait(1500); await link("Agent permissions")
  }),
  ...page("voice", async (side, { shot, wait, link }) => {
    const row = (await side.find({ text: "Fix misheard words" })).at(-1)
    if (!(await side.find({ text: "Small model settings" })).length) { await side.click({ x: row.cx, y: row.cy }); await wait(1200) }
    await link("Small model settings"); await shot("page")
  }),
]
