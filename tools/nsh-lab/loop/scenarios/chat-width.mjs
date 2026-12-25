// Settings > Chat > Chat width: the messages, the cards under them and the composer follow the choice.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { join } from "node:path"

const api = async (state, path, body, method = "POST", directory = state.project) => {
  const response = await fetch(`http://127.0.0.1:${state.server}${path}`, {
    method, headers: { "content-type": "application/json", "x-opencode-directory": encodeURIComponent(directory) }, body: JSON.stringify(body),
  })
  const text = await response.text()
  if (!response.ok) throw Error(`${path}: ${response.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text).data : undefined
}
const QUESTION = { questions: [{ header: "Retry policy", question: "Which retry policy should withRetry use?", options: [
  { label: "Exponential backoff", description: "Double the wait after each failure." },
  { label: "Fixed delay", description: "Wait the same time before every retry." },
] }] }
/** A model that asks a question when told to and refuses every other request, so the chat ends with a failure card. */
const testModel = () => new Promise((ready) => {
  const server = createServer(async (request, response) => {
    let body = ""
    for await (const chunk of request) body += chunk
    if (!body.includes("Ask me something") || !JSON.parse(body).tools) {
      response.writeHead(400, { "content-type": "application/json" })
      response.end(JSON.stringify({ error: { message: "This model is switched off for the test.", type: "invalid_request_error" } }))
      return
    }
    const send = (choice) => response.write(`data: ${JSON.stringify({ id: "ask", object: "chat.completion.chunk", choices: [{ index: 0, ...choice }] })}\n\n`)
    response.writeHead(200, { "content-type": "text/event-stream" })
    send({ delta: { role: "assistant", tool_calls: [{ index: 0, id: "call_ask", type: "function", function: { name: "question", arguments: JSON.stringify(QUESTION) } }] } })
    send({ delta: {}, finish_reason: "tool_calls" })
    response.end("data: [DONE]\n\n")
  })
  server.unref()
  server.listen(0, "127.0.0.1", () => ready(server.address().port))
})
const setup = async ({ state }) => {
  const file = join(state.project, "opencode.json")
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), permission: { read: { "*.secret": "ask" } } }))
  writeFileSync(join(state.project, "notes.secret"), "rotate the staging key on Friday\n")
  await api(state, "/api/config/reload")
  state.refused = join(state.project, "refused")
  mkdirSync(state.refused, { recursive: true })
  writeFileSync(join(state.refused, "opencode.json"), JSON.stringify({ provider: { off: {
    npm: "@ai-sdk/openai-compatible", options: { baseURL: `http://127.0.0.1:${await testModel()}/v1`, apiKey: "unused" }, models: { off: { name: "Switched off" } },
  } } }))
  state.refusedChat = (await api(state, "/api/session", { title: "Refused", location: { directory: state.refused }, model: { providerID: "off", id: "off" } }, "POST", state.refused)).id
}
const STARTS = ["Say hello", "Which retry policy", "Exponential backoff", "Opencode failed", "Готово.", "Змінені файли", "Permission required", "Allow once", "Deny"]
const CONTROLS = ["Add attachment", "Send message", "Collapse the permission", "Add a note", "Copy as Markdown", "Copy as JSON", "Scroll to bottom"]
const steps = (side, { note, shot, wait }) => {
  const settings = async () => { for (let i = 0; !(await side.texts()).some(({ text }) => text.trim() === "Chat width"); i++) { if (i > 400) throw Error("no Chat width"); await wait(100) } await wait(500) }
  const choose = async (name) => {
    await settings()
    const title = (await side.texts()).findLast(({ text }) => text.trim() === "Chat width").box
    const option = (await side.texts()).filter(({ text, box }) => text.trim() === name && box.y >= title.y - 20).sort((a, b) => a.box.y - b.box.y)[0]
    if (!option) throw Error(`no ${name}`)
    await side.click({ x: option.box.x + 5, y: option.box.y + 5 }); await wait(600)
    await side.click({ label: "Close settings" }); await wait(1500)
  }
  const measure = async (name) => {
    const texts = await side.texts()
    for (const start of STARTS) {
      const found = texts.filter(({ box }) => box.x > 280).findLast(({ text }) => text.trim().startsWith(start))
      note(`${name}: ${start}`, found ? Math.round(found.box.x) : null)
    }
    const controls = (await side.controls()).filter(({ label, box }) => box.x > 280 && CONTROLS.some((start) => label?.startsWith(start)))
    note(`${name}: controls`, controls.map(({ label, box }) => [label?.slice(0, 24), Math.round(box.x), Math.round(box.w)]))
    await shot(name)
  }
  return { settings, choose, measure }
}
const scenario = (name, chat, run) => ({ name, width: 1900, height: 1000, setup, query: ({ state, sessions }) => `?session=${chat({ state, sessions })}&settings=chat`, run })

