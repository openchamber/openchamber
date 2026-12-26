#!/usr/bin/env node
/**
 * Serves another build's UI in front of a running perf stand.
 *
 * Two builds can then be measured against one server and the same working
 * agents, a window each in turn, instead of against two loads that only
 * resemble each other. Files the build holds come from `--dist`; every other
 * request and every WebSocket goes to the stand.
 *
 *   node scripts/perf/dist-proxy.mjs --dist tmp/before --target http://127.0.0.1:4799 --port 4811
 *
 * `--replay <directory>` adds the event stream `load-capture.mjs` recorded
 * from working agents, `--speed` times as fast, over a stand that is idle. How
 * fast live agents step depends on what else the machine runs; a replay
 * delivers the same events at the same moments to every build. Each pass over
 * the recording gets new message ids, sequence numbers and times, and the
 * status reads answer that the recorded sessions still work.
 */

import { createReadStream, statSync } from "node:fs"
import { createServer, request as httpRequest } from "node:http"
import { connect } from "node:net"
import { extname, join, resolve, sep } from "node:path"
import process from "node:process"

import { createReplay } from "./load-replay.mjs"

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".wasm": "application/wasm", ".png": "image/png" }

const options = {}
for (let index = 2; index < process.argv.length; index += 2) options[process.argv[index].slice(2)] = process.argv[index + 1]
if (!options.dist || !options.target || !options.port) {
  console.error("Usage: node scripts/perf/dist-proxy.mjs --dist <build> --target <stand url> --port <port> [--replay <directory>] [--speed <n>]")
  process.exit(1)
}
const dist = resolve(options.dist)
const target = new URL(options.target)
const replay = options.replay ? createReplay(resolve(options.replay), Number(options.speed ?? 1)) : null

const builtFile = (path) => {
  const file = join(dist, path === "/" ? "index.html" : decodeURIComponent(path))
  if (!file.startsWith(dist + sep)) return null
  return statSync(file, { throwIfNoEntry: false })?.isFile() ? file : null
}
const forwarded = (headers) => {
  const sent = { ...headers, host: target.host }
  if (sent.origin) sent.origin = target.origin
  return sent
}

const server = createServer((request, response) => {
  const { pathname, searchParams } = new URL(request.url, target)
  if (replay && pathname === "/__load/restart") {
    replay.restart(searchParams.getAll("session"), Number(searchParams.get("turns") ?? 0))
    response.writeHead(204).end()
    return
  }
  const snapshot = request.method === "GET" ? replay?.snapshot(pathname) : null
  if (snapshot) {
    response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(snapshot)
    return
  }
  const file = request.method === "GET" && !pathname.startsWith("/api/") ? builtFile(pathname) : null
  if (file) {
    response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" })
    createReadStream(file).pipe(response)
    return
  }
  const upstream = httpRequest(new URL(request.url, target), { method: request.method, headers: forwarded(request.headers) }, (answer) => {
    response.writeHead(answer.statusCode, answer.headers)
    answer.pipe(response)
  })
  upstream.on("error", () => { response.headersSent ? response.destroy() : response.writeHead(502).end() })
  response.on("close", () => upstream.destroy())
  request.pipe(upstream)
})

server.on("upgrade", (request, socket, head) => {
  if (replay && request.url.startsWith("/api/global/event/ws")) {
    replay.accept(request, socket, head, new URL(request.url, target))
    return
  }
  const upstream = connect(Number(target.port), target.hostname, () => {
    const headers = Object.entries(forwarded(request.headers)).map(([name, value]) => `${name}: ${value}`).join("\r\n")
    upstream.write(`${request.method} ${request.url} HTTP/1.1\r\n${headers}\r\n\r\n`)
    upstream.write(head)
    socket.pipe(upstream).pipe(socket)
  })
  upstream.on("error", () => socket.destroy())
  socket.on("error", () => upstream.destroy())
})

server.listen(Number(options.port), "127.0.0.1", () => console.log(`${dist} in front of ${target.origin} on http://127.0.0.1:${options.port}`))
