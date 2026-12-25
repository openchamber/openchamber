// A click on a filter chip in Settings takes the keyboard focus, so Tab goes on from it.
export const scenarios = [{ name: "chip focus", run: async (side, { wait, note, shot }) => {
  await side.waitText("Issues and PRs", { timeoutMs: 30_000 }); await wait(3000)
  await side.click({ label: "Settings" }); await side.wait({ sel: "input[placeholder='Search settings']" }); await wait(2000)
  const at = async (text, right) => { const t = (await side.texts()).find((e) => e.text === text && (right ? e.box.x > 440 : e.box.x < 400 && e.box.x > 140)); return { x: Math.round(t.box.x + 6), y: Math.round(t.box.y + t.box.h / 2) } }
  const focus = () => side.evaluate(`(() => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement; return (e?.getAttribute?.("aria-label") || e?.textContent || e?.tagName || "").trim().slice(0, 40) })()`)
  await side.click(await at("Shortcuts")); await wait(1500); note("after a section", await focus())
  await side.click(await at("Assigned", true)); await wait(400); note("after another chip", await focus()); await shot("clicked")
  await side.click(await at("Assigned", true)); await wait(400); note("after the chosen chip", await focus())
  await side.press("Tab"); await wait(300); note("after Tab", await focus())
} }]
