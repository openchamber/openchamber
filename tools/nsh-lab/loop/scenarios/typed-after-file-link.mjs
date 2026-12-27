// What is typed after a press on a file link in the chat: whole, in order, and in the one place that is to have the keyboard.
import { readFileSync } from "node:fs"
import { join } from "node:path"

// Who has the keyboard once the file is open: "file", as in React, or "message", the message field.
const KEYBOARD = "file"

const TEXT = "send me now"
const FILE = "src/api/retry.ts"
const MESSAGE = { react: ".cm-content", nsh: "[role=textbox][contenteditable], [contenteditable=plaintext-only]" }

// The browser fixes a key's target before the app hears it. This is a key pressed on the link and heard just after the file took the keyboard.
const LATE_KEY = `addEventListener("focusin", function late(event) {
  const field = event.composedPath()[0], from = event.relatedTarget
  if (field.tagName !== "TEXTAREA" || !from) return
  removeEventListener("focusin", late, true)
  setTimeout(() => { window.__lateKey = true; from.dispatchEvent(new KeyboardEvent("keydown", { key: "x", code: "KeyX", keyCode: 88, bubbles: true, composed: true, cancelable: true })) }, 12)
}, true)`

const play = ({ name, before, stop = 0, late = false }) => ({
  name, query: ({ state }) => `?session=${state.sessions.main}`,
  run: async (side, { kind, note, shot, state, wait }) => {
    const nsh = kind !== "react"
    const field = { sel: MESSAGE[nsh ? "nsh" : "react"] }
    const read = () => side.evaluate(`(() => {
      let on = document.activeElement
      while (on?.shadowRoot?.activeElement) on = on.shadowRoot.activeElement
      const field = window.__kit.find(${JSON.stringify(field)})[0], view = field?.cmView?.view ?? field?.cmTile?.view
      return { message: (view ? view.state.doc.toString() : field?.innerText ?? "").replaceAll("\\u00a0", " ").replace(/\\n$/, ""), keyboard: on === field ? "message" : on?.matches("textarea, .cm-content") ? "file" : "nobody" }
    })()`)
    const firstLine = () => readFileSync(join(state.project, FILE), "utf8").split("\n")[0]
    await side.wait(field, { timeoutMs: 60_000 })
    await side.waitText(FILE, { timeoutMs: 60_000 })
    await wait(3000)
    const clean = firstLine()
    if (late && nsh) await side.evaluate(`${LATE_KEY}; true`)
    const link = (await side.texts()).filter((shown) => shown.text.trim().startsWith(FILE)).at(-1).box
    await side.click({ x: link.x + 40, y: link.y + 8 })
    await wait(before)
    if (late && nsh && KEYBOARD === "file" && !await side.evaluate("window.__lateKey === true")) throw Error("the late key was never pressed")
    for (const [i, letter] of [...TEXT].entries()) {
      await side.type(letter)
      await wait(i === 0 && stop ? stop : 150)
    }
    await wait(4000)
    const { message, keyboard } = await read()
    const line = firstLine()
    const written = line.endsWith(clean) ? line.slice(0, line.length - clean.length) : `?${line}`
    console.log(kind, name, JSON.stringify({ message, written, keyboard }))
    await shot("typed")
    const wrong = [
      message + written !== TEXT && "letters are lost, doubled or out of order",
      keyboard !== KEYBOARD && `the keyboard is with: ${keyboard}`,
      KEYBOARD === "message" && written && "the file was changed",
      KEYBOARD === "file" && before >= 2000 && message && "letters typed into the open file are in the message field",
    ].filter(Boolean)
    if (nsh && wrong.length) throw Error(`${wrong.join("; ")}: ${JSON.stringify({ message, written, keyboard })}`)
    note("who has the keyboard", keyboard)
    note("every letter once and in order", message + written === TEXT)
  },
})

export const scenarios = [
  { name: "at once", before: 0 },
  { name: "as the file comes", before: 700 },
  { name: "a key as the file takes the keyboard", before: 3000, late: true },
  { name: "once the file is open", before: 5000 },
  { name: "with a stop after the first letter", before: 5000, stop: 3000 },
].map(play)
