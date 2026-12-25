// State another window changes: it arrives while the app is open, and after the connection came back.
const json = { "Content-Type": "application/json" }
const folders = (state, changes) => fetch(`http://127.0.0.1:${state.server}/api/session-folders`, { method: "PATCH", headers: json, body: JSON.stringify({ changes }) })
const create = (state, id, name) => folders(state, [
  { type: "create", scopeKey: state.project, folder: { id, name, parentId: null, createdAt: Date.now() } },
  { type: "assign", scopeKey: state.project, folderId: id, sessionIds: [state.sessions.main] },
])
const todos = (revision, ...items) => ({ match: "/api/session-todos/", status: 200, body: { revision, state: "ready", todos: items.map((content) => ({ content, status: "pending" })) } })
const shown = (side, text) => side.waitText(text, { timeoutMs: 15_000 }).then(() => true, () => false)
// The cut fails whatever either app was reading at that moment.
const expectedConsole = (message) => /stream failed|Failed to (load|fetch)|transport failure|couldn't reach the server|network error/.test(message)

export const scenarios = [{
  name: "folders from another window",
  expectedConsole,
  run: async (side, { state, net, note, shot, wait }) => {
    await side.waitText("виправ у retry.ts")
    await wait(6000)
    note("created", (await create(state, "folder-live", "Live folder")).status)
    note("arrives live", await shown(side, "Live folder"))
    await net.cut(3)
    note("renamed while away", (await folders(state, [{ type: "rename", scopeKey: state.project, folderId: "folder-live", name: "Renamed folder" }])).status)
    note("arrives after reconnect", await shown(side, "Renamed folder"))
    await shot("folders")
  },
}, {
  name: "tasks after reconnect",
  setup: async ({ net }) => { await net.fault(todos(1, "First task")) },
  expectedConsole,
  run: async (side, { net, note, shot, wait }) => {
    await side.waitText("виправ у retry.ts")
    note("first list", await shown(side, "First task"))
    await wait(6000)
    await net.clear()
    await net.fault(todos(2, "Second task"))
    await net.cut(2)
    note("new list after reconnect", await shown(side, "Second task"))
    await shot("tasks")
  },
}]
