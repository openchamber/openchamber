import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const { fixtureCommand } = await import(join(process.env.LOOP_REPO, "scripts/perf/shell-command.mjs"))

const PANEL = 840
const BESIDE = "Sidebar: keep the scroll"
const ANSWER = "The list remounts when"
const LONG = "Run the long verify watcher in the shell."
const ASK = "Check permission feedback on a guarded read."
const FIELDS = `(() => {
  const all = (root) => [...root.querySelectorAll("*")].flatMap((e) => [e, ...(e.shadowRoot ? all(e.shadowRoot) : [])])
  return all(document).filter((e) => e.matches(".cm-content, textarea, [data-testid=composer-input], [role=textbox][contenteditable], [contenteditable=plaintext-only]")).map((e) => {
    const { x, y, width, height } = e.getBoundingClientRect()
    return { x, y, width, height, words: (e.value ?? [...e.childNodes].filter((n) => !n.querySelector?.(".cm-placeholder")).map((n) => n.textContent).join("")).trim() }
  }).filter(({ x, width, height }) => x > 280 && width > 100 && height > 10)
})()`

const setup = async ({ state }) => {
  const file = join(state.project, "opencode.json")
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), permission: { "*": "allow", read: { "*": "allow", "*.secret": "ask" } } }))
  writeFileSync(join(state.project, "notes.secret"), "hush\n")
  fixtureCommand({ output: "verify-watcher-12\n", hold: true }, state.project)
  const response = await fetch(`http://127.0.0.1:${state.server}/api/config/reload`, {
    method: "POST", headers: { "content-type": "application/json", "x-opencode-directory": encodeURIComponent(state.project) }, body: "{}",
  })
  if (!response.ok) throw Error(`reload: ${response.status}`)
}
const inPanel = ({ x }) => x >= PANEL
const inMain = ({ x }) => x > 280 && x < PANEL
const parts = (side, { wait, note }) => {
  const field = async (where) => {
    const found = (await side.evaluate(FIELDS)).filter(where)
    if (!found.length) throw Error(`no field ${where === inPanel ? "in the panel" : "in the main chat"}`)
    return found.at(-1)
  }
  const focus = async (where) => { const { x, y } = await field(where); await side.click({ x: x + 60, y: y + 10 }); await wait(300) }
  const says = async (where, words) => (await side.texts()).filter(({ text, box }) => where(box) && text.includes(words)).length > 0
  const until = async (what, check) => { for (const end = Date.now() + 40_000; !(await check()); await wait(200)) if (Date.now() > end) throw Error(`never: ${what}`) }
  const button = async (where) => (await side.controls()).filter(({ label, box }) => where(box) && /^(Send message|Queue message|Stop generating)/.test(label ?? "")).map(({ label }) => label)
  return {
    focus, says, until,
    send: async (where, text) => { await focus(where); await side.paste(text); await wait(500); await side.press("Enter") },
    type: async (where, text) => { await focus(where); await side.type(text); await wait(400) },
    openPanel: async () => {
      const row = (await side.texts()).find(({ text, box }) => box.x < 200 && text.includes(BESIDE)).box
      await side.click({ x: row.x + 30, y: row.y + row.h / 2 }, { button: "right" }); await wait(800)
      await side.click({ text: "Open in Side Panel" })
      await until("the side chat's messages", () => says(inPanel, ANSWER)); await wait(2000)
    },
    askFork: async () => {
      await focus(inMain); await side.paste(`/btw ${ASK}`); await wait(500); await side.press("Enter")
      await until("the fork's card", () => says(inMain, "Permission required")); await wait(2000)
    },
    look: async (when) => {
      note(`${when}: the side chat's messages`, [await says(inPanel, ANSWER), await says(inPanel, LONG)])
      note(`${when}: the fork's messages`, await says(inMain, ASK))
      note(`${when}: cards`, [await says(inMain, "Permission required"), await says(inPanel, "Permission required")])
      note(`${when}: buttons`, [await button(inMain), await button(inPanel)])
    },
    words: async (when) => note(`${when}: fields`, [(await field(inMain)).words, (await field(inPanel)).words]),
  }
}
const play = (name, run) => ({ name, width: 1500, setup, run: async (side, tools) => {
  await side.waitText("пауза між повторами", { timeoutMs: 30_000 }); await tools.wait(4000)
  await run(side, tools, parts(side, tools))
} })

export const scenarios = [
  play("side-chat-then-btw", async (side, { shot, wait, note, net }, { openPanel, askFork, send, type, look, words, focus, says, until }) => {
    await openPanel()
    await send(inPanel, LONG); await until("the watcher", () => says(inPanel, "Ran 1 command")); await wait(2000)
    await askFork()
    await look("both open"); await shot("both")
    await type(inPanel, "for the side chat"); await type(inMain, "for the fork"); await words("typed")
    await side.press("Enter", ["alt"])
    await until("the fork's card left", async () => !(await says(inMain, "Permission required"))); await wait(4000)
    note("replies", (await net.log()).filter(([, method, path]) => method === "POST" && /permission.*reply/.test(path)).length)
    await look("answered"); await words("answered"); await shot("answered")
    await side.click({ label: "Collapse the btw panel" }); await wait(1500)
    await look("collapsed"); await shot("collapsed")
  }),
  play("btw-then-side-chat", async (side, { shot, wait, note }, { openPanel, askFork, look, focus, says, until }) => {
    await askFork()
    await openPanel()
    await look("both open"); await shot("both")
    await focus(inMain); await side.press("Backspace", ["alt"])
    await until("the fork's card left", async () => !(await says(inMain, "Permission required"))); await wait(4000)
    await look("answered")
    await side.click({ label: "Close panel" }); await wait(1500)
    note("the fork after the panel closed", await says(inMain, ASK)); await shot("panel closed")
  }),
]
