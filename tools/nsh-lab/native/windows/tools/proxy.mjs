#!/usr/bin/env node
// One origin for an app page and its OpenChamber stand.
//   node proxy.mjs <listen-port> <page-port> <stand-port>
//   node proxy.mjs <listen-port> static:<site-dir>[,<runtime-dir>[,<package-dir>]] <stand-port>
// /api/*, /auth/* and /health (HTTP and WebSocket) go to the stand; everything else to the page
// server (the NSH dev server, or the stand itself for React: pass the stand port twice).
// The Origin header is rewritten to the upstream's own, so the NSH dev server's /ws and the
// stand's origin checks accept the page.
// Every HTML page gets the swarm font shim: -apple-system and BlinkMacSystemFont, first in both
// apps' font stacks, resolve to one installed font (SWARM_FONT, default Noto Sans), as both
// resolve to SF on a Mac. Without it Chrome on Linux falls through the two stacks to different
// fonts (NSH: Arial -> Liberation Sans, React: system-ui -> Noto Sans) and every text width differs.
//
// Static mode (env.sh's on-demand NSH page, no resident dev server): files come from disk.
//   <site-dir>     what a rebuild writes: index.html, bundle.js, bundle.js.map, swarm-build.json
//                  (player mode), or the whole `nsh package --target web` site (package mode)
//   <runtime-dir>  player mode: the web-dev runtime the dev server serves (.nsh/rust-describe/
//                  web-runtime), under the dev server's names: nsh.wasm is nsh-dev.wasm,
//                  nsh-bindgen.js is nsh-dev-bindgen.js, /snippets/ is nsh-dev-bindgen/snippets/
//   <package-dir>  player mode: packages/nsh, for /assets/<path> as the dev server serves them
// A path without an extension gets index.html (the dev server serves the page at every path).
// index.html also gets the reload poller: it reads /swarm-build.json every second and reloads
// the page when its version changes, so a rebuild shows without touching the tab.
import { createReadStream, readFileSync, statSync } from "node:fs"
import http from "node:http"
import net from "node:net"
import { extname, normalize, resolve, sep } from "node:path"
import process from "node:process"

const [listenArg, pageArg, standArg] = process.argv.slice(2)
const listen = Number(listenArg), standPort = Number(standArg)
const staticDirs = String(pageArg ?? "").startsWith("static:") ? pageArg.slice("static:".length).split(",") : null
const pagePort = staticDirs ? 0 : Number(pageArg)
if (!listen || !standPort || (!staticDirs && !pagePort)) {
  console.error("usage: proxy.mjs <listen> <page-port | static:<site>[,<runtime>[,<package>]]> <stand>")
  process.exit(2)
}
const STAND = /^\/(api|auth|health)(\/|$|\?)/
const upstream = (url) => (STAND.test(url) ? standPort : pagePort)
const font = process.env.SWARM_FONT || "Noto Sans"
const faces = ["-apple-system", "BlinkMacSystemFont"].flatMap((family) => [
  `@font-face{font-family:"${family}";src:local("${font}"),local("${font} Regular");font-weight:100 500;font-style:normal}`,
  `@font-face{font-family:"${family}";src:local("${font} Bold");font-weight:600 900;font-style:normal}`,
  `@font-face{font-family:"${family}";src:local("${font} Italic");font-weight:100 500;font-style:italic}`,
  `@font-face{font-family:"${family}";src:local("${font} Bold Italic");font-weight:600 900;font-style:italic}`,
]).join("")
const SHIM = `<style data-swarm-font-shim>${faces}</style>`
const RELOADER = `<script data-swarm-reloader>(()=>{let seen=null;const tick=async()=>{try{const r=await fetch("/swarm-build.json",{cache:"no-store"});if(r.ok){const v=(await r.json()).version;if(seen===null)seen=v;else if(v!==seen){window.player?.askBeforeLeaving?.(false);location.reload();return}}}catch{}setTimeout(tick,1000)};tick()})()</script>`
const withShim = (body, extra = "") => (/<head[^>]*>/i.test(body) ? body.replace(/<head[^>]*>/i, (m) => m + SHIM + extra) : SHIM + extra + body)

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json", ".map": "application/json", ".wasm": "application/wasm", ".css": "text/css",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
  ".webp": "image/webp", ".ico": "image/x-icon", ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf",
  ".otf": "font/otf", ".bin": "application/octet-stream", ".txt": "text/plain; charset=utf-8",
}

