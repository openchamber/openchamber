const NODE = "abcdef012345"
const PROJECT = `/nodes/${NODE}/srv/gamma`

const machine = {
  id: NODE, name: "Build server", hubName: "Laptop", serverId: "srv_build", state: "complete", reach: "online",
  projects: [{ projectId: "gamma", directory: PROJECT, path: "/srv/gamma", name: "Gamma" }],
}

const setup = async ({ net, state }) => {
  const answer = await fetch(`http://127.0.0.1:${state.server}/api/session?limit=100&order=desc`)
  if (!answer.ok) throw Error(`Sessions: ${answer.status}`)
  const page = await answer.json()
  const model = page.data.find((session) => session.id === state.sessions.main) ?? page.data[0]
  const now = Date.now()
  const remote = (id, title, updated) => ({
    ...model, id, title, parentID: undefined, metadata: undefined, location: { ...model.location, directory: PROJECT },
    time: { created: updated - 60_000, updated },
  })
  const data = [remote("ses_gamma_one", "Gamma release notes", now - 3_600_000), remote("ses_gamma_two", "Gamma flaky test", now - 7_200_000), ...page.data]
  await net.fault({ match: "/api/session?directory=", method: "GET" })
  for (const path of ["/api/git/projects", "/api/git/project-worktrees"]) await net.fault({ match: `${path}?directory=${encodeURIComponent(PROJECT)}`, method: "POST", status: 200, body: { projects: [{ directory: PROJECT, isGitRepository: false, root: null, worktrees: [] }] } })
  await net.fault({ match: "archived=true", method: "GET" })
  await net.fault({ match: "/api/session?", method: "GET", status: 200, body: { data, cursor: {}, nodes: [machine] } })
}

const SEEN = ["Laptop", "Build server", "Gamma", "Gamma release notes", "Gamma flaky test"]
const listed = async (side) => {
  const lines = (await side.texts()).filter(({ box }) => box.x < 300 && box.y > 40)
  return SEEN.flatMap((text) => lines.filter((line) => line.text === text).map(({ box }) => ({ x: box.x, y: box.y + box.h / 2, text })))
    .sort((left, right) => (Math.abs(left.y - right.y) < 8 ? left.x - right.x : left.y - right.y)).map(({ text }) => text)
}
const choose = async (side, wait, contains, phone = false) => {
  await side.click({ label: "Display mode" }); await wait(900)
  await side.click({ contains }); await wait(300)
  if (!phone) await side.press("Escape")
  await wait(900)
}

export const scenarios = [{
  name: "computers",
  height: 1100,
  setup,
  run: async (side, { note, shot, wait }) => {
    await side.waitText("Gamma", { timeoutMs: 40_000 })
    await wait(2500)
    note("one list", await listed(side))
    await shot("one list")
    await side.click({ label: "Display mode" }); await wait(900)
    await shot("menu")
    await side.press("Escape"); await wait(500)
    await choose(side, wait, "Separate by machine")
    note("split", await listed(side))
    await shot("split")
    await side.click({ text: "Build server" }); await wait(900)
    note("the other computer folded", await listed(side))
    await shot("folded")
    await side.click({ text: "Build server" }); await wait(900)
    note("unfolded again", await listed(side))
    await choose(side, wait, "Show other machines")
    note("other computers hidden", await listed(side))
    await shot("hidden")
  },
}, {
  name: "computers on a phone",
  touch: true, width: 390, height: 1400,
  setup,
  run: async (side, { note, shot, wait }) => {
    await wait(4000)
    await side.click({ label: "Open sessions and projects" })
    await side.waitText("Gamma", { timeoutMs: 40_000 })
    await wait(2000)
    note("one list", await listed(side))
    await shot("one list")
    await choose(side, wait, "Separate by machine", true)
    note("split", await listed(side))
    await shot("split")
    await choose(side, wait, "Show other machines", true)
    note("other computers hidden", await listed(side))
  },
}]