export const scenarios = [
  scenario("chat-width", ({ sessions }) => sessions.main, async (side, tools) => {
    const { state, wait } = tools
    const { choose, measure } = steps(side, tools)
    await choose("Wider"); await measure("wider")
    await api(state, `/api/session/${state.sessions.main}/prompt`, { text: "Check permission feedback on a guarded read." })
    await side.waitText("Permission required", { timeoutMs: 30_000 }); await wait(1500)
    await measure("wider asked")
    await side.press(",", ["ctrl"]); await choose("Full"); await measure("full asked")
    await side.press(",", ["ctrl"]); await choose("Default"); await measure("default asked")
  }),
  scenario("failed turn", ({ state }) => state.refusedChat, async (side, tools) => {
    const { state, wait } = tools
    const { choose, measure } = steps(side, tools)
    await choose("Wider")
    await api(state, `/api/session/${state.refusedChat}/prompt`, { text: "Say hello" }, "POST", state.refused)
    await side.waitText("This model is switched off", { timeoutMs: 60_000 }); await wait(2000)
    await measure("wider")
    await side.press(",", ["ctrl"]); await choose("Full"); await measure("full")
    await side.press(",", ["ctrl"]); await choose("Default"); await measure("default")
  }),
  { ...scenario("at 130%", ({ state }) => state.refusedChat, async (side, tools) => {
    const { state, wait } = tools
    const size = { sel: '[aria-label="Font size percentage"]' }
    await side.wait(size, { timeoutMs: 30_000 }); await wait(1500)
    await side.click(size); await wait(200)
    await side.press("a", ["ctrl"]); await side.paste("130"); await wait(1500)
    await side.click({ label: "Close settings" }); await wait(1500)
    await api(state, `/api/session/${state.refusedChat}/prompt`, { text: "Say hello" }, "POST", state.refused)
    await side.waitText("This model is switched off", { timeoutMs: 60_000 }); await wait(2000)
    await steps(side, tools).measure("default at 130%")
  }), query: ({ state }) => `?session=${state.refusedChat}&settings=appearance`, height: 1500 },
  { ...scenario("question in the chat", ({ state }) => state.refusedChat, async (side, tools) => {
    const { state, wait } = tools
    const { settings, choose, measure } = steps(side, tools)
    const press = async (name) => {
      const spot = (await side.texts()).findLast(({ text }) => text.trim() === name)?.box
      if (!spot) throw Error(`no ${name}`)
      await side.click({ x: spot.x + 5, y: spot.y + 5 }); await wait(800)
    }
    await settings(); await press("Composer"); await press("In the chat"); await press("Messages")
    await choose("Wider")
    await api(state, `/api/session/${state.refusedChat}/prompt`, { text: "Ask me something" }, "POST", state.refused)
    await side.waitText("Which retry policy", { timeoutMs: 60_000 }); await wait(2000)
    if ((await side.texts()).some(({ text }) => text.trim() === "Dismiss")) throw Error("the question stands above the composer, not in the chat")
    await measure("wider")
    await side.press(",", ["ctrl"]); await choose("Full"); await measure("full")
    await side.press(",", ["ctrl"]); await choose("Default"); await measure("default")
  }), height: 1500 },
]
