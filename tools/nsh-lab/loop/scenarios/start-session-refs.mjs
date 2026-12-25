// A session another client deleted stays gone after the next change in its folder and after a reconnect.
const call = async (state, method, path = "", body = undefined) => {
  const answer = await fetch(`http://127.0.0.1:${state.server}/api/session${path}`, { method, headers: { "Content-Type": "application/json", "x-opencode-directory": encodeURIComponent(state.project) }, body: body && JSON.stringify(body) })
  if (!answer.ok) throw new Error(`${method} ${path}: ${answer.status} ${await answer.text()}`)
  return answer.status === 204 ? null : answer.json()
}
const create = async (state, title) => {
  const { data } = await call(state, "POST", "", { title, location: { directory: state.project } })
  return data.id
}
const shows = async (side, wait, text, wanted) => {
  for (let tries = 0; tries < 24; tries += 1) {
    if (((await side.find({ contains: text })).length > 0) === wanted) return true
    await wait(500)
  }
  return false
}

export const scenarios = [{
  name: "a deleted session stays gone",
  expectedConsole: (message) => /stream failed|Failed to (load|fetch)|transport failure|couldn't reach the server|network error/.test(message),
  run: async (side, { state, net, note, shot, wait }) => {
    await side.waitText("виправ у retry.ts")
    await wait(6000)
    const id = await create(state, "Lab doomed chat")
    note("shows", await shows(side, wait, "Lab doomed", true))
    await wait(2500)
    await call(state, "DELETE", `/${id}`)
    note("goes", await shows(side, wait, "Lab doomed", false))
    await create(state, "Lab next chat")
    note("the next one shows", await shows(side, wait, "Lab next", true))
    await net.cut(3)
    await wait(9000)
    note("the deleted one is back", (await side.find({ contains: "Lab doomed" })).length > 0)
    await shot("after")
  },
}]
