import { existsSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import assert from "node:assert/strict"

export const scenarios = [{
  name: "recovery",
  setup: async ({ net }) => { await net.unanswered() },
  expectedConsole: (message) => /^\[event-pipeline\] stream failed (Error: Global message stream WebSocket closed|ClientError: Transport: (network error|Failed to fetch))/.test(message),
  run: async (side, { state, kind, net, wait, note: record, shot }) => {
    const note = (label, value) => { assert.equal(value, true, label); record(label, value) }
    await side.waitText("виправ у retry.ts")
    await wait(800)
    note("answer absent", !(await side.text()).includes("пауза між повторами"))
    const path = join(state.project, "loop-write.txt")
    note("isolated project", existsSync(join(state.project, ".git")) && !existsSync(path))
    writeFileSync(path, kind)
    const request = () => fetch(`http://127.0.0.1:${state[kind]}/api/session/${state.sessions.main}`, { method: "GET" })
    await net.fault({ match: `/session/${state.sessions.main}`, delay: 500 })
    const start = Date.now()
    note("delayed", (await request()).ok && Date.now() - start >= 490)
    note("stream cut", (await net.cut(1)).count > 0)
    note("offline", await request().then(() => false, () => true))
    await wait(1100)
    await net.clear()
    await side.open(state, `?session=${state.sessions.main}`)
    await side.waitText("пауза між повторами")
    note("late reply", true)
    await shot("restored")
  },
}]
