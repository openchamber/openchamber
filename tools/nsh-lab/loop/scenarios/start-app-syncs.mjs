// What the app reads again after the connection came back: extensions, code hosts, trackers and usage providers.
const PATHS = ["/api/guests", "/api/source-control/providers", "/api/tracker/providers", "/api/quota"]
const reads = async (net, since) => {
  const seen = (await net.log()).filter(([at, method]) => at >= since && method === "GET").map(([, , url]) => url)
  return PATHS.filter((path) => seen.some((url) => url.startsWith(path)))
}

export const scenarios = [{
  name: "providers read again after a reconnect",
  expectedConsole: (message) => /stream failed|Failed to (load|fetch)|transport failure|couldn't reach the server|network error/.test(message),
  run: async (side, { net, note, shot, wait }) => {
    await side.waitText("виправ у retry.ts")
    await wait(8000)
    note("at start", await reads(net, 0))
    const cut = Date.now()
    await net.cut(2)
    await wait(12000)
    note("after the reconnect", await reads(net, cut + 2000))
    await shot("after")
  },
}]
