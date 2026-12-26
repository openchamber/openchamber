// A click into the file editor, the terminal or the composer takes the keyboard, and what is typed next arrives there.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const COMPOSER = { react: { sel: ".cm-content" }, nsh: { sel: "textarea, [data-testid=composer-input], [role=textbox][contenteditable], [contenteditable=plaintext-only]" } }

const open = async (side, wait) => { await side.waitText("виправ у retry.ts", { timeoutMs: 30_000 }); await wait(1000) }
const query = ({ state }) => `?session=${state.sessions.main}`

export const scenarios = [
  { name: "editor focus", query, setup: ({ state }) => {
      mkdirSync(join(state.project, "loop"), { recursive: true })
      writeFileSync(join(state.project, "loop/pets.ts"), Array.from({ length: 40 }, (_, index) => `const row${index} = ${index};`).join("\n") + "\n")
    },
    run: async (side, { note, shot, state, wait }) => {
      const saved = async () => { await side.press("s", ["ctrl"]); await wait(1500); return readFileSync(join(state.project, "loop/pets.ts"), "utf8").split("\n")[0] }
      await open(side, wait)
      await side.click({ label: "Files" })
      await side.waitText("loop"); await wait(1500)
      // React's tree can reload just after it opens and fold the folder again.
      for (let i = 0; i < 4 && !await side.count({ text: "pets.ts" }); i++) { await side.click({ text: "loop" }); await wait(2000) }
      await side.click({ text: "pets.ts" }); await wait(2500)
      await side.click({ x: 1100, y: 300 }); await wait(400)
      await side.press("Home", ["ctrl"]); await side.type("let first = 1; "); await wait(500)
      note("typed after a click into the file", await saved())
      await side.click({ x: 1100, y: 300 }); await wait(400)
      await side.press("Home", ["ctrl"]); await side.type("let again = 2; "); await wait(500)
      note("typed after a second click", await saved())
      await shot("typed")
    } },
  { name: "terminal focus", query,
    run: async (side, { note, shot, state, wait }) => {
      const file = join(state.project, "typed")
      const written = async () => { for (let i = 0; i < 40 && !existsSync(file); i++) await wait(100); return existsSync(file) ? readFileSync(file, "utf8") : "none" }
      await open(side, wait)
      await side.click({ label: "Terminal" }); await side.wait({ label: "Restart terminal" }); await wait(3000)
      await side.click({ x: 1100, y: 400 }); await wait(400)
      await side.type("echo hello > typed"); await side.press("Enter")
      note("a command typed after a click", await written())
      await shot("typed")
    } },
  { name: "composer focus", query,
    run: async (side, { kind, note, wait }) => {
      const field = COMPOSER[kind === "react" ? "react" : "nsh"]
      const text = () => side.evaluate(`(()=>{const e=window.__kit.find(${JSON.stringify(field)}).at(-1);const v=e?.cmView?.view??e?.cmTile?.view;return v?v.state.doc.toString():(e?.value??e?.innerText??"").replace(/\\u200b/g,"")})()`)
      const click = async () => { const at = (await side.find(field)).at(-1); await side.click({ x: at.x + 60, y: at.y + 10 }); await wait(300) }
      await open(side, wait); await side.wait(field)
      await click(); await side.type("one"); await wait(300)
      note("typed after a click", await text())
      await side.click({ contains: "виправ у retry.ts" }); await wait(300)
      await side.type("lost"); await wait(300)
      note("typed after a click on the chat", await text())
      await click(); await side.press("End"); await side.type(" two"); await wait(300)
      note("typed after a click back", await text())
    } },
]
