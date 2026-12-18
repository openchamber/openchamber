#!/usr/bin/env node
// Drives a long-lived headless Chrome over CDP for the browser parity swarm.
// One Chrome per writer (its own profile and debugging port); each command
// connects, acts on a named tab, and disconnects, so a writer runs it over ssh.
//
//   node cdp.mjs <port> up [--width 1440 --height 900]      start Chrome if not running
//   node cdp.mjs <port> down                                 stop the Chrome on that port
//   node cdp.mjs <port> open <tab> <url>                     open or navigate tab (nsh, react, ...)
//   node cdp.mjs <port> shot <tab> <file.png> [selector]     screenshot (page or element)
//   node cdp.mjs <port> click <tab> <target>                 click; target: css=..., text=..., label=..., testid=..., xy=X,Y
//   node cdp.mjs <port> hover <tab> <target>
//   node cdp.mjs <port> type <tab> <text>                    insert text into the focused element
//   node cdp.mjs <port> key <tab> <key> [mods]               press a key (Enter, Escape, ArrowDown, a, ...), mods: ctrl,shift,alt,meta
//   node cdp.mjs <port> eval <tab> <expression>              evaluate, print JSON
//   node cdp.mjs <port> dump <tab> <file.json> [rootSel]     every visible element: key, box, computed style
//   node cdp.mjs <port> find <tab> <target>                  print the boxes of matches
//   node cdp.mjs <port> frames <tab> <dir> <ms> [fps]        screencast frames for an animation
//   node cdp.mjs <port> size <tab> <w> <h>                   viewport size
//   node cdp.mjs <port> scheme <tab> <light|dark>            prefers-color-scheme
//   node cdp.mjs <port> wait <tab> <target> [ms]             wait until target is visible
import { spawn } from "node:child_process"
import { fileURLToPath } from "node:url"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import process from "node:process"

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const [portArg, command, ...args] = process.argv.slice(2)
const port = Number(portArg)
if (!port || !command) {
  console.error(readFileSync(new URL(import.meta.url)).toString().split("\n").slice(1, 21).join("\n"))
  process.exit(2)
}
const home = process.env.HOME
const state = join(home, "swarm", "chrome", String(port))

const json = async (path, method = "GET") => {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, { method })
  if (!response.ok) throw new Error(`${path}: ${response.status}`)
  return response.json()
}

const alive = async () => {
  try { await json("/json/version"); return true } catch { return false }
}

class Client {
  constructor(url) { this.ws = new WebSocket(url); this.id = 1; this.pending = new Map(); this.handlers = [] }
  async open() {
    await new Promise((resolve, reject) => { this.ws.onopen = resolve; this.ws.onerror = reject })
    this.ws.onmessage = (event) => {
      const message = JSON.parse(event.data)
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id)
        this.pending.delete(message.id)
        message.error ? reject(new Error(JSON.stringify(message.error))) : resolve(message.result)
      } else if (message.method) for (const handler of this.handlers) handler(message)
    }
  }
  send(method, params = {}) {
    const id = this.id++
    this.ws.send(JSON.stringify({ id, method, params }))
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }))
  }
  close() { this.ws.close() }
}

// A tab name "w3/nsh" lives in browser context "w3" (its own storage and cookies), so
// writers sharing one Chrome do not see each other's localStorage; a plain name uses the default context.
const ctxOf = (name) => (name.includes("/") ? name.split("/")[0] : "default")
const tabsFile = (ctx) => join(state, `tabs-${ctx}.json`)
const readTabs = (ctx) => (existsSync(tabsFile(ctx)) ? JSON.parse(readFileSync(tabsFile(ctx), "utf8")) : {})
const writeTabs = (ctx, tabs) => writeFileSync(tabsFile(ctx), JSON.stringify(tabs))

const browserClient = async () => {
  const version = await json("/json/version")
  const client = new Client(version.webSocketDebuggerUrl)
  await client.open()
  return client
}

