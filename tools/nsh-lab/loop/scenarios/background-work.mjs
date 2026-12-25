import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const MOVE = { label: "Move to background — the agent stops waiting and continues" }
const SHELL = "Run the long verify watcher in the shell."

const WATCHER = `process.stdout.write(${JSON.stringify("verify-watcher-12\n")}.repeat(1));setInterval(() => {}, 1000)`

const keepRunning = async ({ state }) => {
  const folder = join(state.project, ".git/verify-commands")
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, `${createHash("sha256").update(WATCHER).digest("hex")}.cjs`), "setTimeout(() => {}, 150_000)")
}

const askForShell = async ({ state }) => {
  await keepRunning({ state })
  const file = join(state.project, "opencode.json")
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), permission: { shell: "ask" } }))
  const reloaded = await fetch(`http://127.0.0.1:${state.server}/api/config/reload`, { method: "POST" })
  if (!reloaded.ok) throw new Error(`config reload: ${reloaded.status} ${await reloaded.text()}`)
}

const play = (name, prompt, steps, setup = keepRunning) => ({ name, setup, run: async (side, tools) => {
  const { note, wait, state } = tools
  await side.waitText("пауза між повторами", { timeoutMs: 30_000 })
  await wait(1_000)
  const count = async () => (await side.find(MOVE)).filter(({ w }) => w > 0).length
  const until = async (wanted) => { for (const end = Date.now() + 20_000; await count() !== wanted; await wait(100)) if (Date.now() > end) return false; return true }
  note("no button while idle", await count())
  const sent = await fetch(`http://127.0.0.1:${state.server}/api/session/${state.sessions.main}/prompt`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-opencode-directory": encodeURIComponent(state.project) },
    body: JSON.stringify({ text: prompt }),
  })
  if (!sent.ok) throw new Error(`prompt: ${sent.status} ${await sent.text()}`)
  const history = async () => (await (await fetch(`http://127.0.0.1:${state.server}/api/session/${state.sessions.main}/message`)).json()).data
  const call = async () => {
    const found = []
    const walk = (value) => {
      if (Object(value) !== value) return
      if (value.type === "tool" && ["shell", "subagent"].includes(value.name ?? value.tool)) found.push(value.state)
      Object.values(value).forEach(walk)
    }
    walk(await history())
    return found.find((item) => item?.status === "running" || JSON.stringify(item).includes('"status":"running"'))
  }
  const moved = async () => {
    note("button leaves", await until(0))
    let kept = await call()
    for (const end = Date.now() + 10_000; kept?.status !== "completed" && Date.now() < end; await wait(200)) kept = await call()
    note("the call ended, its work goes on", kept?.status === "completed" && JSON.stringify(kept).includes('"status":"running"'))
  }
  await steps(side, { ...tools, count, until, moved })
} })

export const scenarios = [
  play("command", SHELL, async (side, { note, wait, shot, until, moved }) => {
    note("button appears", await until(1))
    await wait(800)
    const [{ w, h }] = await side.find(MOVE)
    note("size", [Math.round(w), Math.round(h)])
    let hint = false
    for (let turn = 0; turn < 4 && !hint; turn += 1) {
      await side.away()
      await wait(400)
      await side.hover(MOVE)
      hint = await side.waitText("Ctrl + Shift + B", { timeoutMs: 3_000 }).then(() => true, () => false)
    }
    note("hint", hint)
    await shot("hint")
    await side.click(MOVE)
    await moved()
    await shot("moved")
  }),
  play("shortcut", SHELL, async (side, { note, wait, shot, until, moved }) => {
    note("button appears", await until(1))
    await wait(800)
    await side.press("B", ["ctrl", "shift"])
    await moved()
  }),
  play("scroll pill", SHELL, async (side, { note, wait, shot, until, moved }) => {
    note("button appears", await until(1))
    await wait(800)
    for (let turn = 0; turn < 3; turn += 1) await side.wheel({ contains: "Starting the watcher" }, { y: -240 }).catch(() => undefined)
    await wait(800)
    await shot("pill")
    const pill = (await side.find(MOVE)).filter(({ w }) => w > 0)
    note("size", pill.map(({ w, h }) => [Math.round(w), Math.round(h)]).slice(0, 1))
    await side.click(MOVE)
    await moved()
  }),
  play("waiting for permission", SHELL, async (side, { note, wait, shot, count, until, moved }) => {
    await side.waitText("Permission required", { timeoutMs: 30_000 })
    await wait(1_000)
    note("no button while it asks", await count())
    await shot("asks")
    await side.click({ text: "Allow once" })
    note("button appears once allowed", await until(1))
    await wait(2_000)
    await side.click(MOVE)
    await moved()
  }, askForShell),
]
