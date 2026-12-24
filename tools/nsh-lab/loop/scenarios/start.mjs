import { execFileSync } from "node:child_process"
import { mkdirSync } from "node:fs"
import { join } from "node:path"

const ANSWER = "пауза між повторами"
const REPLY_END = "restored from the saved return address"

const api = async (state, method, path, body, directory = state.project) => {
  const response = await fetch(`http://127.0.0.1:${state.server}/api/session${path}`, {
    method, headers: { "content-type": "application/json", "x-opencode-directory": encodeURIComponent(directory) }, ...(body && { body: JSON.stringify(body) }),
  })
  const text = await response.text()
  if (!response.ok) throw Error(`${method} ${path}: ${response.status} ${text.slice(0, 200)}`)
  return text ? JSON.parse(text).data : undefined
}
const selected = (side) => side.evaluate(`new URLSearchParams(location.search).get("session")`)

export const scenarios = [{
  name: "start at a linked message",
  height: 560,
  setup: async ({ state }) => {
    const messages = await api(state, "GET", `/${state.sessions.main}/message?limit=200&order=asc`)
    const first = messages.find((message) => message.type === "user")
    state.linked = { id: first.id, text: first.text.slice(0, 40) }
  },
  query: ({ state }) => `?session=${state.sessions.main}&message=${state.linked.id}`,
  run: async (side, { state, note, shot, wait }) => {
    await side.waitText(state.linked.text)
    await wait(3000)
    const [row] = await side.find({ contains: state.linked.text })
    note("the linked message is in view", Boolean(row) && row.cy > 0 && row.cy < 280)
    note("the same chat stays open", await selected(side) === state.sessions.main)
    await shot("linked")
  },
}, {
  name: "start in a chat of another folder",
  setup: async ({ state }) => {
    const directory = join(state.project, "..", "elsewhere")
    mkdirSync(directory, { recursive: true })
    execFileSync("git", ["init", "-q"], { cwd: directory })
    const { id } = await api(state, "POST", "", { title: "Elsewhere", location: { directory } }, directory)
    await api(state, "POST", `/${id}/prompt`, { text: "Prompt in another folder" }, directory)
    for (const deadline = Date.now() + 90_000; ;) {
      const messages = await api(state, "GET", `/${id}/message?limit=5&order=desc`, undefined, directory)
      if (messages.some((message) => message.type === "assistant" && message.time.completed)) break
      if (Date.now() > deadline) throw Error("the reply in the other folder never ended")
      await new Promise((done) => setTimeout(done, 500))
    }
    Object.assign(state, { elsewhere: id, elsewhereDirectory: directory })
  },
  query: ({ state }) => `?session=${state.elsewhere}`,
  run: async (side, { state, net, note, shot, wait }) => {
    await side.waitText(REPLY_END)
    const readsGit = async () => (await net.log()).map(([, , url]) => new URL(url, "http://page"))
      .some((url) => url.pathname === "/api/git/status" && url.searchParams.get("directory")?.endsWith("/elsewhere"))
    const deadline = Date.now() + 20_000
    while (!await readsGit() && Date.now() < deadline) await wait(200)
    note("Git is read in the chat's own folder", await readsGit())
    note("the same chat stays open", await selected(side) === state.elsewhere)
    await shot("elsewhere")
  },
}, {
  name: "start behind the sign-in",
  expectedConsole: () => true,
  setup: async ({ net }) => {
    await net.fault({ match: "/auth/session", status: 401, body: { authenticated: false, locked: true } })
    await net.fault({ match: "/api/", status: 401, body: { error: "UI authentication required" } })
  },
  run: async (side, { state, net, note, shot, wait }) => {
    await side.wait({ sel: "input[type=password]" })
    await wait(2500)
    note("nothing of the chat shows", !(await side.text()).includes(ANSWER))
    await shot("locked")
    await net.clear()
    await net.fault({ match: "/auth/session", method: "POST", status: 200, body: { authenticated: true } })
    await side.click({ sel: "input[type=password]" })
    await side.type("secret")
    const [field] = await side.find({ sel: "input[type=password]" })
    await side.click({ x: 871, y: field.cy })
    const answered = await side.waitText(ANSWER).then(() => true, () => false)
    note("the chat opens after signing in", answered)
    note("the same chat stays open", await selected(side) === state.sessions.main)
    await shot("signed in")
  },
}]
