// The Project section of Work status names the machine a chat runs on, the repository found inside its folder, and its branch's pull request with checks.
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setup as branchChats } from "./reference-tints.mjs"

const NODE = "abcdef012345", PLACE = `/nodes/${NODE}/srv/gamma`, ID = "ses_faraway000000000000000001"
const TITLE = "Far away chat"

const machine = async ({ net, state }) => {
  const read = async (path) => (await fetch(`http://127.0.0.1:${state.server}${path}`)).json()
  const page = await read("/api/session?limit=100&order=desc")
  const model = page.data.find((session) => session.id === state.sessions.main) ?? page.data[0], now = Date.now()
  const far = { ...model, id: ID, title: TITLE, metadata: undefined, parentID: undefined, location: { ...model.location, directory: PLACE }, time: { created: now - 60_000, updated: now - 30_000 } }
  const node = { id: NODE, name: "Build server", hubName: "Laptop", serverId: "srv_build", state: "complete", reach: "online",
    projects: [{ projectId: PLACE, directory: PLACE, path: "/srv/gamma", name: "Gamma", hubProjectDirectory: state.project, hubProjectDirectories: [state.project] }] }
  const json = (match, body, method = "GET") => net.fault({ match, method, status: 200, body })
  await json("/api/fs/directory-stats", { results: [{ path: PLACE, isDirectory: true }] }, "POST")
  await json(`/api/session/${ID}/message`, { data: [], cursor: {} })
  await json(`/api/session/${ID}`, { data: far })
  await json("archived=true", { data: [], cursor: {} })
  await json("/api/session?", { data: [far, ...page.data], cursor: {}, nodes: [node] })
}

const nested = async ({ state }) => {
  const holder = mkdtempSync(join(tmpdir(), "holder-")), inner = join(holder, "inner")
  mkdirSync(inner)
  const git = (...args) => execFileSync("git", ["-C", inner, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { stdio: "pipe" })
  git("init", "-q", "-b", "inside")
  writeFileSync(join(inner, "a.txt"), "one\n")
  git("add", "."); git("commit", "-qm", "one")
  writeFileSync(join(inner, "a.txt"), "one\ntwo\n")
  const made = await fetch(`http://127.0.0.1:${state.server}/api/session`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: TITLE, location: { directory: holder } }),
  })
  if (!made.ok) throw Error(`session: ${made.status} ${(await made.text()).slice(0, 200)}`)
  state.placeChat = (await made.json()).data.id
}

const section = async (side) => {
  const all = (await side.texts()).filter(({ text }) => text.trim())
  const head = all.find(({ text, box }) => text.trim() === "Project" && box.x > 900)
  if (!head) return null
  const next = all.filter(({ text, box }) => /^(Usage|Context sources|Turn stats|Session|MCP)$/.test(text.trim()) && Math.abs(box.x - head.box.x) < 4 && box.y > head.box.y).map(({ box }) => box.y)
  const end = Math.min(...next, Infinity)
  // React splits a count such as +1 into two texts and NSH does not, so a line is its left text and the rest joined.
  const lines = []
  for (const { text, box } of all.filter(({ box }) => box.x >= head.box.x - 4 && box.y >= head.box.y - 4 && box.y < end - 4).sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)) {
    const y = Math.round(box.y - head.box.y), line = lines.find((at) => Math.abs(at.y - y) < 5), part = text.trim().replace(/holder-\w+/, "holder-X")
    if (line) line.right += part
    else lines.push({ y, left: part, right: "" })
  }
  return lines.map(({ y, left, right }) => [y, left, right])
}
// Machines that are not there answer nothing; both apps log it.
const expectedConsole = (message) => /^(\[[\w-]+\]|Failed to )/i.test(message)
const make = (name, last, setup, chat, more) => ({ name, width: 1600, height: 1000, expectedConsole, setup, query: (given) => `?session=${chat(given)}`, run: async (side, tools) => {
  await side.waitText(last, { timeoutMs: 60_000 }); await tools.wait(3000)
  const rows = await section(side)
  if (!rows) throw Error("Work status has no Project section")
  tools.note("project", rows); await tools.shot("card")
  await more?.(side, tools)
} })
export const scenarios = [
  make("machine", "Build server", machine, () => ID),
  make("nested repository", "1 file changed", nested, ({ state }) => state.placeChat),
  make("pull request", "Checks", (given) => branchChats(given, "open", { ci: { summary: { state: "failure", total: 3, success: 1, failure: 1, pending: 1 } } }), ({ state }) => state.branchChats["open-issue"], async (side, { note, wait, shot }) => {
    await side.click({ text: "Keep the header still" }); await wait(2500)
    note("opened", (await side.texts()).filter(({ text }) => /^(Pull requests?|Checks|Squash and merge)$/.test(text.trim())).map(({ text }) => text.trim()).sort()); await shot("pull request")
  }),
]