const tabClient = async (name, create = false) => {
  const ctx = ctxOf(name)
  const tabs = readTabs(ctx)
  const targets = await json("/json/list")
  let target = targets.find((t) => t.id === tabs[name])
  if (!target) {
    if (!create) throw new Error(`no tab ${name}; open it first`)
    const browser = await browserClient()
    try {
      let contextId = tabs.__context
      if (ctx !== "default") {
        const contexts = (await browser.send("Target.getBrowserContexts")).browserContextIds
        if (!contextId || !contexts.includes(contextId)) contextId = (await browser.send("Target.createBrowserContext", { disposeOnDetach: false })).browserContextId
      }
      const target = { url: "about:blank" }
      if (ctx !== "default") target.browserContextId = contextId
      const { targetId } = await browser.send("Target.createTarget", target)
      tabs[name] = targetId
      if (ctx !== "default") tabs.__context = contextId
      writeTabs(ctx, tabs)
      for (let i = 0; i < 20 && !target; i++) { target = (await json("/json/list")).find((t) => t.id === targetId); if (!target) await sleep(100) }
    } finally { browser.close() }
  }
  const client = new Client(target.webSocketDebuggerUrl)
  await client.open()
  return client
}

const evaluate = async (client, expression) => {
  const result = await client.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
  return result.result.value
}

// Finds elements in the page (light DOM and open shadow roots) by a target spec.
const FINDER = `
(spec) => {
  const all = [];
  const walk = (root) => { for (const el of root.querySelectorAll('*')) { all.push(el); if (el.shadowRoot) walk(el.shadowRoot); } };
  walk(document);
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const [kind, ...rest] = spec.split('='); const value = rest.join('=');
  let found = [];
  if (kind === 'css') found = all.filter((el) => el.matches(value));
  else if (kind === 'testid') found = all.filter((el) => el.getAttribute('data-testid') === value || el.id === value);
  else if (kind === 'label') found = all.filter((el) => el.getAttribute('aria-label') === value || el.getAttribute('title') === value);
  else if (kind === 'role') { const [role, name] = value.split(':'); found = all.filter((el) => el.getAttribute('role') === role && (!name || (el.getAttribute('aria-label') || el.textContent.trim()) === name)); }
  else if (kind === 'text') {
    const own = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
    found = all.filter((el) => own(el) === value || (el.children.length === 0 && el.textContent.trim() === value));
    if (!found.length) found = all.filter((el) => el.textContent.trim() === value).slice(-1);
  }
  else if (kind === 'xy') { const [x, y] = value.split(',').map(Number); return [{ x, y, w: 0, h: 0, tag: 'point' }]; }
  return found.filter(visible).map((el) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height, tag: el.tagName.toLowerCase(), label: el.getAttribute('aria-label'), testid: el.getAttribute('data-testid'), text: el.textContent.trim().slice(0, 60) }; });
}`

const find = async (client, spec, nth = 0) => {
  const matches = await evaluate(client, `(${FINDER})(${JSON.stringify(spec)})`)
  return { matches, hit: matches[nth] }
}

const MODS = { alt: 1, ctrl: 2, meta: 4, shift: 8 }
const KEYS = {
  Enter: { code: "Enter", keyCode: 13, text: "\r" }, Escape: { code: "Escape", keyCode: 27 }, Tab: { code: "Tab", keyCode: 9 },
  Backspace: { code: "Backspace", keyCode: 8 }, Delete: { code: "Delete", keyCode: 46 }, Space: { code: "Space", keyCode: 32, key: " ", text: " " },
  ArrowDown: { code: "ArrowDown", keyCode: 40 }, ArrowUp: { code: "ArrowUp", keyCode: 38 }, ArrowLeft: { code: "ArrowLeft", keyCode: 37 }, ArrowRight: { code: "ArrowRight", keyCode: 39 },
  Home: { code: "Home", keyCode: 36 }, End: { code: "End", keyCode: 35 }, PageDown: { code: "PageDown", keyCode: 34 }, PageUp: { code: "PageUp", keyCode: 33 },
}

