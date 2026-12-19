// Enter in a one-line field leaves the caret in it, so typing goes on.
const value = `(()=>{let a=document.activeElement;while(a?.shadowRoot?.activeElement)a=a.shadowRoot.activeElement;return [a?.tagName, a?.value ?? null]})()`
export const scenarios = [{ name: "sidebar search", run: async (side, { note, wait }) => {
  await side.waitText("Issues and PRs", { timeoutMs: 30_000 }); await wait(1500)
  await side.click({ label: "Customize sections" }).catch(() => {}); await side.press("Escape"); await wait(400)
  await side.click({ label: "Settings" }); await wait(2000)
  await side.click({ sel: "input[placeholder*='earch']" }, { index: 1 }); await side.type("gen"); await wait(300); note("typed", await side.evaluate(value))
  await side.press("Enter"); await wait(600); await side.type("er"); await wait(300); note("after Enter", await side.evaluate(value))
  await side.click({ sel: "input[placeholder*='earch']" }, { index: 0 }).catch(() => {}); await side.type("Fla"); await side.press("Enter"); await wait(600); await side.type("ky"); await wait(300); note("other field", await side.evaluate(value))
} }]
