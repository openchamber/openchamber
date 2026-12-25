// The upkeep of the settings: old sessions are archived, old work is marked done, extension updates are looked up.
import { existsSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"

const DAY = 86_400_000
const TITLES = Array.from({ length: 8 }, (_, index) => `Lab old ${index + 1}`)
const request = async (state, method, path, body) => {
  const answer = await fetch(`http://127.0.0.1:${state.server}${path}`, { method, headers: { "Content-Type": "application/json", "x-opencode-directory": encodeURIComponent(state.project) }, body: body && JSON.stringify(body) })
  if (!answer.ok) throw new Error(`${method} ${path}: ${answer.status} ${await answer.text()}`)
  return answer.status === 204 ? null : answer.json()
}
const database = () => {
  const root = process.env.LOOP_STAND
  const path = ["ui-shots/state", "tmp/ui-shots/state", "ui-shots", "tmp"].map((folder) => join(root, folder, "home/.local/share/opencode/opencode.db")).find((file) => existsSync(file))
  if (!path) throw new Error(`no database in ${root}: ${readdirSync(root).join(" ")}`)
  return new DatabaseSync(path)
}
const rows = () => {
  const db = database()
  try {
    return db.prepare("SELECT id, title, time_archived, metadata FROM session_v2 WHERE title LIKE 'Lab old %' ORDER BY title").all()
  } finally { db.close() }
}

const age = (work = "open") => {
  const old = Date.now() - 30 * DAY
  const db = database()
  try {
    for (const { id, title } of rows()) {
      const metadata = JSON.stringify({ openchamber: { work: { state: work, openedAt: old, openedBy: "auto" } } })
      db.prepare("UPDATE session_v2 SET time_created = ?, time_updated = ?, metadata = ? WHERE id = ?").run(old, old - Number(title.slice(-1)) * 1000, metadata, id)
    }
  } finally { db.close() }
}

export const scenarios = [{
  name: "old sessions, old work and extension updates",
  expectedConsole: (message) => /stream failed|Failed to (load|fetch)|transport failure|couldn't reach the server|network error/.test(message),
  setup: async ({ state }) => {
    for (const title of TITLES) await request(state, "POST", "/api/session", { title, location: { directory: state.project } })
    age()
  },
  run: async (side, { state, net, note, shot, wait }) => {
    await side.waitText("виправ у retry.ts")
    await wait(24000)
    note("extension updates looked up", (await net.log()).some(([, , url]) => url.startsWith("/api/guests/updates")))
    await request(state, "PUT", "/api/config/settings", { sessionWorkEnabled: true, sessionWorkAutoDoneDays: 3 })
    await side.evaluate("location.reload()").catch(() => undefined)
    await wait(3000)
    await side.waitText("виправ у retry.ts")
    await wait(16000)
    note("old work marked done", rows().filter(({ metadata }) => JSON.parse(metadata ?? "{}").openchamber?.work?.state === "done").length)
    note("archived without the setting", rows().filter(({ time_archived }) => time_archived !== null).length)
    // Marking the work done made the sessions new again, and work in progress is never archived.
    age("done")
    await request(state, "PUT", "/api/config/settings", { sessionWorkAutoDoneDays: 0, autoDeleteEnabled: true, autoDeleteAfterDays: 3, sessionRetentionAction: "archive", sessionRetentionOnlyArchived: false })
    // The page's clock is behind ours, and NSH keeps the shared stores under a prefix of its own.
    await side.evaluate(`{
      const clock = JSON.stringify({ lastRunAt: Date.now() - ${1.1 * DAY}, absences: [] })
      for (const prefix of ["", "nsh:dev.openchamber.nsh.testbuild:"]) localStorage.setItem(prefix + "openchamber.sessionRetention.clock", clock)
      location.reload()
    }`).catch(() => undefined)
    await wait(3000)
    await side.waitText("виправ у retry.ts")
    await wait(18000)
    note("old sessions archived", rows().filter(({ time_archived }) => time_archived !== null).map(({ title }) => title))
    await shot("after")
  },
}]
