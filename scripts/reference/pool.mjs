/**
 * Namespaces of the reference stand. Each one is a stand of its own (API
 * server, OpenCode, fixture model, project, settings), so a read that creates
 * sessions or changes a setting never shows in another's tab; all of them
 * share the one Vite and the one Chrome. A namespace's page is served from a
 * proxy on its own port: the app's requests to the server go to that
 * namespace's API, everything else to Vite, and the browser keeps a separate
 * origin, so its storage is the namespace's too.
 */

import { createServer, request } from "node:http"
import { connect } from "node:net"

import { startStand } from "../verify/stand.mjs"

// What Vite itself proxies to the server (`packages/web/vite.config.ts`).
const API_PREFIXES = ["/api", "/auth", "/health", "/linear"]
const toApi = (url) => API_PREFIXES.some((prefix) => url === prefix || url.startsWith(`${prefix}/`) || url.startsWith(`${prefix}?`))

/** A loopback proxy: server routes to `apiPort`, the rest to `vitePort`. */
export const startProxy = ({ vitePort, apiPort }) => new Promise((resolveProxy, reject) => {
  const sockets = new Set()
  const server = createServer((incoming, outgoing) => {
    const port = toApi(incoming.url) ? apiPort : vitePort
    const upstream = request({ host: "127.0.0.1", port, method: incoming.method, path: incoming.url, headers: { ...incoming.headers, host: `127.0.0.1:${port}` } }, (answer) => {
      outgoing.writeHead(answer.statusCode ?? 502, answer.headers)
      answer.pipe(outgoing)
    })
    upstream.on("error", () => {
      if (!outgoing.headersSent) outgoing.writeHead(502)
      outgoing.end()
    })
    incoming.pipe(upstream)
  })
  server.on("connection", (socket) => {
    sockets.add(socket)
    socket.once("close", () => sockets.delete(socket))
  })
  server.on("upgrade", (incoming, socket, head) => {
    const port = toApi(incoming.url) ? apiPort : vitePort
    const upstream = connect(port, "127.0.0.1", () => {
      const lines = [`${incoming.method} ${incoming.url} HTTP/${incoming.httpVersion}`]
      for (let index = 0; index < incoming.rawHeaders.length; index += 2) {
        const name = incoming.rawHeaders[index]
        lines.push(`${name}: ${name.toLowerCase() === "host" ? `127.0.0.1:${port}` : incoming.rawHeaders[index + 1]}`)
      }
      upstream.write(`${lines.join("\r\n")}\r\n\r\n`)
      if (head.length) upstream.write(head)
      socket.pipe(upstream).pipe(socket)
    })
    sockets.add(upstream)
    upstream.once("close", () => sockets.delete(upstream))
    const end = () => { socket.destroy(); upstream.destroy() }
    upstream.on("error", end)
    socket.on("error", end)
  })
  server.once("error", reject)
  server.listen(0, "127.0.0.1", () => {
    const { port } = server.address()
    resolveProxy({
      port,
      url: `http://localhost:${port}`,
      close: () => new Promise((done) => {
        for (const socket of sockets) socket.destroy()
        server.close(() => done())
      }),
    })
  })
})

/**
 * Up to `max` namespaces, started when a read finds none free. The first holds
 * Vite and stays; the others stop after `idleMs` without a read. `heavy(label,
 * run)` runs a start under a heavy-run slot.
 */
export const createPool = ({ max, idleMs, logsDir, log, heavy }) => {
  const namespaces = []
  const waiting = []
  let starting = 0
  let nextIndex = 1
  let vitePort = null
  let closed = false
  const stoppers = new Map()

  const start = async () => {
    const index = nextIndex
    nextIndex += 1
    starting += 1
    try {
      const first = vitePort === null
      // Starting a namespace is a heavy moment; the first one's warm-up holds the stand's own slot.
      const launch = () => startStand({ log: (message) => log(`ns${index}: ${message}`), logsDir: `${logsDir}/ns${index}`, ui: first, onStop: (stop) => stoppers.set(index, stop) })
      const stand = first ? await launch() : await heavy(`Reference stand: namespace ${index}`, launch)
      if (first) vitePort = Number(new URL(stand.uiUrl).port)
      const proxy = await startProxy({ vitePort, apiPort: stand.apiPort })
      // The steps load the app from `uiUrl` and grant permissions to its origin.
      const view = { ...stand, uiUrl: proxy.url }
      const namespace = { index, stand: view, proxy, busy: true, idleSince: null, reads: 0 }
      namespaces.push(namespace)
      log(`ns${index} ready at ${proxy.url}`)
      return namespace
    } finally {
      starting -= 1
    }
  }

  const stopNamespace = async (namespace) => {
    namespaces.splice(namespaces.indexOf(namespace), 1)
    await namespace.proxy.close()
    await namespace.stand.stop()
    stoppers.delete(namespace.index)
    log(`ns${namespace.index} stopped after ${namespace.reads} reads`)
  }

  const sweep = setInterval(() => {
    for (const namespace of [...namespaces]) {
      if (namespace.index !== 1 && !namespace.busy && Date.now() - namespace.idleSince > idleMs) void stopNamespace(namespace).catch((error) => log(`ns${namespace.index} did not stop cleanly: ${error.message}`))
    }
  }, 30_000)
  sweep.unref()

  return {
    /** The first namespace, started with Vite; the stand is ready once it is. */
    startFirst: start,
    async acquire() {
      if (closed) throw new Error("The reference stand is stopping")
      const free = namespaces.find((namespace) => !namespace.busy)
      if (free) {
        free.busy = true
        return free
      }
      if (namespaces.length + starting < max) return start()
      return new Promise((resolveWaiter, rejectWaiter) => waiting.push({ resolveWaiter, rejectWaiter }))
    },
    release(namespace) {
      namespace.reads += 1
      const next = waiting.shift()
      if (next && namespaces.includes(namespace)) {
        next.resolveWaiter(namespace)
        return
      }
      namespace.busy = false
      namespace.idleSince = Date.now()
    },
    describe: () => ({ max, starting, waiting: waiting.length, namespaces: namespaces.map(({ index, busy, reads, proxy, stand }) => ({ index, busy, reads, url: proxy.url, api: stand.apiUrl, root: stand.root })) }),
    firstStand: () => namespaces.find((namespace) => namespace.index === 1)?.stand ?? null,
    async close() {
      closed = true
      clearInterval(sweep)
      for (const waiter of waiting.splice(0)) waiter.rejectWaiter(new Error("The reference stand is stopping"))
      const errors = []
      // The first namespace holds Vite and Chrome's process record: it stops last.
      for (const namespace of [...namespaces].sort((a, b) => b.index - a.index)) await stopNamespace(namespace).catch((error) => errors.push(error))
      // A namespace still starting has registered its stop.
      for (const stop of stoppers.values()) await stop().catch((error) => errors.push(error))
      if (errors.length) throw new AggregateError(errors, errors.map((error) => error.message).join("; "))
    },
  }
}