// A file under root, or null: never a path that leaves root.
function inside(root, relative) {
  if (!root) return null
  const base = resolve(root)
  const target = resolve(base, "." + sep + normalize(decodeURIComponent(relative)).replace(/^([/\\])+/, ""))
  if (target !== base && !target.startsWith(base + sep)) return null
  try { return statSync(target).isFile() ? target : null } catch { return null }
}

const RUNTIME_NAMES = { "/nsh.wasm": "nsh-dev.wasm", "/nsh-bindgen.js": "nsh-dev-bindgen.js" }
function staticFile(pathname) {
  const [site, runtime, pkg] = staticDirs
  if (pathname.startsWith("/assets/")) return inside(site, pathname) ?? inside(pkg, pathname.slice("/assets".length))
  const own = inside(site, pathname === "/" ? "/index.html" : pathname)
  if (own) return own
  if (runtime) {
    if (RUNTIME_NAMES[pathname]) return inside(runtime, RUNTIME_NAMES[pathname])
    if (pathname.startsWith("/snippets/")) return inside(runtime, "nsh-dev-bindgen" + pathname)
    const shared = inside(runtime, pathname)
    if (shared) return shared
  }
  return extname(pathname) === "" ? inside(site, "/index.html") : null
}

const missing = new Set()
function serveStatic(req, res) {
  const pathname = new URL(req.url, "http://page").pathname
  if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405); res.end(); return }
  const file = staticFile(pathname)
  if (!file) {
    if (!missing.has(pathname)) { missing.add(pathname); console.log(`static: no file for ${pathname}`) }
    res.writeHead(404, { "content-type": "text/plain" }); res.end("not found"); return
  }
  const type = TYPES[extname(file)] ?? "application/octet-stream"
  if (type.startsWith("text/html")) {
    const body = withShim(readFileSync(file, "utf8"), RELOADER)
    res.writeHead(200, { "content-type": type, "cache-control": "no-cache" })
    res.end(req.method === "HEAD" ? undefined : body)
    return
  }
  const stat = statSync(file)
  res.writeHead(200, { "content-type": type, "content-length": stat.size, "cache-control": "no-cache" })
  if (req.method === "HEAD") { res.end(); return }
  createReadStream(file).pipe(res)
}

const server = http.createServer((req, res) => {
  if (staticDirs && !STAND.test(req.url)) { serveStatic(req, res); return }
  const port = upstream(req.url)
  const headers = { ...req.headers, host: `127.0.0.1:${port}`, "accept-encoding": "identity" }
  if (headers.origin) headers.origin = `http://127.0.0.1:${port}`
  const proxied = http.request({ host: "127.0.0.1", port, method: req.method, path: req.url, headers }, (answer) => {
    const type = String(answer.headers["content-type"] ?? "")
    if (!type.startsWith("text/html") || req.method !== "GET") {
      res.writeHead(answer.statusCode ?? 502, answer.headers)
      answer.pipe(res)
      return
    }
    const chunks = []
    answer.on("data", (chunk) => chunks.push(chunk))
    answer.on("end", () => {
      const body = withShim(Buffer.concat(chunks).toString("utf8"))
      const out = { ...answer.headers }
      delete out["content-length"]; delete out["content-encoding"]
      res.writeHead(answer.statusCode ?? 200, out)
      res.end(body)
    })
  })
  proxied.on("error", (error) => { if (!res.headersSent) res.writeHead(502); res.end(String(error)) })
  req.pipe(proxied)
})

server.on("upgrade", (req, socket, head) => {
  if (staticDirs && !STAND.test(req.url)) { socket.destroy(); return }
  const port = upstream(req.url)
  const target = net.connect(port, "127.0.0.1", () => {
    const headers = { ...req.headers, host: `127.0.0.1:${port}` }
    if (headers.origin) headers.origin = `http://127.0.0.1:${port}`
    const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`, ...Object.entries(headers).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x) => `${k}: ${x}`) : [`${k}: ${v}`])), "", ""]
    target.write(lines.join("\r\n"))
    if (head?.length) target.write(head)
    socket.pipe(target).pipe(socket)
  })
  const close = () => { socket.destroy(); target.destroy() }
  target.on("error", close); socket.on("error", close)
})

server.listen(listen, "127.0.0.1", () => console.log(staticDirs
  ? `proxy ${listen} -> static ${staticDirs.join(", ")}, stand ${standPort}`
  : `proxy ${listen} -> page ${pagePort}, stand ${standPort}`))