const DUMP = `
(rootSel) => {
  const root = rootSel ? document.querySelector(rootSel) : document.body;
  const out = [];
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
  const ctx2d = canvas.getContext('2d', { willReadFrequently: true });
  const memo = new Map();
  const rgba = (value) => {
    if (!value || value === 'transparent' || value === 'none' || value === 'currentcolor') return value;
    if (value.startsWith('rgb') && !value.includes('/')) return value;
    if (memo.has(value)) return memo.get(value);
    ctx2d.clearRect(0, 0, 1, 1); ctx2d.fillStyle = '#000'; ctx2d.fillStyle = value; ctx2d.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx2d.getImageData(0, 0, 1, 1).data;
    const out = a === 255 ? 'rgb(' + r + ', ' + g + ', ' + b + ')' : 'rgba(' + r + ', ' + g + ', ' + b + ', ' + Math.round(a / 255 * 1000) / 1000 + ')';
    memo.set(value, out); return out;
  };
  const colorProps = new Set(['color','backgroundColor','borderTopColor','borderRightColor','borderBottomColor','borderLeftColor','fill','stroke']);
  const props = ['color','backgroundColor','borderTopColor','borderRightColor','borderBottomColor','borderLeftColor','borderTopWidth','borderRightWidth','borderBottomWidth','borderLeftWidth','borderTopLeftRadius','borderTopRightRadius','borderBottomLeftRadius','borderBottomRightRadius','fontFamily','fontSize','fontWeight','lineHeight','letterSpacing','opacity','boxShadow','paddingTop','paddingRight','paddingBottom','paddingLeft','textAlign','textDecorationLine','cursor','transform','filter','backdropFilter','transitionProperty','transitionDuration','transitionTimingFunction','animationName','animationDuration','fill','stroke'];
  const walk = (el, depth) => {
    for (const child of el.children) {
      const r = child.getBoundingClientRect(); const s = getComputedStyle(child);
      if (s.display === 'none' || s.visibility === 'hidden') continue;
      if (r.width > 0 && r.height > 0) {
        const own = [...child.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
        const style = {}; for (const p of props) style[p] = colorProps.has(p) ? rgba(s[p]) : s[p];
        let tbox = null;
        const texts = [...child.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
        if (texts.length) {
          const range = document.createRange(); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
          for (const t of texts) { range.selectNodeContents(t); for (const q of range.getClientRects()) { x0 = Math.min(x0, q.left); y0 = Math.min(y0, q.top); x1 = Math.max(x1, q.right); y1 = Math.max(y1, q.bottom); } }
          if (x1 > x0) tbox = [Math.round(x0*100)/100, Math.round(y0*100)/100, Math.round((x1-x0)*100)/100, Math.round((y1-y0)*100)/100];
        }
        out.push({ depth, tag: child.tagName.toLowerCase(), testid: child.getAttribute('data-testid'), id: child.id || null, role: child.getAttribute('role'), label: child.getAttribute('aria-label'), text: own.slice(0, 120) || null, cls: (child.getAttribute('class') || '').slice(0, 200) || null, box: [Math.round(r.x*100)/100, Math.round(r.y*100)/100, Math.round(r.width*100)/100, Math.round(r.height*100)/100], tbox, style });
      }
      walk(child, depth + 1);
      if (child.shadowRoot) walk(child.shadowRoot, depth + 1);
    }
  };
  walk(root, 0);
  return { url: location.href, viewport: [innerWidth, innerHeight], dpr: devicePixelRatio, nodes: out };
}`

