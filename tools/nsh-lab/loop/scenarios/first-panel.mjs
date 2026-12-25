// Context panels that load their contents on the first open: the rail opens each, closes it and opens it again.
const PANELS = [["Git", "Git", "Commit"], ["Files", "Files", "tsconfig.json"], ["Terminal", "Terminal", "Restart terminal"], ["Project knowledge", "Project knowledge", "Todo"]]
export const scenarios = PANELS.map(([name, label, words]) => ({
  name: `${name} opens the first time and again`,
  run: async (side, { note, shot, wait }) => {
    await side.waitText("Issues and PRs", { timeoutMs: 30_000 })
    await wait(6000)
    let button
    for (let tries = 0; !button && tries < 60; tries++) {
      button = (await side.find({ labelPrefix: label })).sort((a, b) => b.x - a.x)[0]
      if (!button) await wait(500)
    }
    for (const time of ["first open", "closed", "second open"]) {
      await side.click({ x: button.x + button.w / 2, y: button.y + button.h / 2 })
      await wait(3000)
      note(time, (await side.find({ text: words })).length > 0 || (await side.find({ label: words })).filter(({ x }) => x < button.x - 40).length > 0)
      await shot(time.replace(" ", "-"))
    }
  },
}))
