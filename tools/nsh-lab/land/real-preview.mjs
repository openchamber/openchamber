#!/usr/bin/env node
// The published NSH page on the data of an OpenChamber server that is already running on this machine.
//   node real-preview.mjs <listen port> <page url> <server url>
// One loopback origin: /api, /auth and /health go to the server, everything else to the page. The server sees a
// browser that signed in with the UI password. It may work in chats, files, Git and terminals like any other. What
// belongs to the installed app stays as it is: a request listed in HELD is answered here.
import http from "node:http"
import net from "node:net"

const [listenPort, pageAddress, serverAddress] = process.argv.slice(2)
if (!listenPort || !pageAddress || !serverAddress) {
  console.error("Usage: node real-preview.mjs <listen port> <page url> <server url>")
  process.exit(2)
}
const page = new URL(pageAddress), server = new URL(serverAddress)
const ownHosts = new Set([`127.0.0.1:${listenPort}`, `localhost:${listenPort}`])
const toServer = (path) => /^\/(api|auth|health)(\/|$)/.test(path)
const HELD = [
  // Settings, providers, keys, extensions and account of the installed app. `/api/config/reload` also restarts OpenCode.
  "config", "behavior", "environment", "magic-prompts", "provider", "integration", "credential", "auth", "global/config",
  "voice/keys", "session-warming/(mode|duration)", "quota", "linear/(auth|mapping)", "tracker/[^/]+/(auth|mapping|preferences)",
  "openchamber-account", "openchamber/spaces/(switch|machine|idle-stop)", "openchamber/directory",
  "guests(/upload|/updates|/[^/]+/(enabled|settings|token|oauth|capabilities|update|opencode-plugin|sync-removal|service/sockets))",
  // A second device or another way in.
  "client-auth", "passkeys", "push(?!/visibility$)", "openchamber/(relay|tunnel|nodes?)",
  // Restarts and updates.
  "system/(dev-)?shutdown", "openchamber/update-install", "opencode/(install-v2|upgrade)", ".*/dispose",
].map((path) => new RegExp(`^/api/${path}(/|$)`, "i"))
// Installing an extension and removing one have no path of their own.
HELD.push(/^\/api\/guests(\/(?!mentions$)[^/]+)?$/i, /^\/auth\/(?!url-token$)/i)
/** The server ignores letter case and doubled slashes in a path, so this does too; an unreadable path is held. */
const isHeld = (path) => {
  try { path = decodeURIComponent(path) } catch { return true }
  path = path.replace(/\/{2,}/g, "/").replace(/(.)\/$/, "$1")
  return HELD.some((pattern) => pattern.test(path))
}
const pathOf = (url) => new URL(url, "http://preview").pathname
const sameOrigin = (req) => !req.headers.origin || (URL.canParse(req.headers.origin) && ownHosts.has(new URL(req.headers.origin).host))

const loginPage = (message) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>OpenChamber NSH</title>
<style>:root{color-scheme:light dark}body{font:15px system-ui;display:grid;place-items:center;min-height:90vh}form{display:grid;gap:12px;width:280px}input,button{font:inherit;padding:8px 10px}p{margin:0}</style>
<form method="post" action="/preview-login"><label for="password">OpenChamber UI password</label>
<input id="password" name="password" type="password" autocomplete="current-password" autofocus required>
<button>Sign in</button><p role="alert">${message}</p><p>These are your real chats: what you send and change here is real. App settings stay as they are.</p></form>`

const sendHtml = (res, status, body, headers = {}) => {
  res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", ...headers })
  res.end(body)
}
const refuse = (res, error) => {
  res.writeHead(403, { "content-type": "application/json", "cache-control": "no-store" })
  res.end(JSON.stringify({ error }))
}

/** A small request to the server as this browser: the Host stays ours, so the session cookie is this origin's own. */
const ask = (req, path, body) => new Promise((resolve, reject) => {
  const headers = { host: req.headers.host, cookie: req.headers.cookie ?? "", accept: "application/json" }
  if (body) Object.assign(headers, { "content-type": "application/json", "content-length": Buffer.byteLength(body), origin: `http://${req.headers.host}` })
  const request = http.request({ host: server.hostname, port: server.port, path, method: body ? "POST" : "GET", headers, timeout: 10_000 }, (answer) => {
    answer.resume()
    answer.on("end", () => resolve(answer))
  })
  request.on("timeout", () => request.destroy(new Error("timeout")))
  request.on("error", reject)
  request.end(body)
})

