// A Shell row whose command has more than 32 coloured pieces: opened while it runs, after it ended and after a reload.
import { mkdirSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { join } from "node:path"
import { execFileSync } from "node:child_process"

const COMMAND = `${Array.from({ length: 24 }, (_, i) => `echo "row ${i}"`).join("; ")}; sleep 12`
const ASK = "Run the long command."

/** A model that runs COMMAND once and then answers. */
const model = () => new Promise((ready) => {
  const server = createServer(async (request, response) => {
    let body = ""
    for await (const chunk of request) body += chunk
    const { messages = [], tools } = JSON.parse(body || "{}")
    const ran = messages.some(({ role }) => role === "tool")
    const delta = !tools || ran ? { content: "The rows are printed." }
      : { tool_calls: [{ index: 0, id: "call_long", type: "function", function: { name: "shell", arguments: JSON.stringify({ command: COMMAND }) } }] }
    const send = (choice) => response.write(`data: ${JSON.stringify({ id: "long", object: "chat.completion.chunk", choices: [{ index: 0, ...choice }] })}\n\n`)
    response.writeHead(200, { "content-type": "text/event-stream" })
    send({ delta: { role: "assistant", ...delta } })
    send({ delta: {}, finish_reason: delta.tool_calls ? "tool_calls" : "stop" })
    response.end("data: [DONE]\n\n")
  })
  server.unref()
  server.listen(0, "127.0.0.1", () => ready(server.address().port))
})

const api = async (state, path, body) => {
  const response = await fetch(`http://127.0.0.1:${state.server}/api/session${path}`, {
    method: "POST", headers: { "content-type": "application/json", "x-opencode-directory": encodeURIComponent(state.longProject) }, body: JSON.stringify(body),
  })
  const text = await response.text()
  if (!response.ok) throw Error(`${path}: ${response.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text).data : undefined
}

export const scenarios = [{
  name: "shell-long-command",
  setup: async ({ state }) => {
    state.longProject = join(state.project, "long-command")
    mkdirSync(state.longProject, { recursive: true })
    writeFileSync(join(state.longProject, "opencode.json"), JSON.stringify({ provider: { long: {
      npm: "@ai-sdk/openai-compatible", options: { baseURL: `http://127.0.0.1:${await model()}/v1`, apiKey: "unused" }, models: { long: { name: "Long command" } },
    } } }))
    execFileSync("git", ["init", "-q"], { cwd: state.longProject })
    state.longChat = (await api(state, "", { title: "Long command", location: { directory: state.longProject }, model: { providerID: "long", id: "long" } })).id
  },
  query: ({ state }) => `?session=${state.longChat}`,
  run: async (side, { state, note, wait, shot }) => {
    const rows = async (start) => (await side.texts()).filter(({ text, box }) => box.x > 280 && box.y > 60 && text?.trim().startsWith(start))
    const press = async (start) => {
      const spot = (await rows(start)).at(-1)
      if (!spot) throw Error(`no ${start}`)
      await side.click({ x: spot.box.x + 8, y: spot.box.y + 6 })
      await wait(700)
    }
    const open = async (label) => {
      for (let i = 0; !(await rows("Shell")).length && !(await rows("Ran 1 command")).length; i++) {
        if (i > 50) throw Error(`${label}: no command in the chat`)
        await wait(100)
      }
      if (!(await rows("Shell")).length) await press("Ran 1 command")
      note(`${label}: Shell rows`, (await rows("Shell")).length)
      const shown = () => side.count({ contains: 'echo "row 23"' })
      const before = await shown()
      await press("Shell")
      note(`${label}: command opened`, await shown() > before)
      await shot(label)
    }
    await wait(2500)
    await api(state, `/${state.longChat}/prompt`, { text: ASK })
    await wait(2500)
    await open("running")
    await side.waitText("The rows are printed.", { timeoutMs: 20_000 })
    await wait(1000)
    await shot("ended")
    await side.evaluate("location.reload()")
    await wait(3000)
    await side.waitText("The rows are printed.", { timeoutMs: 20_000 })
    await open("reloaded")
  },
}]
