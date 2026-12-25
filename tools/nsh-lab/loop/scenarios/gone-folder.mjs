// A chat whose folder is known to be gone, or stands outside every project, opens read-only with a banner instead of the composer.
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const NODE = "abcdef012345", ROOT = `/nodes/${NODE}/srv/gamma`, LOST = `/nodes/${NODE}/srv/lost-worktree`
const ID = "ses_lostroot000000000000000001", CHILD = "ses_lostchild00000000000000002"
const setup = (kind) => async ({ net, state }) => {
  const read = async (path) => (await fetch(`http://127.0.0.1:${state.server}${path}`)).json()
  const page = await read("/api/session?limit=100&order=desc")
  const model = page.data.find((session) => session.id === state.sessions.main) ?? page.data[0]
  const now = Date.now()
  const projectID = kind === "fallback" ? model.projectID : "gamma-remote"
  const at = (id, title, directory, extra = {}) => ({ ...model, id, title, projectID, metadata: undefined, parentID: undefined, location: { ...model.location, directory },
    time: { created: now - 60_000, updated: now - 30_000 }, ...extra })
  const root = at(ID, "Lost folder chat", LOST), child = at(CHILD, "Lost subchat", LOST, { parentID: ID })
  const settled = kind === "direct" ? [at("ses_settled00000000000000000003", "Settled chat", ROOT)] : []
  const checkout = (directory) => ({ projectId: directory, directory, path: directory.slice(`/nodes/${NODE}`.length), name: "Gamma", hubProjectDirectory: state.project, hubProjectDirectories: [state.project] })
  const node = { id: NODE, name: "Build server", hubName: "Laptop", serverId: "srv_build", state: "complete", reach: "online",
    projects: kind === "none" ? [checkout(ROOT), checkout(`${ROOT}-two`)] : [checkout(ROOT)] }
  const json = (match, body, method = "GET", extra = {}) => net.fault({ match, method, status: 200, body, ...extra })
  await net.fault({ match: "/api/session/" + ID + "/move", method: "POST", delay: 2500, status: 204, body: "" })
  await net.fault({ match: "/api/session/" + CHILD + "/move", method: "POST", status: 204, body: "" })
  await net.fault({ match: `/api/session/${ID}/`, method: "POST", status: 404, body: { _tag: "LocationNotFoundError", message: `Location not found: ${LOST}` } })
  await json("/api/fs/directory-stats", { results: [{ path: LOST, reason: "not-found" }] }, "POST")
  await json("/api/session/active", { data: {} })
  const ready = () => fetch(`http://127.0.0.1:${state.server}/api/plugin`, { headers: { "x-opencode-directory": encodeURIComponent(state.project), "x-opencode-directory-encoding": "uri" } })
  for (let tries = 0; tries < 60 && !(await ready().then((answer) => answer.ok ? answer.json() : { data: [] })).data?.length; tries++) await new Promise((done) => setTimeout(done, 500))
  for (const path of ["/api/plugin", "/api/agent", "/api/provider", "/api/model/default", "/api/model"]) {
    const answer = await fetch(`http://127.0.0.1:${state.server}${path}${path === "/api/model" ? "?types=chat&types=image" : ""}`, { headers: { "x-opencode-directory": encodeURIComponent(state.project), "x-opencode-directory-encoding": "uri" } })
    if (!answer.ok) throw Error(`${path}: ${answer.status}`)
    await json(path, await answer.json())
  }
  await json(`/api/session/${ID}/message`, { data: [], cursor: {} })
  await json(`/api/session/${ID}`, { data: root })
  await json(`/api/session/${CHILD}`, { data: child })
  await json(`parentID=${ID}`, { data: [child], cursor: {} })
  await json("archived=true", { data: [], cursor: {} })
  await json("/api/session?", { data: [root, child, ...settled, ...page.data], cursor: {}, nodes: [node] })
}
const local = (kind) => async ({ net, state }) => {
  const directory = kind === "outside" ? mkdtempSync(join(tmpdir(), "outside-")) : join(state.project, "lost-folder")
  mkdirSync(directory, { recursive: true })
  if (kind === "outside") execFileSync("git", ["init", "-q"], { cwd: directory })
  const answer = await fetch(`http://127.0.0.1:${state.server}/api/session`, {
    method: "POST", headers: { "content-type": "application/json", "x-opencode-directory": encodeURIComponent(directory) }, body: JSON.stringify({ title: "Lost local chat", location: { directory } }),
  })
  if (!answer.ok) throw Error(`session: ${answer.status} ${(await answer.text()).slice(0, 200)}`)
  state.lostChat = (await answer.json()).data.id
  if (kind === "outside") return
  rmSync(directory, { recursive: true })
  const queue = { sessionId: state.lostChat, directory, items: [{ id: "queued-1", content: "Run the tests again", text: "Run the tests again", attachments: [], sendConfig: { providerID: "opencode", modelID: "test" }, createdAt: Date.now() }], sendingId: null }
  await net.fault({ match: "/api/message-queue", method: "GET", status: 200, body: { revision: 5, sessions: [queue] } })
}
const LINE = /read-only|no longer exists|Move|Run the tests again|^(Edit|Send)$/
// The folder's name and the sentence are one text; NSH reports each of its lines on its own.
const look = async (side) => {
  const found = (await side.texts()).filter(({ text, box }) => LINE.test(text) && box.y > 400).map(({ text, box }) => [text.trim(), Math.round(box.x), Math.round(box.y)])
  const tail = found.findIndex(([text]) => /^opens read-only/.test(text))
  if (tail > 0) found[tail - 1][0] += ` ${found.splice(tail, 1)[0][0]}`
  return found
}
// Both apps ask OpenCode about the missing folder and log its refusals.
const expectedConsole = (message) => /^(\[[\w-]+\]|Failed to )/i.test(message)
const COMPOSER = { label: "Send message" }
export const scenarios = [
  ...["gone", "outside"].map((kind) => ({ name: `local ${kind}`, expectedConsole, setup: local(kind), query: ({ state }) => `?session=${state.lostChat}`, run: async (side, { note, shot, wait }) => {
    await side.waitText("Lost local chat", { timeoutMs: 40_000 }); await wait(6000)
    note("banner", await look(side)); note("composer", (await side.find(COMPOSER)).length); await shot("open")
    if (kind === "outside") return
    note("remove", (await side.find({ label: "Remove from queue" })).length)
    await side.click({ text: "Move session" }); await wait(1500); note("dialog", (await side.texts()).some(({ text }) => /^Move session/.test(text.trim()))); await shot("dialog")
  } })),
  { name: "machine", expectedConsole, setup: setup("fallback"), query: () => `?session=${ID}`, run: async (side, { note, shot, net, wait }) => {
    await side.waitText("Lost folder chat", { timeoutMs: 40_000 }); await wait(6000)
    note("banner", await look(side)); note("composer", (await side.find(COMPOSER)).length); await shot("open")
    await side.click({ text: "Move to the main checkout" }); await wait(900); await shot("moving")
    await side.waitText("Session moved", { timeoutMs: 20_000 }); await wait(500); await shot("moved")
    note("moves", (await net.log()).filter(([, , url]) => /\/move$/.test(url)).map(([, method, url]) => `${method} ${url}`))
  } },
]
