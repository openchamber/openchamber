// How long the page takes from a load to the chat's text on the screen, with an empty browser cache and with a full one.
const ANSWER = "пауза між повторами"
export const scenarios = [{
  name: "bar start", height: 1100, expectedConsole: () => true,
  run: async (side, { wait }) => {
    await side.waitText(ANSWER, { timeoutMs: 60_000 }); await wait(5000)
    const { client } = side.page
    for (const [label, empty] of [["start, empty cache", true], ["start, full cache", false], ["start, empty cache", true], ["start, full cache", false], ["start, full cache", false]]) {
      if (empty) await client.send("Network.clearBrowserCache")
      await side.evaluate("window.__old = true")
      await side.timed(label, async () => {
        await client.send("Page.reload")
        for (const last = Date.now() + 60_000; ; await wait(20)) {
          if (await side.evaluate("!window.__old").catch(() => false) && (await side.texts().catch(() => [])).some(({ text }) => text.includes(ANSWER))) break
          if (Date.now() > last) throw Error("the chat did not come back")
        }
      })
      await wait(4000)
    }
  },
}]
