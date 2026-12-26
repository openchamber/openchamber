export const scenarios = [{ name: "first press on Create worktree", run: async (side, { note, wait }) => {
  const left = async (name) => { const [found] = (await side.find({ contains: name })).filter(({ cx }) => cx > 4 && cx < 285); return { x: found.cx, y: found.cy } }
  await side.waitText("relay-desk", { timeoutMs: 60_000 }); await wait(5000)
  await side.page.mouse("mouseMoved", await left("relay-desk")); await wait(700)
  await side.click({ label: "New worktree" }); await wait(1800)
  await side.press("a", ["ctrl"]); await side.type("first/press"); await wait(500)
  const button = (await side.find({ text: "Create worktree" })).at(-1)
  await side.click({ x: button.cx, y: button.cy }); await wait(6000)
  note("dialog left open", (await side.find({ text: "Create worktree" })).length)
  await left("first/press"); note("worktree in the sidebar", true)
} }]
