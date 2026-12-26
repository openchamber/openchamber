// A desktop dialog grows from 98% while it fades in, with the page layer both from the same frame, and goes back the same way: opened, closed, opened
// again on its way out, closed in the middle of the growth, and with reduced motion. Page layer on and off.
const TEXT = "Paste JSON from clipboard"
const WORDS = `(() => { let hit; for (let w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), n = w.nextNode(); n; n = w.nextNode()) if (n.data.trim() === "${TEXT}" && n.parentElement.getClientRects().length) hit = n.parentElement; return hit })()`
// The browser reports every transition of the dialog as it begins: when, of what, and from which size.
const WATCH = `(() => { window.__off?.(); const w = window.__g = { runs: [] }
  const heard = (e) => { const words = ${WORDS}; if (!words || !e.target.contains?.(words)) return
    if (/^(scale|transform)$/.test(e.propertyName)) w.box = e.target
    w.runs.push([e.propertyName, e.timeStamp, Number(getComputedStyle(e.target).scale) || 1]) }
  document.addEventListener("transitionrun", heard, true); window.__off = () => document.removeEventListener("transitionrun", heard, true) })()`
const READ = `JSON.stringify((({ runs }) => { const of = (name) => runs.filter(([property]) => property === name), [fade] = of("opacity"), size = runs.find(([property]) => /^(scale|transform)$/.test(property))
  return { fades: Boolean(fade), grows: Boolean(size), from: size ? Math.round(size[2] * 100) / 100 : null, apart: fade && size ? Math.round(size[1] - fade[1]) : null, sizes: runs.filter(([property]) => /^(scale|transform)$/.test(property)).length } })(window.__g))`
export const scenarios = ["settings", "none"].flatMap((surface) => [false, true].map((reduced) => ({
  name: `${reduced ? "reduced motion" : "growth"} page-dom ${surface}`, expectedConsole: () => true, height: 900, query: () => `?settings=mcp&page-dom=${surface}`,
  run: async (side, { kind, note, wait }) => {
    if (reduced) await side.page.client.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] })
    await side.waitText("Add MCP server", { timeoutMs: 100_000 }); await wait(3500)
    await side.click({ text: "Local command or remote URL" }); await wait(1500)
    const open = () => side.click({ text: "Import from JSON snippet" })
    const there = () => side.evaluate(`Boolean(${WORDS})`)
    const play = async (name, act) => {
      await side.evaluate(WATCH); await act(); await wait(1500)
      const seen = JSON.parse(await side.evaluate(READ))
      console.log(`GROWTH ${name} page-dom ${surface} ${JSON.stringify(seen)}`)
      return seen
    }
    // NSH leaves the growth out with reduced motion, which React does not. The engine's own path starts it a frame or two late.
    const told = ({ fades, grows, from, apart }, way) => {
      if (reduced || (surface === "none" && way === "out")) return { fades }
      return surface === "none" ? { fades, grows } : { fades, grows, from, together: Math.abs(apart) < 8 }
    }
    for (const turn of ["first", "second"]) {
      const came = await play(`${turn} in`, open)
      if (reduced && kind === "nsh" && came.grows) throw new Error("It grows with reduced motion")
      note(`${turn} opening`, told(came, "in")); note(`${turn} opening: it is there`, await there())
      note(`${turn} closing`, told(await play(`${turn} out`, () => side.press("Escape")), "out")); note(`${turn} closing: it is gone`, !(await there()))
    }
    if (reduced) return
    const cut = await play("cut", async () => {
      await open()
      // Until the size is on its way: pressed earlier it has nothing to turn back from.
      for (let i = 0; i < 300 && !(await side.evaluate("Boolean(window.__g.box) && (Number(getComputedStyle(window.__g.box).scale) || 1) > 0.984")); i++);
      await side.press("Escape")
    })
    if (surface !== "none") note("closed in the middle: the size turns back", cut.sizes > 1)
    note("closed in the middle: it is gone", !(await there()))
    await open(); await wait(900); await side.press("Escape"); await wait(40)
    await play("again", open); note("opened again on its way out: it is there", await there())
    await side.press("Escape"); await wait(700); note("and closes", !(await there()))
  },
})))
