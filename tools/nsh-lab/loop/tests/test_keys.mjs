import assert from "node:assert/strict"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

process.env.LOOP_REPO = fileURLToPath(new URL("../../../..", import.meta.url)).replace(/\/$/, "")
process.env.LOOP_WORK = "/nowhere"
const { Side } = await import("../driver.mjs")

// Escape, Tab, arrows, Delete, Insert and the others: a browser acts on these key codes and may write nothing.
const ACTING = new Set([0, 8, 9, 13, 16, 17, 18, 19, 20, 27, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 91, 92, 93])

test("a printable character comes from the key that writes it", async () => {
  const sent = [], side = new Side({ client: { on: () => {}, send: async (_, event) => sent.push(event) } }, "react")
  const all = Array.from({ length: 95 }, (_, at) => String.fromCharCode(32 + at)).join("")
  await side.type(all)
  const down = sent.filter(({ type }) => type === "keyDown")
  assert.equal(down.map(({ text }) => text).join(""), all)
  for (const { key, code, windowsVirtualKeyCode } of down) {
    assert.ok(!ACTING.has(windowsVirtualKeyCode), `${key} is sent as key ${windowsVirtualKeyCode}`)
    assert.match(code, /^(Key[A-Z]|Digit[0-9]|Space|Minus|Equal|Bracket(Left|Right)|Backslash|Semicolon|Quote|Comma|Period|Slash|Backquote)$/)
  }
  const signs = { "-": 189, "=": 187, "[": 219, "]": 221, "\\": 220, ";": 186, "'": 222, ",": 188, ".": 190, "/": 191, "`": 192 }
  for (const [sign, expected] of Object.entries(signs)) assert.equal(down.find(({ key }) => key === sign).windowsVirtualKeyCode, expected, sign)
  sent.length = 0
  await side.press(",", ["ctrl"])
  assert.deepEqual(sent.map(({ type, code, windowsVirtualKeyCode, modifiers, text }) => [type, code, windowsVirtualKeyCode, modifiers, text]), [["rawKeyDown", "Comma", 188, 2, undefined], ["keyUp", "Comma", 188, 2, undefined]])
})

test("Return brings its character unless Control, Command or Alt is held", async () => {
  const sent = [], side = new Side({ client: { on: () => {}, send: async (_, event) => sent.push(event) } }, "react")
  for (const modifiers of [[], ["shift"], ["ctrl"], ["meta"], ["alt"], ["ctrl", "shift"]]) await side.press("Enter", modifiers)
  const down = sent.filter(({ type }) => type !== "keyUp").map(({ type, text, modifiers }) => [type, text, modifiers])
  assert.deepEqual(down, [["keyDown", "\r", 0], ["keyDown", "\r", 8], ["rawKeyDown", undefined, 2], ["rawKeyDown", undefined, 4], ["rawKeyDown", undefined, 1], ["rawKeyDown", undefined, 10]])
})
