// One address for an app's page and its server, with faults on demand.
import { createHash } from "node:crypto"
import { createReadStream, readFileSync, statSync } from "node:fs"
import { readFile } from "node:fs/promises"
import http from "node:http"
import net from "node:net"
import { extname, join, resolve, sep } from "node:path"
import { promisify } from "node:util"
import { brotliCompress, constants } from "node:zlib"

const SERVER = /^\/(api|auth|health)(\/|$|\?)/
// Both apps name the Mac's system font first. Without it they fall back to different fonts, and every width differs.
const FACES = ["-apple-system", "BlinkMacSystemFont"].flatMap((family) => [["Regular", "100 500", "normal"], ["Bold", "600 900", "normal"], ["Italic", "100 500", "italic"], ["Bold Italic", "600 900", "italic"]]
  .map(([face, weight, style]) => `@font-face{font-family:"${family}";src:local("Noto Sans${face === "Regular" ? "" : ` ${face}`}"),local("Noto Sans Regular");font-weight:${weight};font-style:${style}}`)).join("")
const RELOAD = `<script>(()=>{let seen;setInterval(async()=>{try{const {version}=await (await fetch("/swarm-build.json",{cache:"no-store"})).json();if(seen&&seen!==version)location.reload();seen=version}catch{}},700)})()</script>`
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".json": "application/json",
  ".wasm": "application/wasm", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp",
  ".ico": "image/x-icon", ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".txt": "text/plain; charset=utf-8",
}
const withHead = (html, extra, faces = FACES) => html.replace(/<head[^>]*>/i, (head) => `${head}<style>${faces}</style>${extra}`)

const fileIn = (site, path) => {
  const file = resolve(site, `.${decodeURIComponent(path)}`)
  if (file !== site && !file.startsWith(site + sep)) return null
  try { return statSync(file).isFile() ? file : null } catch { return null }
}

export const SMALL = 1024
export const PACKS = new Set([".js", ".mjs", ".json", ".wasm", ".css", ".svg", ".txt"])
const HASHED = /\.[0-9a-f]{10}(?:\.[a-z0-9]+$|\/)/
const packed = new Map()
const brotli = (bytes) => promisify(brotliCompress)(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } })
/** The file as the preview and the product's server send it. Raw, the engine is too large for Chrome's cache, and every reload would read it again. */
const pack = (key, make) => {
  if (!packed.has(key)) {
    const packing = make()
    packed.set(key, packing)
    packing.catch(() => packed.delete(key))
  }
  return packed.get(key)
}

const takesPacked = (request) => /\bbr\b/.test(request.headers["accept-encoding"] ?? "")

/** A page with what the loop adds to it, packed for a browser as the product's server does. */
const sendPage = async (request, response, status, headers, html) => {
  const page = Buffer.from(html), bytes = takesPacked(request) && page.length > SMALL ? await pack(createHash("sha256").update(page).digest("hex"), () => brotli(page)) : page
  const sent = { ...headers, vary: headers.vary ? `${headers.vary}, Accept-Encoding` : "Accept-Encoding" }
  if (request.method !== "HEAD") sent["content-length"] = bytes.length
  if (bytes !== page) sent["content-encoding"] = "br"
  response.writeHead(status, sent)
  response.end(bytes)
}

/** The file as `prepack.mjs` left it in `folder`, or packed here. */
const packedFile = async (file, folder) => {
  const bytes = await readFile(file)
  const ready = folder && await readFile(join(folder, `${createHash("sha256").update(bytes).digest("hex")}.br`)).catch(() => undefined)
  return ready ?? brotli(bytes)
}

const serveFile = async (site, request, response, faces, prepacked) => {
  const { pathname } = new URL(request.url, "http://page")
  const file = fileIn(site, pathname === "/" ? "/index.html" : pathname) ?? (extname(pathname) ? null : fileIn(site, "/index.html"))
  if (!file) { response.writeHead(404); response.end(); return }
  const type = TYPES[extname(file)] ?? "application/octet-stream"
  if (type.startsWith("text/html")) {
    await sendPage(request, response, 200, { "content-type": type, "cache-control": "no-store" }, withHead(readFileSync(file, "utf8"), RELOAD, faces))
    return
  }
  const { size, mtimeMs } = statSync(file), etag = `"${size.toString(16)}-${Math.round(mtimeMs).toString(16)}"`
  if (request.headers["if-none-match"] === etag) { response.writeHead(304); response.end(); return }
  const headers = { "content-type": type, "cache-control": HASHED.test(file) ? "public, max-age=31536000, immutable" : "no-cache", etag, vary: "Accept-Encoding" }
  if (size > SMALL && PACKS.has(extname(file)) && takesPacked(request)) {
    const bytes = await pack(`${file} ${etag}`, () => packedFile(file, prepacked))
    response.writeHead(200, { ...headers, "content-encoding": "br", "content-length": bytes.length })
    response.end(bytes)
    return
  }
  response.writeHead(200, { ...headers, "content-length": size })
  createReadStream(file).pipe(response)
}

const readBody = async (request) => { let body = ""; for await (const chunk of request) body += chunk; return JSON.parse(body || "{}") }

