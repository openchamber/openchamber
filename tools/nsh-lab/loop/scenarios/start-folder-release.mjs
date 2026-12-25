// The server unloads the folder of a chat half a minute after the app left it.
import { mkdirSync } from "node:fs"

const request = async (state, method, path, body, directory = state.project) => {
  const answer = await fetch(`http://127.0.0.1:${state.server}${path}`, { method, headers: { "Content-Type": "application/json", "x-opencode-directory": encodeURIComponent(directory) }, body: body && JSON.stringify(body) })
  if (!answer.ok) throw new Error(`${method} ${path}: ${answer.status} ${await answer.text()}`)
  return answer.status === 204 ? null : answer.json()
}

export const scenarios = [{
  name: "a left folder",
  setup: async ({ state }) => {
    const { chatsRoot } = await request(state, "GET", "/api/fs/home")
    const folder = `${chatsRoot}/lab-chat`
    mkdirSync(folder, { recursive: true })
    await request(state, "POST", "/api/session", { title: "Lab own folder", location: { directory: folder } }, folder)
  },
  run: async (side, { state, note, shot, wait }) => {
    await side.waitText("виправ у retry.ts")
    await wait(9000)
    const title = async (text) => (await side.texts()).some((entry) => entry.text?.includes(text) && entry.box.y < 40 && entry.box.x > 280)
    await side.click({ contains: "Lab own folder" })
    await wait(3000)
    note("the chat with a folder of its own is open", await title("Lab own folder"))
    await side.click({ contains: "Чернетки відповідей" })
    await wait(5000)
    note("the next chat is open", await title("Чернетки відповідей"))
    const loaded = async () => (await request(state, "GET", "/api/debug/location")).some(({ directory }) => directory.endsWith("/lab-chat"))
    note("its folder is loaded", await loaded())
    await wait(32000)
    note("its folder is loaded half a minute later", await loaded())
    await shot("after")
  },
}]
