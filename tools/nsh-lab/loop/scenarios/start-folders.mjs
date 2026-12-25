// The app's start makes the server load no folder that nobody opened, such as the home folder.
export const scenarios = [{
  name: "folders loaded at start",
  run: async (side, { state, note, shot, wait }) => {
    const server = `http://127.0.0.1:${state.server}`
    const read = async (path) => (await fetch(`${server}${path}`)).json()
    const { home } = await read("/api/fs/home")
    await side.waitText("виправ у retry.ts")
    await wait(9000)
    const loaded = (await read("/api/debug/location")).map(({ directory }) => directory)
    note("the project", loaded.includes(state.project))
    note("the home folder", loaded.includes(home))
    await shot("after")
  },
}]
