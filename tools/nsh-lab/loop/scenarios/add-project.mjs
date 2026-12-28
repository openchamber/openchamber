// Without a project, "Add project" in the picker beside the message field opens the project window, as its keys do.
const SETTINGS = "/api/config/settings"
const setup = async ({ net, state }) => {
  const saved = await (await fetch(`http://127.0.0.1:${state.server}${SETTINGS}?surface=web&client=loop`)).json()
  await net.fault({ match: SETTINGS, status: 200, body: { ...saved, projects: [], activeProjectId: null } })
}
export const scenarios = [{ name: "add the first project", query: () => "?session=", setup, run: async (side, { note, shot, wait }) => {
  const windows = () => side.count({ role: "dialog" })
  const window = async (name) => {
    await side.wait({ role: "dialog" }, { timeoutMs: 15_000 }); await wait(1500)
    note(`${name}: windows`, await windows())
    note(`${name}: places`, (await side.texts()).filter(({ text }) => ["Add project", "Home", "Clone repository"].includes(text)).map(({ text }) => text).sort())
    await shot(name)
    await side.press("Escape"); await wait(800)
    note(`${name}: after Escape`, await windows())
  }
  await side.wait({ label: "Choose project" }, { timeoutMs: 60_000 }); await wait(2500)
  note("sidebar offers it", (await side.controls()).filter(({ label, box }) => box.x < 280 && label === "Add project").length)
  await side.click({ label: "Choose project" }); await wait(800); await shot("picker")
  await side.click({ contains: "Add project" })
  await window("from the picker")
  await side.press("k", ["ctrl"]); await wait(200); await side.press("o")
  await window("by the keys")
} }]
