// node --test tools/nsh-lab/loop/tests/test_timing.mjs
import assert from "node:assert/strict"
import { test } from "node:test"
import { meter, middle, table, takeTimes } from "../timing.mjs"

const engine = { file: "nsh.aa.wasm", sha256: "one" }
const good = (seconds, more = {}) => ({ notes: [["title", "a"]], said: [], messages: [], timing: { seconds, busy: 1, gaps: [], steps: [], engines: [engine] }, ...more })
/** Plays `answers(kind, number of this app's play)` and returns the order, the lines and the verdict. */
const run = async (answers, more = {}) => {
  const order = [], lines = [], count = {}
  const whole = await takeTimes({
    scenarios: [{ name: "one" }], sides: ["react", "nsh"], plays: 3, engine, load: () => 40, say: (line) => lines.push(line), lost: () => false,
    play: async (kind) => { order.push(kind); count[kind] = (count[kind] ?? 0) + 1; return answers(kind, count[kind]) }, ...more,
  })
  return { order, whole, text: lines.join("\n") }
}

test("the main thread's time goes on when a new document counts from zero", async () => {
  const values = [0, 2, 5, 0.5, 0.25]
  const client = { send: async (method) => method === "Performance.getMetrics" ? { metrics: [{ name: "TaskDuration", value: values.length > 1 ? values.shift() : values[0] }] } : {} }
  let look
  const { read, stop } = await meter(client, () => new Promise((done) => { look = done }))
  for (let left = values.length; left > 0; left -= 1) await read()
  assert.equal(await read(), 5 + 0.5 + 0.25)
  const stopped = stop()
  look()
  await stopped
})

test("the middle of an even number of plays lies between two", () => {
  assert.equal(middle([9, 1, 2]), 2)
  assert.equal(middle([4, 1, 2, 9]), 3)
})

test("the apps take turns and the table has the median and the range of each", async () => {
  const times = { react: [3, 1, 2], nsh: [6, 4, 8] }
  const { order, whole, text } = await run((kind, number) => good(times[kind][number - 1]))
  assert.deepEqual(order, ["react", "nsh", "react", "nsh", "react", "nsh"])
  assert.equal(whole, true)
  assert.match(text, /whole scenario, s +2\.00 \(1\.00 to 3\.00\) +6\.00 \(4\.00 to 8\.00\)/)
  assert.match(text, /Server load 40 to 40/)
  assert.match(text, /ran nsh\.aa\.wasm, sha256 one/)
})

test("steps and movements have rows, and a step that comes twice says so", () => {
  const play = { seconds: 1, busy: 1, gaps: [["open", 33]], steps: [["switch", 80, 40], ["switch", 120, 60]] }
  const text = table({ react: [play], nsh: [{ ...play, steps: [] }] }).join("\n")
  assert.match(text, /longest gap between frames in "open", ms +33 /)
  assert.match(text, /step "switch", ms +100 \(80 to 120\), 2 times +none/)
  assert.match(text, /step "switch", main thread ms +50 /)
})

test("a play that failed is no number, and the command says so", async () => {
  const { whole, text } = await run((kind, number) => kind === "nsh" && number === 2 ? good(100, { error: "no button" }) : good(2))
  assert.equal(whole, false)
  assert.match(text, /play 2 {2}nsh {7}does not count: no button/)
  assert.doesNotMatch(text, /100\.00/)
})

test("another engine than the queue's is no number either", async () => {
  for (const engines of [[], [{ file: "nsh.bb.wasm", sha256: "two" }], [{ ...engine, sha256: "two" }]]) {
    const { whole, text } = await run((kind) => kind === "nsh" ? good(2, { timing: { ...good(2).timing, engines } }) : good(2))
    assert.equal(whole, false)
    assert.match(text, /not the queue's nsh\.aa\.wasm/)
    assert.match(text, /No table/)
  }
})

test("React's race at the start is played again and not counted", async () => {
  const { order, whole } = await run((kind, number) => kind === "react" && number === 1 ? good(9, { messages: ["race"] }) : good(2), { plays: 1, lost: (_, { messages }) => messages[0] === "race" })
  assert.deepEqual([order, whole], [["react", "react", "nsh"], true])
})

test("apps that did different things are named", async () => {
  assert.match((await run((kind) => good(2, { notes: [["title", kind]] }))).text, /Different: title\./)
})
