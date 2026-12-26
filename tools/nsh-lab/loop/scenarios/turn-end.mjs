import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { join } from "node:path"
const pause = (ms) => new Promise((done) => setTimeout(done, ms))
const ASK = "Print the verify banner in the shell.", HOLD = "Run the long verify watcher in the shell.", STEPS = "agent-20tools-wait3000ms-300cps"

const api = async (state, method, path, body) => {
  const response = await fetch(`http://127.0.0.1:${state.server}/api/session${path}`, {
    method, headers: { "content-type": "application/json", "x-opencode-directory": encodeURIComponent(state.project) },
    ...(body && { body: JSON.stringify(body) }),
  })
  const text = await response.text()
  if (!response.ok) throw Error(`${method} ${path}: ${response.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text).data : undefined
}
const messages = async (state) => (await api(state, "GET", `/${state.turn}/message?limit=200`)).toSorted((a, b) => (a.id < b.id ? -1 : 1))
const model = (state, providerID, id) => api(state, "POST", `/${state.turn}/model`, { model: { providerID, id } })
const working = async (state) => state.turn in await api(state, "GET", "/active")
const ended = async (state) => { for (let i = 0; await working(state); i++) { if (i > 200) throw Error("the turn goes on"); await pause(150) } }
const send = async (state, text) => {
  const ends = async () => (await messages(state)).filter(({ type }) => type === "idle").length
  const before = await ends()
  await api(state, "POST", `/${state.turn}/prompt`, { text })
  for (let i = 0; await ends() === before; i++) { if (i > 200) throw Error(`No end of: ${text}`); await pause(150) }
  await ended(state)
}
const setup = async ({ state }, inSlow = false) => {
  const { fixtureCommand } = await import(join(process.env.LOOP_REPO, "scripts/perf/shell-command.mjs"))
  const slow = join(state.project, "slow")
  fixtureCommand({ output: "verify-watcher-12\n", hold: true }, state.project)
  fixtureCommand({ output: "verify-watcher-12\n", hold: true }, slow)
  mkdirSync(slow, { recursive: true })
  const { provider } = JSON.parse(readFileSync(join(state.project, "opencode.json"), "utf8"))
  writeFileSync(join(slow, "opencode.json"), JSON.stringify({ provider: { slow: { ...provider.anthropic, name: "Slow", models: { [STEPS]: { name: "Slow steps", tool_call: true } } } } }))
  state.turn = (await api(state, "POST", "", { title: "Turn end", location: { directory: inSlow ? slow : state.project }, model: { providerID: "anthropic", id: "claude-sonnet-5-5" } })).id
  await send(state, ASK)
}
const GUARDED = "Check permission feedback on a guarded read."
const allowAsking = async ({ state }) => {
  const file = join(state.project, "opencode.json")
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), permission: { read: { "*.secret": "ask" } } }))
  writeFileSync(join(state.project, "notes.secret"), "hush\n")
  const reloaded = await fetch(`http://127.0.0.1:${state.server}/api/config/reload`, { method: "POST" })
  if (!reloaded.ok) throw Error(`config reload: ${reloaded.status}`)
  await setup({ state })
}
const heldRead = async ({ state }) => {
  const frame = (delta) => `data: ${JSON.stringify({ id: "held", object: "chat.completion.chunk", created: 0, model: STEPS, choices: [{ index: 0, delta, finish_reason: null }] })}\n\n`
  const provider = createServer((request, response) => {
    request.resume()
    response.writeHead(200, { "content-type": "text/event-stream" })
    response.write(frame({ role: "assistant", content: "Reading the notes." }))
    response.write(frame({ tool_calls: [{ index: 0, id: "call_held", type: "function", function: { name: "read", arguments: '{"path":' } }] }))
  })
  await new Promise((done) => provider.listen(0, "127.0.0.1", done))
  provider.unref()
  await setup({ state }, true)
  const file = join(state.project, "slow", "opencode.json")
  const config = JSON.parse(readFileSync(file, "utf8"))
  config.provider.slow.options = { ...config.provider.slow.options, baseURL: `http://127.0.0.1:${provider.address().port}/v1` }
  writeFileSync(file, JSON.stringify(config))
  const reloaded = await fetch(`http://127.0.0.1:${state.server}/api/config/reload`, { method: "POST", headers: { "x-opencode-directory": encodeURIComponent(join(state.project, "slow")) } })
  if (!reloaded.ok) throw Error(`config reload: ${reloaded.status}`)
}
const query = ({ state }) => `?session=${state.turn}`
const below = async (side, from) => {
  const lines = (await side.texts()).filter(({ box, text }) => box.x > 280 && text?.trim()).toSorted((a, b) => a.box.y - b.box.y)
  const start = lines.findLastIndex(({ text }) => text.includes(from))
  return lines.slice(start).map(({ text }) => text.trim()).filter((text) => !/^(\/|default|Default)$|^Plan, build, or ask.*|(?<!^Working)…$|^\.git\/verify-commands\/|^\d+(\.\d+)?s$/.test(text))
}
const statuses = async (side, ms, wait) => {
  const said = []
  for (let left = ms; left > 0; left -= 300) {
    const text = (await side.texts()).filter(({ box, text }) => box.x > 280 && box.x < 1090 && /^(Claude|Slow).* is [a-z]+/.test(text ?? "")).at(-1)?.text.trim()
    if (text && !said.includes(text)) said.push(text)
    await wait(300)
  }
  return said.toSorted()
}
const realTime = (side) => side.evaluate(`(() => { const from = ${Date.now()} - performance.now(); Date.now = () => from + performance.now() })()`)
const NOTICE = ["OpenCode stopped this reply", "OpenCode interrupted this reply", "OpenCode did not start a reply"]

// Either app may ask for the git status of the seeded chat's folder before the server has made it.
const expectedConsole = (message) => /^Failed to fetch git status: GitRepositoryUnreadableError: fatal: cannot change to '[^']*\/oc-data\/chats\/[^']*': No such file or directory/.test(message)
export const scenarios = [
  { name: "turn-failed", setup, query,
    run: async (side, { state, note, shot, wait }) => {
      await side.waitText(ASK); await wait(1000); await realTime(side)
      await model(state, "perf", "no-such-model")
      await send(state, "This turn cannot start.")
      await side.waitText(NOTICE[0]); await wait(1000)
      note("failed live", await below(side, "This turn cannot start.")); await shot("failed-live")
      note("last end", (({ type, outcome, error }) => ({ type, outcome, error: error?.type }))((await messages(state)).at(-1)))
      await side.open(state, query({ state })); await side.waitText(NOTICE[0]); await wait(3000)
      note("failed after a reload", await below(side, "This turn cannot start.")); await shot("failed-reloaded")
      await model(state, "anthropic", "claude-sonnet-5-5")
      await send(state, ASK); await wait(2000)
      note("notice after a good turn", (await side.texts()).filter(({ text }) => NOTICE.some((words) => text?.includes(words))).length)
      await shot("good-again")
    } },
  { name: "turn-status", setup, query,
    run: async (side, { state, note, shot, wait }) => {
      await side.waitText(ASK); await wait(1000)
      await api(state, "POST", `/${state.turn}/prompt`, { text: HOLD })
      await side.waitText("Starting the watcher."); await wait(2000); note("status while a command runs", await statuses(side, 5000, wait))
      if (!await working(state)) throw Error("the command did not hold the turn")
      note("while a command runs", await below(side, HOLD)); await shot("command")
      await api(state, "POST", `/${state.turn}/interrupt`, {})
      await ended(state); await wait(2000)
      note("after a stop", await below(side, HOLD)); await shot("stopped")
      await side.open(state, query({ state })); await side.waitText(HOLD); await wait(6000)
      note("after a stop and a reload", await below(side, HOLD)); await shot("stopped-reloaded")
    } },
  { name: "turn-read", setup: heldRead, query,
    run: async (side, { state, note, shot, wait }) => {
      await side.waitText(ASK); await wait(1000)
      await model(state, "slow", STEPS)
      await api(state, "POST", `/${state.turn}/prompt`, { text: "Read the notes." })
      await side.waitText("Read File"); await wait(1500)
      note("status while a file is read", await statuses(side, 3000, wait)); await shot("read")
      if (!await working(state)) throw Error("the read did not hold the turn")
      await api(state, "POST", `/${state.turn}/interrupt`, {})
      await ended(state)
    } },
  { name: "turn-permission", setup: allowAsking, query,
    run: async (side, { state, note, shot, wait }) => {
      await side.waitText(ASK); await wait(1000)
      await api(state, "POST", `/${state.turn}/prompt`, { text: GUARDED })
      await side.waitText("Permission required"); await wait(2500)
      if (!await working(state)) throw Error("no permission held the turn")
      note("status while a permission waits", await statuses(side, 3000, wait))
      note("says it waits for permission", (await side.texts()).some(({ text }) => /waiting for permission/i.test(text ?? ""))); await shot("permission")
      await api(state, "POST", `/${state.turn}/interrupt`, {})
      await ended(state)
    } },
  { name: "turn-steps", setup: ({ state }) => setup({ state }, true), query,
    run: async (side, { state, note, shot, wait }) => {
      await side.waitText(ASK); await wait(1000)
      await model(state, "slow", STEPS)
      await api(state, "POST", `/${state.turn}/prompt`, { text: "Look around the project." })
      await side.waitText("Look around the project.")
      for (let i = 0; (await messages(state)).at(-1).type !== "assistant"; i++) { if (i > 100) throw Error("no first step"); await pause(150) }
      await wait(1500)
      const stops = []
      for (let i = 0; i < 24; i++) {
        stops.push((await side.controls()).some(({ label, disabled }) => !disabled && /^Stop/.test(label ?? "")))
        await wait(400)
      }
      if (!await working(state)) throw Error(`the slow turn ended: ${JSON.stringify((await messages(state)).at(-1))}`)
      note("status between steps", await statuses(side, 9000, wait))
      note("can be stopped at every moment", stops.every(Boolean)); await shot("between-steps")
      await api(state, "POST", `/${state.turn}/interrupt`, {})
      await ended(state); await wait(1500)
      note("can be stopped after it ended", (await side.controls()).some(({ label, disabled }) => !disabled && /^Stop/.test(label ?? "")))
      await shot("steps-stopped")
    } },
  ...["dark", "light"].map((theme) => ({ name: `turn-command-${theme}`, theme, query,
    setup,
    run: async (side, { state, note, shot, wait }) => {
      const lines = async () => (await below(side, HOLD)).filter((text) => /^(Working|Worked|Ran |Shell|Starting the watcher|The watcher ended|Thinking|Claude Sonnet 5\.5 is )/.test(text))
      await side.waitText(ASK); await wait(1500)
      const commands = join(state.project, ".git/verify-commands")
      for (const name of readdirSync(commands)) {
        const source = readFileSync(join(commands, name), "utf8")
        if (source.includes("verify-watcher-12")) writeFileSync(join(commands, name), source.replace("setInterval(() => {}, 1000)", "setTimeout(() => {}, 12000)"))
      }
      await api(state, "POST", `/${state.turn}/prompt`, { text: HOLD })
      await side.waitText("Starting the watcher."); await wait(4000)
      const during = await lines()
      if (!await working(state)) throw Error("the command did not hold the turn")
      note("heading and status while the command runs", during); await shot("command-runs")
      await ended(state); await side.waitText("The watcher ended."); await wait(2500)
      note("heading and status after it ended", await lines()); await shot("command-ended")
      // The page's clock stands hours behind the server's here.
      note("footers with a time", (await side.texts()).filter(({ box, text }) => box.x > 280 && box.x < 1090 && /^\d+(\.\d+)?s$/.test(text?.trim() ?? "")).length)
    } })),
].map((scenario) => ({ expectedConsole, ...scenario }))
