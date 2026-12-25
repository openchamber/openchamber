// A chat that moves to a folder outside the projects brings that folder in, and stays open.
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"

const request = async (state, method, path, body, directory = state.project) => {
  const answer = await fetch(`http://127.0.0.1:${state.server}${path}`, { method, headers: { "Content-Type": "application/json", "x-opencode-directory": encodeURIComponent(directory) }, body: body && JSON.stringify(body) })
  if (!answer.ok) throw new Error(`${method} ${path}: ${answer.status} ${await answer.text()}`)
  return answer.status === 204 ? null : answer.json()
}
const TITLE = "Lab traveller"

export const scenarios = [{
  name: "a moved chat",
  expectedConsole: (message) => /ERR_INTERNET_DISCONNECTED|ERR_CONNECTION|ERR_EMPTY|ERR_INCOMPLETE|Failed to (fetch|load resource)|WebSocket|event-pipeline|couldn't reach the server/.test(message),
  run: async (side, { state, net, note, shot, wait }) => {
    const created = await request(state, "POST", "/api/session", { title: TITLE, location: { directory: state.project } })
    const id = (created.data ?? created).id
    const target = `${dirname(state.project)}/moved-${id.slice(-6).toLowerCase()}`
    mkdirSync(target, { recursive: true })
    const projects = async () => (await request(state, "GET", "/api/config/settings")).projects.map(({ path }) => path)
    const open = async () => (await side.texts()).some((entry) => entry.text?.includes(TITLE) && entry.box.y < 40 && entry.box.x > 280)
    const model = async () => (await side.texts()).filter(({ box, text }) => box.y > 780 && box.x > 600 && box.x < 905 && text?.trim()).map(({ text }) => text.trim()).join(" ").toLowerCase()
    await side.waitText("виправ у retry.ts")
    await wait(9000)
    await side.click({ contains: TITLE })
    await wait(3000)
    note("open", await open())
    note("model when open", await model())
    await side.click({ label: "New session" })
    await wait(1500)
    note("open while a new chat is written", await open())
    await side.click({ contains: TITLE })
    await wait(2500)
    note("open again", await open())
    note("model when open again", await model())
    await request(state, "POST", `/api/session/${id}/move`, { directory: target })
    await wait(7000)
    note("its folder is a project", (await projects()).includes(target))
    note("open after the move", await open())
    note("model when open after the move", await model())
    await net.cut(3)
    await wait(10000)
    note("open after a reconnect", await open())
    note("model when open after a reconnect", await model())
    await shot("moved")
    const kept = (await request(state, "GET", "/api/config/settings")).projects.filter(({ path }) => path !== target)
    await request(state, "PUT", "/api/config/settings", { projects: kept })
    await wait(7000)
    note("open without its project", await open())
    note("model when open without its project", await model())
    await shot("removed")
  },
}, {
  name: "the agent of a moved chat",
  // The lab keeps its chats inside a git checkout, so the folder of the draft that shows during a move is asked for its status while it is removed.
  expectedConsole: (message) => /Failed to fetch git status: .*cannot change to '[^']*\/oc-data\/chats\//.test(message),
  run: async (side, { state, note, shot, wait }) => {
    const target = `${dirname(state.project)}/planned`
    mkdirSync(target, { recursive: true })
    writeFileSync(`${target}/opencode.json`, JSON.stringify({ default_agent: "plan" }))
    const footer = async () => (await side.texts()).filter(({ box, text }) => box.y > 780 && box.x > 600 && box.x < 975 && text?.trim()).map(({ text }) => text.trim()).join(" ").toLowerCase()
    const ids = []
    for (const [title, agent] of [["Lab plain", undefined], ["Lab builder", "build"]]) {
      const created = await request(state, "POST", "/api/session", { title, agent, location: { directory: state.project } })
      ids.push([title, (created.data ?? created).id])
    }
    await side.waitText("виправ у retry.ts")
    await wait(9000)
    for (const [title, id] of ids) {
      await side.click({ contains: title })
      await wait(3000)
      note(`${title} at home`, await footer())
      await request(state, "POST", `/api/session/${id}/move`, { directory: target })
      await wait(9000)
      note(`${title} moved`, await footer())
      await shot(title)
    }
  },
}]
