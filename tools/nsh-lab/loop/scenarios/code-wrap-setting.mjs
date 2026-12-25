// Line wrapping turned off in Settings and on again in a code block's header: the open chat follows at once, and a reload keeps it.
export const scenarios = [{
  name: "code wrap setting",
  width: 900, height: 900,
  run: async (side, { note, wait, state, shot }) => {
    await side.waitText("Issues and PRs", { timeoutMs: 30_000 })
    const sent = await fetch(`http://127.0.0.1:${state.server}/api/session/${state.sessions.main}/prompt`, { method: "POST", headers: { "content-type": "application/json", "x-opencode-directory": encodeURIComponent(state.project) }, body: JSON.stringify({ text: "Show the verification code blocks." }) })
    if (!sent.ok) throw new Error(`prompt: ${sent.status}`)
    await side.waitText("v9-code-run-marker", { timeoutMs: 30_000 }); await wait(3000)
    const sideways = () => side.evaluate(`(() => { const top = window.parent; let n = 0; const walk = (root) => { for (const u of root.querySelectorAll("*")) { if (u.shadowRoot) walk(u.shadowRoot); if (/auto|scroll/.test(top.getComputedStyle(u).overflowX) && u.scrollWidth > u.clientWidth + 8 && u.getBoundingClientRect().left > 270) n++ } }; walk(top.document); return n })()`)
    note("code that scrolls sideways at first", await sideways())
    await side.click({ label: "Settings" }); await wait(2000)
    await side.click({ sel: "input[placeholder='Search settings']" }); await side.type("code block"); await wait(1200)
    const at = async (right) => (await side.find({ text: "Wrap code block lines" })).filter(({ x }) => (x > 300) === right)
    const [hit] = await at(false); await side.click({ x: hit.x + 20, y: hit.cy }); await wait(1500)
    const [line] = await at(true); await side.click({ x: line.x + 20, y: line.cy }); await wait(600); await shot("off")
    await side.press("Escape"); await wait(300); await side.press("Escape"); await wait(1200)
    note("once wrapping is off in Settings", await sideways()); await shot("chat")
    await side.open(state, `?session=${state.sessions.main}`)
    await side.waitText("v9-code-run-marker", { timeoutMs: 30_000 }); await wait(2500)
    note("after a reload", await sideways())
    const [head] = await side.find({ contains: "deliberately long line" }); await side.hover?.({ x: head.x + 40, y: head.y + 4 }); await wait(500)
    const toggles = (await side.find({ label: "Enable line wrapping" })).concat(await side.find({ label: "Enable line wrap" }), await side.find({ label: "Wrap lines" }))
    note("toggle in the code's header", toggles.length > 0)
    if (toggles[0]) {
      const seen = toggles.find(({ cy, w }) => w > 0 && cy > 80 && cy < 700) ?? toggles[0]
      await side.hover?.({ x: seen.cx, y: seen.cy }); await wait(600); await shot("toggle")
      await side.click({ x: seen.cx, y: seen.cy }); await wait(600)
      note("once wrapping is on in the header", await sideways())
      await side.open(state, `?session=${state.sessions.main}`); await side.waitText("v9-code-run-marker", { timeoutMs: 30_000 }); await wait(2500)
      note("after a reload too", await sideways())
    }
  },
}]
