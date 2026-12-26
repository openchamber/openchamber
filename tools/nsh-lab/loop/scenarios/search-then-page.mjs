// The first press on each page of the sidebar after a search in the files closed: with Return on a match, or with Escape.
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const PAGES = ["Issues and PRs", "Scheduled tasks", "Stats"]
const FILES = [{ name: "pets.ts", word: "needleinpets" }, { name: "birds.ts", word: "needleinbirds" }, { name: "fish.ts", word: "needleinfish" }]

const dialogs = (side) => side.count({ role: "dialog" })
const until = async (wait, holds) => { for (let i = 0; i < 40 && !await holds(); i++) await wait(250); return holds() }

const after = (key) => async (side, { note, shot, state, wait }) => {
  const chat = async () => { await side.wait({ label: "Start dictation" }, { timeoutMs: 40_000 }); await wait(3000) }
  await chat()
  for (const [index, page] of PAGES.entries()) {
    const { name, word } = FILES[index]
    const named = () => side.count({ contains: name })
    note(`${page}: file not shown yet`, await named() === 0)
    await side.press("k", ["ctrl"]); await wait(300); await side.press("f")
    note(`${page}: search opens`, await until(wait, async () => await dialogs(side) === 1))
    await wait(500)
    await side.type(word)
    note(`${page}: match found`, await until(wait, async () => await named() > 0))
    await wait(500)
    await side.press(key)
    note(`${page}: search closes`, await until(wait, async () => await dialogs(side) === 0))
    if (key === "Enter") note(`${page}: file opens`, await until(wait, async () => await named() > 0))
    await wait(1000)
    await shot(`${page} before`)
    await side.click({ text: page })
    note(`${page}: shown by the first press`, await until(wait, async () => (await side.texts()).filter(({ text }) => text?.trim() === page).length > 1))
    await shot(`${page} after`)
    await side.open(state, `?session=${state.sessions.main}`); await chat()
  }
}

const scenario = (name, key) => ({ name, width: 1454, height: 900,
  setup: ({ state }) => {
    for (const { name, word } of FILES) {
      const folder = join(state.project, "loop", word)
      mkdirSync(folder, { recursive: true })
      writeFileSync(join(folder, name), `const ${word} = 1;\n`)
    }
  },
  query: ({ state }) => `?session=${state.sessions.main}`,
  run: after(key) })

export const scenarios = [scenario("after Return on a match", "Enter"), scenario("after Escape", "Escape")]
