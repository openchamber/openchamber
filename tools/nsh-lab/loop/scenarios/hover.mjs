// Buttons fade to their hover look and back, the text and the icon with them, as in React.
const AWAY = { x: 700, y: 420 }
const over = async (side, { motion, wait }, name, label, root = { sel: `:has(> [aria-label="${label}"])` }) => {
  // The first time also loads the button's tooltip.
  for (const at of [{ label }, AWAY]) { await side.hover(at); await wait(900) }
  await motion(`${name}: the mouse arrives`, () => side.hover({ label }), { root, ms: 500 })
  await wait(400)
  await motion(`${name}: the mouse leaves`, () => side.hover(AWAY), { root, ms: 500 })
  await wait(400)
}

export const scenarios = [
  { name: "hover-chat", run: async (side, tools) => {
    await side.wait({ contains: "Explored codebase" }, { timeoutMs: 30_000 })
    await tools.wait(3000)
    await over(side, tools, "a ghost button", "Open session actions")
    await over(side, tools, "an icon of the panel rail", "Configure panels")
  } },
  { name: "hover-link", query: ({ sessions }) => `?session=${sessions.main}&settings=about`, run: async (side, tools) => {
    await side.wait({ text: "GitHub" }, { timeoutMs: 30_000 })
    await tools.wait(3000)
    const root = { sel: ':has(> a[href*="github.com"]), :has(> [role="link"][aria-label="GitHub"])' }
    const arrive = () => side.hover({ text: "GitHub" }), leave = () => side.hover(AWAY)
    for (const step of [arrive, leave]) { await step(); await tools.wait(700) }
    await tools.motion("a link with an icon: the mouse arrives", arrive, { root, ms: 500 })
    await tools.wait(400)
    await tools.motion("a link with an icon: the mouse leaves", leave, { root, ms: 500 })
  } },
]
