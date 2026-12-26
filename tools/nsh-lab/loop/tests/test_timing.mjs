// node --test tools/nsh-lab/loop/tests/test_timing.mjs
import assert from "node:assert/strict"
import { test } from "node:test"
import { allowed, at, meter, middle, range, revertAt, table, takeTimes, turns, verdicts } from "../timing.mjs"

const engine = { file: "nsh.aa.wasm", sha256: "one" }
const good = (seconds, more = {}) => ({ notes: [["title", "a"]], said: [], messages: [], timing: { seconds, busy: 1, gaps: [], steps: [], engines: [engine] }, ...more })
/** Plays `answers(kind, number of this app's play)` and returns the order, the lines and the verdict. */
const run = async (answers, more = {}) => {
  const order = [], lines = [], count = {}
  const whole = await takeTimes({
    scenarios: [{ name: "one" }], sides: ["react", "nsh"], plays: 3, engine, load: () => 40, free: () => 7, say: (line) => lines.push(line), lost: () => false,
    play: async (kind) => { order.push(kind); count[kind] = (count[kind] ?? 0) + 1; return answers(kind, count[kind]) }, ...more,
  })
  return { order, whole, text: lines.join("\n") }
}

test("a play whose server stopped answering starts over and the round counts", async () => {
  const dead = good(9, { error: "THE SERVER of this app stopped answering: /api/session. The step: timed out", server: "/api/session", stopped: { at: "a.mjs:3" } })
  const once = await run((kind, number) => kind === "nsh" && number === 1 ? dead : good(2), { plays: 1 })
  assert.deepEqual([once.order, once.whole], [["react", "nsh", "nsh"], true])
  assert.match(once.text, /nsh +starts over on a fresh server, the old one stopped answering\. .*timed out, at a\.mjs:3/)
  assert.match(once.text, /1 of 3 openings started over because the app's server stopped answering: nsh 1\. At most 1 may/)
  const twice = await run((kind, number) => number === 1 ? dead : good(2), { plays: 9 })
  assert.equal(twice.whole, false)
  assert.match(twice.text, /2 of 20 openings started over .*: react 1, nsh 1\. At most 1 may\n +NO VERDICT/)
  assert.doesNotMatch(twice.text, /against|inside the noise/)
  assert.deepEqual([18, 60, 90].map(allowed), [1, 2, 3])
  const always = await run((kind) => kind === "nsh" ? dead : good(2), { plays: 1 })
  assert.deepEqual([always.order, always.whole], [["react", "nsh", "nsh", "nsh"], false])
})

test("a timing that held an old base long enough ends after a whole round and reports the rounds it has", async () => {
  let asked = 0
  const cut = await run(() => good(2), { plays: 9, scenarios: [{ name: "one" }, { name: "two" }], timeUp: () => (asked += 1) > 3 })
  assert.deepEqual([cut.order.length, cut.whole], [6, false])
  assert.match(cut.text, /STOPPED after 3 of 9 rounds/)
  assert.match(cut.text, /# two: NOT PLAYED/)
  assert.match(cut.text, /no verdict: 3 rounds/)
})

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
  assert.deepEqual(order, ["react", "nsh", "nsh", "react", "nsh", "react"])
  assert.equal(whole, true)
  assert.match(text, /whole scenario, s +2\.00 \(1\.50 to 2\.50\) +6\.00 \(5\.00 to 7\.00\)/)
  assert.match(text, /nsh against react \(server load 40 to 40, 40 in the middle, on \d+ cores; 7 to 7 GiB of memory free\)\n +whole scenario, s +no verdict: 3 rounds, and it takes 8/)
  assert.match(text, /ran nsh\.aa\.wasm, sha256 one/)
})

test("steps and movements have rows, and a step that comes twice says so", () => {
  const play = { seconds: 1, busy: 1, gaps: [["open", 33]], steps: [["switch", 80, 40], ["switch", 120, 60]] }
  const text = table({ react: [play], nsh: [{ ...play, steps: [] }] }).join("\n")
  assert.match(text, /longest gap between frames in "open", ms +33 /)
  assert.match(text, /step "switch", ms +100 \(90 to 110\), 2 times +none/)
  assert.match(text, /step "switch", main thread ms +50 /)
})