export const serve = ({ port, server, site, reset, faces, prepacked }) => {
  let rules = [], seen = [], offlineUntil = 0
  const streams = new Set(), sockets = new Set()
  /** One event for the page, as the server's main stream would send it. */
  const say = (payload) => {
    const text = Buffer.from(JSON.stringify({ type: "event", payload, directory: "global" }))
    const size = text.length < 126 ? [text.length] : [126, text.length >> 8, text.length & 255]
    for (const socket of sockets) socket.write(Buffer.concat([Buffer.from([0x81, ...size]), text]))
    return sockets.size
  }
  const control = async (request, response) => {
    const body = await readBody(request), verb = request.url.slice("/__loop/".length)
    if (verb === "fault") rules.push({ times: Infinity, ...body })
    else if (verb === "cut") {
      offlineUntil = Date.now() + (body.seconds ?? 0) * 1000
      const count = streams.size
      for (const stream of streams) stream.destroy()
      response.writeHead(200, { "content-type": "application/json" })
      response.end(JSON.stringify({ count }))
      return
    }
    else if (verb === "say") {
      response.writeHead(200, { "content-type": "application/json" })
      response.end(JSON.stringify({ count: say(body) }))
      return
    }
    else if (verb === "reset") await reset()
    else if (verb === "clear") { rules = []; offlineUntil = 0; seen = [] }
    else if (verb !== "log") { response.writeHead(404); response.end("no such fault"); return }
    response.writeHead(200, { "content-type": "application/json" })
    response.end(JSON.stringify(verb === "log" ? seen : { ok: true }))
  }
  const ruleFor = (request) => {
    const rule = rules.find((item) => item.times > 0 && request.url.includes(item.match) && (!item.method || item.method === request.method))
    if (rule) rule.times -= 1
    return rule
  }
  const pass = (request, response) => {
    const headers = { ...request.headers, host: `127.0.0.1:${server()}` }
    const page = !SERVER.test(request.url) && String(request.headers.accept ?? "").includes("text/html")
    if (page) headers["accept-encoding"] = "identity"
    if (headers.origin) headers.origin = `http://127.0.0.1:${server()}`
    const passed = http.request({ host: "127.0.0.1", port: server(), method: request.method, path: request.url, headers }, (answer) => {
      const type = String(answer.headers["content-type"] ?? "")
      if (type.startsWith("text/event-stream")) {
        const socket = response.socket
        if (socket) { streams.add(socket); socket.once("close", () => streams.delete(socket)) }
      }
      if (!page || !type.startsWith("text/html")) { response.writeHead(answer.statusCode, answer.headers); answer.pipe(response); return }
      const chunks = []
      answer.on("data", (chunk) => chunks.push(chunk)).on("end", () => {
        const { "content-length": _length, "transfer-encoding": _coding, ...rest } = answer.headers
        sendPage(request, response, answer.statusCode, rest, withHead(Buffer.concat(chunks).toString("utf8"), "")).catch((error) => response.destroy(error))
      })
    })
    passed.on("error", (error) => { if (!response.headersSent) response.writeHead(502); response.end(String(error)) })
    response.on("close", () => passed.destroy())
    request.pipe(passed)
  }
  const web = http.createServer((request, response) => {
    if (request.url.startsWith("/__loop/")) { control(request, response).catch((error) => { response.writeHead(400); response.end(String(error)) }); return }
    if (!SERVER.test(request.url)) { if (site) serveFile(site, request, response, faces, prepacked).catch((error) => response.destroy(error)); else pass(request, response); return }
    if (seen.length < 5000) seen.push([Date.now(), request.method, request.url])
    const rule = ruleFor(request)
    if (offlineUntil > Date.now() || rule?.drop) { request.socket.destroy(); return }
    const go = () => {
      if (response.destroyed) return
      if (!rule?.status) { pass(request, response); return }
      request.resume()
      response.writeHead(rule.status, { "content-type": "application/json" })
      response.end(JSON.stringify(rule.body ?? { error: "made to fail by the scenario" }))
    }
    if (rule?.delay) {
      const timer = setTimeout(go, rule.delay)
      response.once("close", () => clearTimeout(timer))
    } else go()
  })
  web.on("upgrade", (request, socket, head) => {
    if (offlineUntil > Date.now()) { socket.destroy(); return }
    const target = net.connect(server(), "127.0.0.1", () => {
      const headers = { ...request.headers, host: `127.0.0.1:${server()}` }
      if (headers.origin) headers.origin = `http://127.0.0.1:${server()}`
      target.write([`${request.method} ${request.url} HTTP/1.1`, ...Object.entries(headers).map(([key, value]) => `${key}: ${value}`), "", ""].join("\r\n"))
      if (head.length) target.write(head)
      socket.pipe(target).pipe(socket)
    })
    streams.add(socket)
    if (request.url.startsWith("/api/global/event/ws")) sockets.add(socket)
    const close = () => { streams.delete(socket); sockets.delete(socket); socket.destroy(); target.destroy() }
    for (const end of [target, socket]) end.on("error", close).on("close", close)
  })
  return new Promise((done, failed) => { web.once("error", failed); web.listen(port, "127.0.0.1", done) })
}
