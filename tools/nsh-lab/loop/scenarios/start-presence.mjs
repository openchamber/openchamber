// The app tells the server that a person looks at it, so their phone gets no push meanwhile.
const reports = async (net, since) => (await net.log()).filter(([at, method, url]) => at >= since && method === "POST" && url.startsWith("/api/push/visibility")).length
const focus = (side, held) => side.evaluate(`document.hasFocus = () => ${held}`)
const seen = (side) => side.evaluate("fetch('/api/push/visibility').then((answer) => answer.json()).then(({ visible }) => visible)")

export const scenarios = [{
  name: "presence report",
  expectedConsole: (message) => /stream failed|Failed to (load|fetch)|transport failure|couldn't reach the server|network error/.test(message),
  run: async (side, { net, note, wait }) => {
    await side.waitText("виправ у retry.ts")
    await wait(8000)
    note("present after the start", await seen(side))
    const cut = Date.now()
    await net.cut(3)
    await wait(26000)
    note("goes on after a reconnect", (await reports(net, cut + 3000)) > 0)
    // The browser lost focus while a frame inside the page had it: the page hears no event.
    await focus(side, false)
    const left = Date.now()
    await wait(25000)
    note("reports while the person is away", await reports(net, left))
    await focus(side, true)
    await wait(21000)
    const closed = Date.now()
    await side.evaluate("location.href = 'about:blank'")
    await wait(1500)
    note("says that the page closed", (await reports(net, closed)) > 0)
  },
}]
