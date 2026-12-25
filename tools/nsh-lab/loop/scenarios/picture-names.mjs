import { createServer } from "node:http"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { crc32, deflateSync } from "node:zlib"

const LONG = "architecture deployment and network overview of every service in the second region with its replicas"
const REPLY = [
  "![](https://example.test/plan.png)",
  `![](https://example.test/${encodeURIComponent(LONG)}.png)`,
  "Before the picture ![](https://example.test/inline.png) and after it.",
  "![](https://example.test/%D9%85%D8%AE%D8%B7%D8%B7.png)",
  "![](missing-picture.png)",
  "![Red square](red.png)",
  "![First](green.png) ![Second](blue.png)",
  "![](https://example.test/one.png) ![](https://example.test/two.png)",
  "The last line.",
].join("\n\n")
const pause = (ms) => new Promise((done) => setTimeout(done, ms))

const block = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4)
  return out
}
const png = (width, height, color) => {
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2
  const line = Buffer.concat([Buffer.from([0]), ...Array(width).fill(Buffer.from(color))])
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), block("IHDR", head), block("IDAT", deflateSync(Buffer.concat(Array(height).fill(line)))), block("IEND", Buffer.alloc(0))])
}
let port
const model = async () => {
  if (port) return port
  const server = createServer((request, response) => {
    request.resume()
    const chunk = (delta, finish = null) => `data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "pictures", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`
    response.writeHead(200, { "content-type": "text/event-stream" })
    response.end(`${chunk({ role: "assistant", content: REPLY })}${chunk({}, "stop")}data: [DONE]\n\n`)
  })
  await new Promise((done) => server.listen(0, "127.0.0.1", done))
  server.unref()
  port = server.address().port
  return port
}
const api = async (state, method, path, body) => {
  const response = await fetch(`http://127.0.0.1:${state.server}/api/session${path}`, {
    method, headers: { "content-type": "application/json", "x-opencode-directory": encodeURIComponent(state.project) }, ...(body && { body: JSON.stringify(body) }),
  })
  const text = await response.text()
  if (!response.ok) throw Error(`${method} ${path}: ${response.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text).data : undefined
}

const show = (name, width, options = {}) => ({
  name, width, ...options,
  setup: async ({ state }) => {
    const file = join(state.project, "opencode.json"), config = JSON.parse(readFileSync(file, "utf8"))
    config.provider.pictures = { npm: "@ai-sdk/openai-compatible", name: "Pictures", options: { baseURL: `http://127.0.0.1:${await model()}/v1`, apiKey: "unused" }, models: { pictures: { name: "Pictures" } } }
    writeFileSync(file, JSON.stringify(config))
    writeFileSync(join(state.project, "red.png"), png(640, 320, [200, 60, 60]))
    writeFileSync(join(state.project, "green.png"), png(300, 200, [60, 160, 80]))
    writeFileSync(join(state.project, "blue.png"), png(200, 300, [60, 90, 200]))
    for (let i = 0; ; i++) {
      const known = await (await fetch(`http://127.0.0.1:${state.server}/api/model`, { headers: { "x-opencode-directory": encodeURIComponent(state.project) } })).json()
      if (known.data?.some(({ id }) => id === "pictures")) break
      if (i > 60) throw Error("no model"); await pause(500)
    }
    state.names = (await api(state, "POST", "", { title: "Picture names", location: { directory: state.project }, model: { providerID: "pictures", id: "pictures" } })).id
    await api(state, "POST", `/${state.names}/prompt`, { text: "Show the pictures." })
    for (let i = 0; !JSON.stringify(await api(state, "GET", `/${state.names}/message`)).includes("The last line."); i++) { if (i > 100) throw Error("no reply"); await pause(200) }
  },
  query: ({ state }) => `?session=${state.names}`,
  run: async (side, { note, shot, wait }) => {
    for (let i = 0; !(await side.find({ label: "blue.png" }))[0]?.w; i++) { if (i > 40) break; await wait(500) }
    await wait(2000)
    const lines = width < 800 ? [] : (await side.texts()).filter(({ text }) => /^\w[^.]*\.png|Before the|and after|The last|line\./.test(text ?? "")).toSorted((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)
    for (const { text, box } of lines) note(text.trim().slice(0, 24), [box.x, box.y, box.w, box.h].map((value) => Math.round(value)))
    for (const name of ["red.png", "green.png", "blue.png"]) {
      const [found] = await side.find({ label: name })
      note(`picture ${name}`, found && [found.x, found.y, found.w].map((value) => Math.round(value)))
    }
    await shot("names")
    await side.click({ label: "green.png" }); await wait(1500)
    note("viewer", await side.count({ role: "dialog" }))
    await shot("viewer")
  },
})
export const scenarios = [show("wide", 1454), show("phone", 390, { height: 844, touch: true })]
