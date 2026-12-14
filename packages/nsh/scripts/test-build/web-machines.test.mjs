import assert from "node:assert/strict"
import { createHash, randomUUID } from "node:crypto"
import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { extname, join, resolve } from "node:path"
import { Page } from "../../../../scripts/design/shots.mjs"
import { launchChrome, reservePort, resolveChrome, resolveProfileDir, wait } from "../../../../scripts/perf/cdp.mjs"

const [site, probe] = process.argv.slice(2)
if (!site || !probe) throw new Error("Usage: node web-machines.test.mjs <packaged web site> <probe bundle.js>")
const html = await readFile(join(site, "index.html"), "utf8")
const probeCode = await readFile(probe)
const configTag = /(<script type="application\/json" id="nsh-app">)([^<]+)(<\/script>)/
const config = JSON.parse(html.match(configTag)?.[2] ?? "null")
assert.ok(config?.code && config?.wasm, "Expected a packaged NSH web player")
const wasmSHA256 = createHash("sha256").update(await readFile(join(site, config.wasm))).digest("hex")

const id = "0123456789ab"
const token = `machines-fixture-${randomUUID()}`
const globals = []
const heads = []
const wrongHub = []
const badRequests = []
let eventStream
let deliveredWasm = false
const answer = (response, status, body) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body))
const marks = (response, name) => answer(response, 200, { nodes: [{ id, name, reach: "online", state: "complete", projects: [] }] })
const event = (payload) => `data: ${JSON.stringify(payload)}\n\n`
const nodeEvent = (state) => event({ type: "openchamber:node-stream", properties: { nodeId: id, state } })
const mime = { ".bin": "application/octet-stream", ".css": "text/css", ".js": "text/javascript", ".wasm": "application/wasm" }
const server = createServer(async (request, response) => {
  const url = new URL(request.url, origin)
  const path = url.pathname
  if (path.startsWith("/other/")) {
    wrongHub.push(path)
    return answer(response, 500, {})
  }
  if (path.startsWith("/hub/")) {
    if (request.headers.authorization !== `Bearer ${token}`) {
      badRequests.push(path)
      return answer(response, 401, {})
    }
    if (path === "/hub/api/event") {
      eventStream = response.writeHead(200, { "content-type": "text/event-stream" })
      eventStream.write(event({ type: "server.connected", properties: {} }))
      return
    }
    if (path === "/hub/api/session") {
      if (url.searchParams.has("archived")) return answer(response, 200, [])
      const isGlobal = url.search === "?parentID=null&order=desc&limit=500"
      const isHead = url.search === "?parentID=null&order=desc&limit=100"
      const head = request.headers["x-openchamber-machine-head"]
      if (request.method === "GET" && isGlobal && head === undefined) {
        globals.push(response)
        return
      }
      if (request.method === "GET" && isHead && head === id) {
        heads.push(response)
        return marks(response, "Head")
      }
      badRequests.push(path + url.search)
      return answer(response, 400, {})
    }
    return answer(response, 200, {})
  }
  if (path === "/") {
    // Use the package's own player, manifest and WASM. Replace only the JS
    // entry, so the probe can drive the real exports without a shipping hook.
    const params = JSON.stringify({ base: `${origin}/hub`, other: `${origin}/other`, token })
    const page = html.replace(configTag, (_, open, _value, close) => `${open}${JSON.stringify({ ...config, code: "machines-probe.js", entryChunks: [] })}${close}`)
      .replace("</body>", `<script type="application/json" id="nsh-params">${params}</script></body>`)
    return response.writeHead(200, { "content-type": "text/html" }).end(page)
  }
  if (path === "/machines-probe.js") return response.writeHead(200, { "content-type": "text/javascript" }).end(probeCode)
  const asset = resolve(site, `.${path}`)
  if (!asset.startsWith(`${resolve(site)}/`)) return response.writeHead(404).end()
  try {
    const data = await readFile(asset)
    if (path === `/${config.wasm}`) deliveredWasm = true
    response.writeHead(200, { "content-type": mime[extname(asset)] ?? "application/octet-stream" }).end(data)
  } catch {
    response.writeHead(404).end()
  }
})
await new Promise((ready) => server.listen(0, "127.0.0.1", ready))
const origin = `http://127.0.0.1:${server.address().port}`

function probeElement(id, operation) {
  function find(root) {
    for (const element of root.querySelectorAll("*")) {
      if (element.id === id || element.getAttribute("data-testid") === id) {
        if (operation === "text") return element.textContent.trim()
        const rect = element.getBoundingClientRect()
        if (rect.width > 0 && rect.height > 0) return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
      }
      const found = element.shadowRoot && find(element.shadowRoot)
      if (found != null) return found
    }
    return null
  }
  return find(document)
}