const main = async () => {
  if (command === "up") {
    const chrome = process.env.SWARM_CHROME
    if (!chrome) throw new Error("Set SWARM_CHROME to the private browser executable")
    if (await alive()) return console.log(`chrome ${port} already up`)
    mkdirSync(join(state, "profile"), { recursive: true })
    const width = args[args.indexOf("--width") + 1] && args.includes("--width") ? args[args.indexOf("--width") + 1] : "1440"
    const height = args.includes("--height") ? args[args.indexOf("--height") + 1] : "900"
    const child = spawn(chrome, [
      "--headless=new", "--disable-gpu", `--remote-debugging-port=${port}`, `--user-data-dir=${join(state, "profile")}`,
      "--no-first-run", "--no-default-browser-check", "--disable-background-networking", "--disable-features=MacAppCodeSignClone",
      "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows",
      "--hide-scrollbars=false", "--force-device-scale-factor=1",
      // Headless Chrome reports no hovering mouse, so NSH's web host would start as a tablet
      // (no hover tooltips, touch scroll bars); a desktop browser has a fine, hovering pointer.
      "--blink-settings=primaryPointerType=4,availablePointerTypes=4,primaryHoverType=2,availableHoverTypes=2", `--window-size=${width},${height}`, "--lang=en-US", "about:blank",
    ], { detached: true, windowsHide:true, stdio: "ignore", env: { ...process.env, TZ: process.env.TZ || "UTC" } })
    child.unref()
    writeFileSync(join(state, "pid"), String(child.pid))
    for (let i = 0; i < 50 && !(await alive()); i++) await sleep(200)
    console.log(`chrome ${port} up pid ${child.pid}`)
    return
  }
  if (command === "down") {
    const pid = existsSync(join(state, "pid")) ? Number(readFileSync(join(state, "pid"), "utf8")) : 0
    if (pid) try { process.kill(pid, "SIGTERM") } catch {}
    console.log(`chrome ${port} down ${pid || ""}`)
    return
  }
  const [tab, ...rest] = args
  const client = await tabClient(tab, command === "open")
  try {
    await client.send("Page.enable"); await client.send("Runtime.enable")
    if (command === "open") {
      const [url] = rest
      await client.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
      await client.send("Page.navigate", { url })
      await sleep(Number(process.env.SWARM_SETTLE ?? 1500))
      console.log(JSON.stringify({ tab, url: await evaluate(client, "location.href"), title: await evaluate(client, "document.title") }))
    } else if (command === "size" || command === "scheme") {
      // An emulation lasts only while a CDP session holds it, so a detached holder process keeps
      // this tab's size (and scheme) until the next size/scheme call or `size <tab> reset`.
      const holdFile = join(state, `hold-${tab.replace(/\//g, "_")}.json`)
      const prev = existsSync(holdFile) ? JSON.parse(readFileSync(holdFile, "utf8")) : {}
      if (prev.pid) try { process.kill(prev.pid, "SIGTERM") } catch {}
      const next = { width: prev.width, height: prev.height, scheme: prev.scheme }
      if (command === "size") { if (rest[0] === "reset") { next.width = next.height = undefined } else { next.width = Number(rest[0]); next.height = Number(rest[1]) } }
      else next.scheme = rest[0] === "reset" ? undefined : rest[0]
      if (next.width || next.scheme) {
        const child = spawn(process.execPath, [fileURLToPath(import.meta.url), String(port), "__hold", tab, String(next.width ?? 0), String(next.height ?? 0), next.scheme ?? ""], { detached: true, windowsHide:true, stdio: "ignore" })
        child.unref()
        next.pid = child.pid
      } else {
        await client.send("Emulation.clearDeviceMetricsOverride"); await client.send("Emulation.setEmulatedMedia", { features: [] })
        await client.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
      }
      writeFileSync(holdFile, JSON.stringify(next))
      await sleep(600)
      console.log(JSON.stringify(next))
    } else if (command === "__hold") {
      const [w, h, scheme] = rest.map((v, i) => (i < 2 ? Number(v) : v))
      if (w) await client.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false })
      if (scheme) await client.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] })
      await new Promise((resolve) => { client.ws.onclose = resolve })
    } else if (command === "shot") {
      const [file, selector] = rest
      let clip
      if (selector) { const { hit } = await find(client, selector); if (!hit) throw new Error(`no ${selector}`); clip = { x: hit.x - hit.w / 2, y: hit.y - hit.h / 2, width: hit.w, height: hit.h, scale: 1 } }
      const options = { format: "png" }
      if (clip) options.clip = clip
      const { data } = await client.send("Page.captureScreenshot", options)
      writeFileSync(file, Buffer.from(data, "base64"))
      console.log(file)
    } else if (command === "click" || command === "hover" || command === "find" || command === "wait") {
      const [spec, extra] = rest
      if (command === "wait") {
        const until = Date.now() + Number(extra ?? 10000)
        while (Date.now() < until) { const { hit } = await find(client, spec); if (hit) return console.log(JSON.stringify(hit)); await sleep(150) }
        throw new Error(`timeout waiting for ${spec}`)
      }
      const nth = Number(extra ?? 0)
      const { matches, hit } = await find(client, spec, nth)
      if (command === "find") return console.log(JSON.stringify(matches, null, 1))
      if (!hit) throw new Error(`no match for ${spec}`)
      await client.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: hit.x, y: hit.y })
      if (command === "click") {
        await client.send("Input.dispatchMouseEvent", { type: "mousePressed", x: hit.x, y: hit.y, button: "left", clickCount: 1 })
        await client.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: hit.x, y: hit.y, button: "left", clickCount: 1 })
      }
      await sleep(Number(process.env.SWARM_SETTLE ?? 400))
      console.log(JSON.stringify(hit))
    } else if (command === "type") {
      await client.send("Input.insertText", { text: rest.join(" ") })
      console.log("ok")
    } else if (command === "key") {
      const [key, mods = ""] = rest
      const modifiers = mods.split(",").filter(Boolean).reduce((m, k) => m | MODS[k], 0)
      const known = KEYS[key] ?? { code: key.length === 1 ? (/[0-9]/.test(key) ? `Digit${key}` : `Key${key.toUpperCase()}`) : key, keyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0, text: key.length === 1 && !(modifiers & 6) ? key : undefined }
      const base = { key: known.key ?? key, code: known.code, windowsVirtualKeyCode: known.keyCode, modifiers }
      await client.send("Input.dispatchKeyEvent", { type: known.text ? "keyDown" : "rawKeyDown", ...base, text: known.text })
      await client.send("Input.dispatchKeyEvent", { type: "keyUp", ...base })
      await sleep(Number(process.env.SWARM_SETTLE ?? 300))
      console.log("ok")
    } else if (command === "eval") {
      console.log(JSON.stringify(await evaluate(client, rest.join(" ")), null, 1))
    } else if (command === "dump") {
      const [file, rootSel] = rest
      const value = await evaluate(client, `(${DUMP})(${JSON.stringify(rootSel ?? null)})`)
      writeFileSync(file, JSON.stringify(value))
      console.log(`${file}: ${value.nodes.length} nodes`)
    } else if (command === "frames") {
      const [dir, ms, fps = "60"] = rest
      mkdirSync(dir, { recursive: true })
      let n = 0
      const started = Date.now()
      const times = []
      client.handlers.push(async (message) => {
        if (message.method !== "Page.screencastFrame") return
        const { data, sessionId, metadata } = message.params
        const index = n++
        times.push({ index, t: metadata.timestamp })
        writeFileSync(join(dir, `f${String(index).padStart(4, "0")}.png`), Buffer.from(data, "base64"))
        client.send("Page.screencastFrameAck", { sessionId }).catch(() => {})
      })
      await client.send("Page.startScreencast", { format: "png", everyNthFrame: Math.max(1, Math.round(60 / Number(fps))) })
      await sleep(Number(ms))
      await client.send("Page.stopScreencast")
      writeFileSync(join(dir, "times.json"), JSON.stringify({ started, times }))
      console.log(`${dir}: ${n} frames`)
    } else throw new Error(`unknown command ${command}`)
  } finally { client.close() }
}

main().catch((error) => { console.error(String(error?.message ?? error)); process.exit(1) })
