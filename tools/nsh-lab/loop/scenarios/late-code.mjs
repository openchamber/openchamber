// A page whose code cannot be fetched closes and says so with Reload, and opens once the code can be fetched again.
const shown = (side, text) => side.waitText(text, { timeoutMs: 3000 }).then(() => true, () => false)
const SEARCH = { sel: "input[placeholder='Search settings']" }
const NOTICE = "Part of OpenChamber didn't load"
const code = (side, urls) => side.page.client.send("Network.setBlockedURLs", { urls })

export const scenarios = [{
  name: "settings without code",
  expectedConsole: (message) => /Failed to (load|fetch)|Could not load app surface|dynamically imported module|ERR_BLOCKED_BY_CLIENT/.test(message),
  run: async (side, { note, shot, wait }) => {
    await side.waitText("виправ у retry.ts"); await wait(5000)
    await side.page.client.send("Network.enable")
    await code(side, ["*.js", "*.wasm"])
    await side.click({ label: "Settings" }); await wait(4000)
    note("the notice shows", await shown(side, NOTICE))
    note("Reload is offered", await shown(side, "Reload"))
    note("Settings is closed", (await side.find(SEARCH)).length === 0)
    note("the chat is still there", await shown(side, "виправ у retry.ts"))
    await shot("failed")
    await code(side, [])
    await side.click({ label: "Settings" })
    note("opens after that", await side.wait(SEARCH, { timeoutMs: 15_000 }).then(() => true, () => false))
    await shot("opened")
  },
}]
