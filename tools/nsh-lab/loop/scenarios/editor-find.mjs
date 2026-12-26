// Find and replace in the file editor, opened from the toolbar while the caret is in the file.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const SOURCE = Array.from({ length: 80 }, (_, index) => (index % 10 === 4 ? `const cat${index} = "Cat ${index}";` : `const row${index} = ${index};`)).join("\n") + "\n"
const LABELS = {
  react: { next: "Next match", previous: "Previous match", all: "Select all matches", replace: "Replace", replaceAll: "Replace all" },
  nsh: { next: "next", previous: "previous", all: "all", replace: "replace", replaceAll: "replace all" },
}

const countOf = async (side) => (await side.texts()).map(({ text }) => text?.trim() ?? "").find((text) => /^\d+\/\d+$/.test(text)) ?? "none"

export const scenarios = [
  { name: "editor find", setup: ({ state }) => {
      mkdirSync(join(state.project, "loop"), { recursive: true })
      writeFileSync(join(state.project, "loop/pets.ts"), SOURCE)
    },
    query: ({ state }) => `?session=${state.sessions.main}`,
    run: async (side, { kind, note, shot, state, wait }) => {
      const labels = LABELS[kind === "react" ? "react" : "nsh"]
      const count = () => countOf(side)
      const firstNumber = async () => {
        const line = (await side.texts()).find(({ text, box }) => /^const/.test(text?.trim() ?? "") && box.x > 780)
        return line ? Math.round(line.box.y) : null
      }
      const press = async (key, modifiers) => { await side.press(key, modifiers); await wait(500) }
      await side.waitText("виправ у retry.ts", { timeoutMs: 30_000 }); await wait(1000)
      await side.click({ label: "Files" })
      await side.waitText("loop"); await wait(1500)
      // React's tree can reload just after it opens and fold the folder again.
      for (let i = 0; i < 4 && !await side.count({ text: "pets.ts" }); i++) { await side.click({ text: "loop" }); await wait(2000) }
      await side.click({ text: "pets.ts" }); await wait(2500)
      await side.click({ x: 1100, y: 300 }); await wait(500)
      await press("Home", ["ctrl"])
      const top = await firstNumber()
      await side.click({ label: "Find in file" }); await wait(800)
      await side.type("cat"); await wait(800)
      note("first press on the magnifier opens the bar", await count())
      note("text moves down by", (await firstNumber()) - top)
      await shot("found")
      await press("Enter"); note("Enter", await count())
      await press("Enter"); note("Enter again", await count())
      await shot("second")
      await press("Enter", ["shift"]); note("Shift+Enter", await count())
      await side.click({ label: labels.previous }); await wait(500); note("previous, past the start", await count())
      await shot("last")
      await side.click({ label: labels.next }); await wait(500); note("next, past the end", await count())
      await side.click({ label: "Replace" }); await side.type("dog"); await wait(300)
      await side.click({ label: labels.replace }, kind === "react" ? { index: 1 } : {}); await wait(600)
      note("replaced one", await count())
      await shot("replaced")
      await side.click({ label: labels.replaceAll }); await wait(2500)
      note("replaced all", [await count(), readFileSync(join(state.project, "loop/pets.ts"), "utf8").match(/dog/g)?.length ?? 0])
      await side.click({ label: "Find" }); await press("Escape")
      note("Escape closes it", await side.count({ label: "Find" }))
      await side.click({ x: 1100, y: 500 }); await press("Home", ["ctrl"])
      note("text is back up", Math.abs((await firstNumber()) - top) <= 2)
      await side.click({ x: 1100, y: 300 }); await wait(300)
      await press("Home", ["ctrl"])
      await press("ArrowRight", ["ctrl", "shift"])
      await press("f", ["ctrl"])
      note("finds the selected word", await count())
      await press("Escape")
      await press("F3")
      note("F3 with the bar closed", await count())
      await shot("word")
    } },
  { name: "editor find on a phone", touch: true, width: 390, height: 844,
    query: ({ state }) => `?session=${state.sessions.main}`,
    run: async (side, { note, shot, wait }) => {
      await side.wait({ label: "Open workspace panel, uncommitted changes" }, { timeoutMs: 30_000 }); await wait(1500)
      await side.click({ label: "Open workspace panel, uncommitted changes" }); await wait(1500)
      await side.click({ label: "Files" }); await wait(1500)
      await side.click({ text: "package.json" }); await wait(2500)
      await side.click({ label: "Find in file" }); await wait(1200)
      await side.type("rea"); await wait(700)
      note("count", await countOf(side))
      note("options and replace", [await side.count({ label: "Replace" }), await side.count({ label: "match case" })])
      await shot("phone")
    } },
  { name: "editor find in a skill", query: () => "?settings=skills.installed",
    run: async (side, { note, shot, wait }) => {
      await side.waitText("pr-review", { timeoutMs: 30_000 }); await wait(2500)
      await side.click({ text: "pr-review" }); await wait(2500)
      await side.click({ x: 1000, y: 600 }); await wait(400)
      await side.press("f", ["ctrl"]); await wait(900)
      await side.type("review"); await wait(600)
      note("count", await countOf(side))
      await shot("skill")
      await side.press("Escape"); await wait(600)
      note("Escape closes the bar", await side.count({ label: "Find" }))
    } },
]
