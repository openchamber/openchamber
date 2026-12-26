import assert from "node:assert/strict"
import { test } from "node:test"

import { measureDurations, refreshDurations } from "./durations.mjs"

const net = (seconds) => Object.fromEntries(Array.from({ length: 96 }, (_, index) => [`s${index}`, seconds(index)]))

test("a scenario counts with the average of its passing runs", () => {
  assert.deepEqual(measureDurations([
    { id: "b", ok: true, seconds: 0.2 }, { id: "a", ok: true, seconds: 4 }, { id: "a", ok: true, seconds: 8 }, { id: "c", ok: false, seconds: 90 },
  ]), { a: 6, b: 1 })
})

test("nightly noise keeps the recorded file, a split that got worse replaces it", () => {
  const recorded = net(() => 10)
  assert.equal(refreshDurations(recorded, net((index) => 10 + (index % 2) / 2)), recorded)
  const slower = net((index) => (index < 4 ? 60 : 10))
  assert.deepEqual(refreshDurations(recorded, slower), slower)
  assert.equal(refreshDurations(recorded, {}), recorded)
})