let chrome
let page
const errors = []
const expression = (id, operation = "text") => `(${probeElement})(${JSON.stringify(id)}, ${JSON.stringify(operation)})`
const read = (id) => page.evaluate(expression(id))
const expectText = (id, text) => page.waitFor(`${expression(id)} === ${JSON.stringify(text)}`, { what: `${id} to be ${text}` })
const click = async (id) => {
  const point = await page.waitFor(expression(id, "point"), { what: id })
  await page.mouse("mousePressed", point, { button: "left", buttons: 1, clickCount: 1 })
  await page.mouse("mouseReleased", point, { button: "left", clickCount: 1 })
}
const requestNumber = async (number) => {
  const deadline = Date.now() + 20_000
  while (globals.length < number && Date.now() < deadline) {
    if (errors.length) throw new Error(errors.join("\n"))
    await wait(20)
  }
  assert.equal(globals.length, number, `global machine request ${number}`)
  return globals[number - 1]
}

const nextTick = async (after) => Number(await page.waitFor(`(() => {
  const [promise, tick] = (${expression("refresh")}).split(":");
  return promise === "true" && Number(tick) > ${after} && Number(tick);
})()`, { what: "refresh Promise resolving to a new tick before the HTTP answer" }))
const overflow = async (previous) => {
  eventStream.write(nodeEvent("disconnected").repeat(65))
  await page.waitFor(`Number((${expression("range")}).split(":")[0]) > ${previous + 1}`, { what: "the real feed to roll past the held sequence" })
}
const holdAndOverflow = async () => {
  await click("hold")
  await overflow(Number(await page.waitFor(`Number(${expression("held")})`)))
}

try {
  const port = await reservePort()
  const profile = resolveProfileDir(undefined, "nsh-machines")
  chrome = launchChrome({ chrome: resolveChrome(process.env.CHROME_BINARY), profileDir: profile.dir, port, headless: true })
  profile.removeAfter(chrome)
  page = await Page.open(port)
  page.client.on("Runtime.exceptionThrown", ({ exceptionDetails }) => errors.push(exceptionDetails.exception?.description ?? exceptionDetails.text))
  // No sync XHR may handle the machine paths; a separate legacy bootstrap
  // request with archived=false is outside this assertion.
  await page.client.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
    const open = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, address, async, ...rest) {
      const url = new URL(address, location.href);
      if (async === false && url.pathname === "/hub/api/session" && !url.searchParams.has("archived")) {
        throw new Error("Machine request used synchronous XHR");
      }
      return open.call(this, method, address, async, ...rest);
    };
  })()` })
  await page.navigate(origin)
  await expectText("disconnected", "true:0")
  assert.equal(globals.length, 0)
  assert.ok(deliveredWasm)
  console.log(`PASS packaged WASM ${wasmSHA256}; disconnected refresh Promise resolves zero`)

  await click("connect")
  const initial = await requestNumber(1)
  assert.equal(await read("refresh"), "false:0", "browser stays responsive with the network answer held")
  marks(initial, "Initial")
  await expectText("nodes", "Initial")
  console.log("PASS asynchronous browser global GET with hub authorization")

  await holdAndOverflow()
  await expectText("nodes", "Initial")
  await click("resume")
  const missed = await requestNumber(2)
  const missedTick = await nextTick(0)
  console.log(`PASS missed real feed after 65 SSE updates; refresh returned tick ${missedTick}`)

  await click("away")
  await expectText("runtime", "other")
  marks(missed, "Stale")
  await expectText("settled", String(missedTick))
  assert.equal(await read("nodes"), "Initial", "the old hub response must not apply to the other runtime")
  assert.equal(globals.length, 2)
  assert.deepEqual(wrongHub, [])

  await click("back")
  const current = await requestNumber(3)
  const currentTick = await nextTick(missedTick)
  assert.equal(await read("nodes"), "Initial", "switch-back must wait for its own full read")
  marks(current, "Recovered")
  await expectText("nodes", "Recovered")
  assert.deepEqual(wrongHub, [])
  console.log("PASS switch away rejects the in-flight result; switch back requests and applies a newer snapshot")

  await holdAndOverflow()
  await click("resume")
  const evicted = await requestNumber(4)
  const evictedTick = await nextTick(currentTick)
  await click("hold")
  const held = Number(await page.waitFor(`Number(${expression("held")})`))
  marks(evicted, "Evicted")
  await expectText("settled", String(evictedTick))
  await overflow(held + 1) // Exclude the full response at held + 1 as well.
  await click("resume")
  marks(await requestNumber(5), "After eviction")
  await expectText("nodes", "After eviction")
  console.log("PASS the real 64-entry ring evicts an awaited full read and refresh recovers it")

  eventStream.write(nodeEvent("list"))
  await expectText("nodes", "Head")
  assert.equal(heads.length, 1)
  assert.deepEqual(badRequests, [])
  assert.deepEqual(errors, [])
  console.log("PASS asynchronous browser head GET with machine header and hub authorization")
  console.log("VERDICT PASS")
} catch (error) {
  if (page) console.error("Player status:", await page.evaluate("document.getElementById('status')?.textContent").catch(() => null), errors)
  throw error
} finally {
  page?.client.close()
  chrome?.kill()
  server.closeAllConnections()
  server.close()
}
