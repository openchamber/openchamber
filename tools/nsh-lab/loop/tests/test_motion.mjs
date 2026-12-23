// node --test tools/nsh-lab/loop/tests/test_motion.mjs
import assert from "node:assert/strict"
import { test } from "node:test"
import { AREA, compareMotion, frozen, summarize } from "../motion.mjs"

const REST = { x: 0, y: 0, width: 100, height: 20, scale: 1, opacity: 1, turn: 0, color: "a", background: "b" }
const every = (step, until = 600) => Array.from({ length: Math.floor(until / step) + 1 }, (_, index) => index * step)
/** Frames at these times; each value goes from its first to its second number between `start` and `start + ms`. */
const film = (times, moves, { start = 100, ms = 200, name = AREA } = {}) => summarize({
  frames: times.map((at) => {
    const part = Math.min(1, Math.max(0, (at - start) / ms))
    return [at, { [name]: { ...REST, ...Object.fromEntries(Object.entries(moves).map(([key, [from, to]]) => [key, from + (to - from) * part])) } }]
  }),
})
const compare = (a, b) => compareMotion(a, b, ["react", "nsh"])

test("the same movement on fewer frames is the same", () => {
  assert.equal(compare(film(every(16), { x: [0, 100] }), film(every(30), { x: [0, 100] })).different, 0)
})

test("a movement that starts elsewhere is a difference in layout", () => {
  const { different, lines } = compare(film(every(16), { width: [216, 292] }), film(every(16), { width: [200, 292] }))
  assert.equal(different, 1)
  assert.match(lines.join("\n"), /which is layout/)
})

test("the other way, another length, and a jump are differences in movement", () => {
  for (const other of [film(every(16), { x: [0, -80] }), film(every(16), { x: [0, 80] }, { ms: 400 }), film(every(16), { x: [0, 80] }, { ms: 1 })]) {
    const { different, lines } = compare(film(every(16), { x: [0, 80] }), other)
    assert.equal(different, 1)
    assert.doesNotMatch(lines.join("\n"), /which is layout/)
  }
})

test("an app that moves something instead of scaling it shows both", () => {
  const text = compare(film(every(16), { scale: [0.9, 1], width: [90, 100] }), film(every(16), { y: [8, 0] })).lines.join("\n")
  assert.match(text, /area itself scale/)
  assert.match(text, /area itself y/)
  assert.doesNotMatch(text, /area itself width/)
})

test("a gap over the whole movement makes the verdict unreliable, also when both look alike", () => {
  const gap = every(16).filter((at) => at <= 96 || at >= 304)
  const jumped = compare(film(every(16), { x: [0, 80] }), film(gap, { x: [0, 80] }))
  assert.equal(jumped.unsure, 1)
  assert.match(jumped.lines.join("\n"), /nsh drew no frame for 208 ms/)
  const both = compare(film(gap, { x: [0, 80] }), film(gap, { x: [0, 80] }))
  assert.deepEqual([both.different, both.unsure], [0, 1])
})

test("an app that drew nothing for long was not measured, a usual gap was", () => {
  const clean = film(every(16), { x: [0, 80] })
  assert.equal(frozen({ react: clean, nsh: film(every(112), { x: [0, 80] }) }), "")
  assert.match(frozen({ react: clean, nsh: film(every(16).filter((at) => at < 100 || at > 400), { x: [0, 80] }) }), /^nsh drew nothing for 320 ms$/)
})

test("how faint a leaving area was in its last frame is chance", () => {
  const leaving = (last) => summarize({ frames: every(16).map((at) => [at, at < last ? { [AREA]: { ...REST, opacity: Math.max(0.02, Math.min(1, 1 - (at - 100) / 200)) } } : {}]) })
  assert.equal(compare(leaving(304), leaving(272)).different, 0)
})
