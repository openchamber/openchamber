// Tool rows in the chat: how they answer the pointer, open and close.
export const scenarios = [{ name: "tool-row", run: async (side, { motion, wait, shot }) => {
  await side.wait({ contains: "Explored codebase" }, { timeoutMs: 30_000 })
  await wait(1500)
  await side.click({ contains: "Explored codebase" })
  await wait(1200)
  await side.away()
  await wait(300)
  const over = async (spec) => { const { cx: x, cy: y } = await side.hover(spec); return { x, y } }
  for (const [name, spec] of [["group", { text: "Explored codebase" }], ["shell", { text: "Shell" }]]) {
    await motion(`${name} hover`, () => over(spec), { ms: 500 })
    await motion(`${name} open`, () => side.click(spec))
    await wait(300); await shot(`${name} open`)
    await motion(`${name} close`, () => side.click(spec))
    await side.away(); await wait(400)
  }
} }]