async function signIn(req, res) {
  let form = ""
  for await (const chunk of req) {
    form += chunk
    if (form.length > 4096) { refuse(res, "Too long"); return }
  }
  // Without `issueClientToken` the server answers with a cookie and registers no device.
  const answer = await ask(req, "/auth/session", JSON.stringify({ password: new URLSearchParams(form).get("password") ?? "", trustDevice: true }))
  if (answer.statusCode === 200) {
    res.writeHead(303, { location: "/", "set-cookie": answer.headers["set-cookie"] ?? [], "cache-control": "no-store" })
    res.end()
    return
  }
  sendHtml(res, 401, loginPage(answer.statusCode === 429 ? "Too many attempts. Wait a few minutes." : "The server did not accept this password."))
}

function forward(req, res, target, host) {
  const request = http.request({ host: target.hostname, port: target.port, method: req.method, path: req.url, headers: { ...req.headers, host } }, (answer) => {
    res.writeHead(answer.statusCode ?? 502, answer.headers)
    answer.pipe(res)
  })
  request.on("error", () => { if (!res.headersSent) sendHtml(res, 502, `${target === server ? "OpenChamber" : "The preview build"} does not answer.`); else res.destroy() })
  res.on("close", () => request.destroy())
  req.pipe(request)
}

async function handle(req, res) {
  if (!ownHosts.has(req.headers.host) || !sameOrigin(req)) { refuse(res, "Open the preview at its own address"); return }
  const path = pathOf(req.url)
  if (path === "/preview-login" && req.method === "POST") { await signIn(req, res); return }
  const reads = req.method === "GET" || req.method === "HEAD"
  if (toServer(path)) {
    if (!reads && isHeld(path)) {
      req.resume()
      console.log(`held back ${req.method} ${path}`)
      refuse(res, "This preview does not change the app's own settings")
      return
    }
    forward(req, res, server, req.headers.host)
    return
  }
  if (!reads) { refuse(res, "Nothing to write to here"); return }
  if (String(req.headers.accept ?? "").includes("text/html") && (await ask(req, "/auth/session")).statusCode === 401) {
    sendHtml(res, 200, loginPage(""))
    return
  }
  const { cookie: _, ...headers } = req.headers
  req.headers = headers
  forward(req, res, page, page.host)
}

const listener = http.createServer((req, res) => {
  handle(req, res).catch(() => { if (!res.headersSent) sendHtml(res, 502, "OpenChamber does not answer."); else res.destroy() })
})
listener.on("upgrade", (req, socket, head) => {
  const path = pathOf(req.url)
  if (!ownHosts.has(req.headers.host) || !sameOrigin(req) || !path.startsWith("/api/") || isHeld(path)) {
    console.log(`held back socket ${path}`)
    socket.end("HTTP/1.1 403 Forbidden\r\nconnection: close\r\n\r\n")
    return
  }
  const target = net.connect(Number(server.port), server.hostname, () => {
    const lines = [`GET ${req.url} HTTP/1.1`]
    for (let i = 0; i < req.rawHeaders.length; i += 2) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`)
    target.write(`${lines.join("\r\n")}\r\n\r\n`)
    if (head.length) target.write(head)
    socket.pipe(target).pipe(socket)
  })
  const close = () => { socket.destroy(); target.destroy() }
  for (const end of [socket, target]) { end.on("error", close); end.on("close", close) }
})
listener.listen(Number(listenPort), "127.0.0.1", () => console.log(`http://127.0.0.1:${listenPort}/`))
