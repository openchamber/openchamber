// A machine's checkout opened from Settings > Machines: the sidebar leaves search and scrolls to its project.
const ID = "0123456789ab", NAME = "Studio"
const setup = async ({ state, net }) => {
  const listed = await (await fetch(`http://127.0.0.1:${state.server}/api/session?limit=200&order=desc`)).json()
  const directory = `/nodes/${ID}/srv/openchamber`
  const slots = { total: 2, busy: 0, free: 2 }
  await net.fault({ match: "/api/session?", method: "GET", status: 200, body: { ...listed, cursor: {}, nodes: [{
    id: ID, name: NAME, state: "complete", reach: "online", route: "direct", slots,
    projects: [{ directory, path: "/srv/openchamber", name: "openchamber", hubProjectDirectory: state.project }],
  }] } })
  await net.fault({ match: "/api/openchamber/nodes", method: "GET", status: 200, body: { nodes: [{
    id: ID, name: NAME, serverId: "studio", source: "pairing", routes: [{ kind: "direct", label: "Direct", url: null }], auto: false,
    addedAt: "2026-12-01T00:00:00.000Z", lastSeenAt: null, last: null, reach: "online", route: "direct", error: null, slots,
    projects: [{ directory, name: "openchamber", identity: null, defaultBranch: "main", worktrees: [] }], checkedAt: null,
  }] } })
}
// React reports a cut title in full and NSH with its ellipsis, so the first words stand for it.
const rows = async (side) => (await side.texts()).filter(({ box }) => box.x < 280 && box.y > 40 && box.y < 340)
  .sort((a, b) => a.box.y - b.box.y).map(({ text, box }) => `${text.trim().slice(0, 20)} @${Math.round(box.y)}`)
const query = ({ sessions }) => `?session=${sessions.main}&settings=remote-instances`
export const scenarios = [{ name: "checkout", height: 400, setup, query, run: async (side, { note, shot, wait }) => {
  await side.waitText("Other machines", { timeoutMs: 60_000 }); await side.waitText(NAME, { timeoutMs: 30_000 }); await wait(6000); await shot("machine")
  await side.click({ x: 549, y: 226 }); await wait(4000)
  note("revealed", await rows(side)); await shot("revealed")
} }]
