// The browser cannot show the defect itself, which was the desktop app's (tests/app/ssh-form-outage.test.tsx): this guards the same place there.
// The server is gone for a while and comes back while somebody has typed into Settings: the notice comes and goes, and the text stays in its field.
const SEARCH = { sel: "input[placeholder='Search settings']" }
const TYPED = `(() => { const all = (root) => [...root.querySelectorAll("*")].flatMap((e) => [e, ...(e.shadowRoot ? all(e.shadowRoot) : [])]); return all(document).filter((e) => e.placeholder === "Search settings" && e.getClientRects().length).map((e) => e.value) })()`

export const scenarios = [{
  name: "typed text",
  height: 1000,
  // The server is cut off on purpose, so requests that fail to reach it are expected in both apps.
  expectedConsole: (message) => /stream failed|transport failure|network error|Failed to fetch|NetworkError|ERR_|WebSocket/i.test(message),
  run: async (side, { net, note, shot, wait }) => {
    await side.waitText("Issues and PRs", { timeoutMs: 30_000 }); await wait(1500)
    await side.click({ label: "Settings" })
    await side.wait(SEARCH); await wait(1000)
    await side.click(SEARCH); await side.type("agents"); await wait(600)
    note("before", await side.evaluate(TYPED))
    await net.cut(40)
    await wait(30_000)
    note("server gone", await side.evaluate(TYPED))
    await shot("server gone")
    await wait(25_000)
    note("server back", await side.evaluate(TYPED))
  },
}]