test("each app is as often first as last", () => {
  assert.deepEqual([1, 2, 3, 4].map((round) => turns(["a", "b"], round).join("")), ["ab", "ba", "ba", "ab"])
  // React and two versions: those two always play one right after the other, and each is first as often as the other.
  assert.deepEqual([1, 2, 3, 4, 5].map((round) => turns(["r", "b", "n"], round).join("")), ["rbn", "rnb", "bnr", "nbr", "rbn"])
})

test("quartiles lie between two values", () => {
  assert.deepEqual([at([4, 1, 2, 3], 0.25), at([5], 0.75)], [1.75, 5])
})

test("a difference counts only if chance rarely makes it", () => {
  assert.equal(range([1, 2, 3, 4, 5, 6, 7]), undefined)
  assert.deepEqual(range([1, 2, 3, 4, 5, 6, 7, 8]), { low: 1, guess: 4.5, high: 8 })
  // With 12 rounds the seven smallest of 78 pairs fall away: P(W <= 7) = 0.0046.
  const twelve = Array.from({ length: 12 }, (_, index) => index + 1)
  assert.equal(range(twelve).low, 3)
  // Two runs of the same code with medians 52 and 28, as on 26 December.
  assert.ok(range([24, -10, 3, -6, 15, -2, 8, -20]).low < 0)
  // Made-up noise with a few plays that stood still: at most about one in a hundred gets a verdict.
  let seed = 7, found = 0
  const random = () => { seed = seed * 48271 % 2147483647; return seed / 2147483647 }
  const play = () => 30 + 20 * random() + (random() < 0.1 ? 400 : 0)
  for (let run = 0; run < 4000; run += 1) { const { low, high } = range(Array.from({ length: 12 }, () => play() - play())); if (low > 0 || high < 0) found += 1 }
  assert.ok(found < 60, `${found} of 4000`)
})

test("the verdict compares round by round and takes repetitions within a play as one", () => {
  const plays = (ms) => Array.from({ length: 8 }, (_, index) => ({ round: index + 1, seconds: 1, busy: 1, gaps: [], steps: [["open", ms(index), 1], ["open", ms(index) + 2, 1]] }))
  const slow = plays((index) => 100 + 50 * index)
  const text = (own) => verdicts({ nsh: own, before: slow }, "nsh", "before").join("\n")
  assert.match(text(plays((index) => 80 + 50 * index)), /step "open", ms +faster by 20 \(20 to 20\)/)
  assert.match(text(plays((index) => 130 + 50 * index)), /step "open", ms +slower by 30/)
  assert.match(text(plays((index) => 100 + 50 * index + (index % 2 ? 9 : -9))), /step "open", ms +inside the noise \(9 faster to 9 slower\), and not slower by 50 ms/)
  assert.match(text(plays((index) => 99.7 + 50 * index)), /faster by 0\.3 \(0\.3 to 0\.3\)/)
  assert.match(text(plays((index) => 80 + 50 * index).slice(1)), /no verdict: 7 rounds/)
})

test("noise that can hide a loss worth taking back is no verdict, and a gain that it can hide is", () => {
  const plays = (ms, seconds = () => 17) => Array.from({ length: 20 }, (_, index) => ({ round: index + 1, seconds: seconds(index), busy: 1, gaps: [], steps: [["open", ms(index), 1]] }))
  const text = (own, more) => verdicts({ nsh: own, before: plays(() => 1679) }, "nsh", "before", more).join("\n")
  const wide = plays((index) => 1679 + (index % 2 ? 900 : -200), (index) => 17 + (index % 2 ? 0.9 : -0.8))
  assert.match(text(wide), /step "open", ms +THE TOOL CANNOT TELL \(200 faster to 900 slower\): a loss of 84 ms,/)
  assert.match(text(wide), /whole scenario, s +THE TOOL CANNOT TELL \(0\.80 faster to 0\.90 slower\): a loss of 300 ms,/)
  assert.doesNotMatch(text(wide), /inside the noise \(200|play again|more plays/)
  assert.match(text(wide, { revert: 1000 }), /step "open", ms +inside the noise .*, and not slower by 1000 ms/)
  assert.match(text(plays((index) => 1679 + (index % 2 ? 10 : -900))), /step "open", ms +inside the noise .*, and not slower by 84 ms/)
  assert.match(text(plays((index) => 1779 + index)), /step "open", ms +slower by/)
  assert.match(text(wide.slice(3), { enough: 18 }), /no verdict: 17 rounds, and it takes 18/)
  assert.deepEqual([400, 2000, 20000].map(revertAt), [50, 100, 300])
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
