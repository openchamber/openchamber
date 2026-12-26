import assert from "node:assert/strict"
import { test } from "node:test"

import { caseWindows, gapsIn, observedWindows, placeSnaps, placeTravel, summarizeCases } from "./motion-probe.mjs"

const steady = (from, to, step = 16.7) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, index) => from + index * step)

test("a case starts at the transcript's first change and lasts until the motion it started ends", () => {
  const recording = { frames: [], changes: [1200, 1210], motions: [{ kind: "row", startAt: 1201, endAt: 1900 }], places: [] }
  assert.deepEqual(caseWindows([{ kind: "burst", at: 1000 }], recording), [{ kind: "burst", startAt: 1180, endAt: 1900, motions: 1 }])
})

test("a case ends where the next one is marked, and one that changed nothing is left out", () => {
  const recording = { frames: [], changes: [1000, 2500], motions: [{ kind: "row", startAt: 1000, endAt: 5000 }], places: [] }
  const windows = caseWindows([{ kind: "a", at: 990 }, { kind: "b", at: 1300 }, { kind: "c", at: 2000 }], recording)
  assert.deepEqual(windows.map(({ kind, endAt }) => [kind, endAt]), [["a", 1300], ["c", 2950]])
})

test("the gap that swallowed the start of the animation counts", () => {
  assert.deepEqual(gapsIn([0, 16, 90, 106, 122], { startAt: 60, endAt: 110 }), [74, 16, 16])
})

test("a case passes only when its frames and its worst gap are both within budget", () => {
  const window = { kind: "tool", startAt: 100, endAt: 2000, motions: 1 }
  const smooth = summarizeCases([window], { frames: steady(0, 2100), places: [] })[0]
  assert.equal(smooth.pass, true)
  const frames = steady(0, 2100)
  frames.splice(50, 2)
  const dropped = summarizeCases([window], { frames, places: [] })[0]
  assert.equal(dropped.withinPercent > 95, true)
  assert.equal(dropped.pass, false)
  assert.equal(dropped.repeatsOverGap, 1)
})

test("overlapping motions in a watched app are one animation", () => {
  const motions = [{ kind: "row", startAt: 100, endAt: 400 }, { kind: "part", startAt: 300, endAt: 600 }, { kind: "row", startAt: 900, endAt: 1200 }]
  assert.deepEqual(observedWindows({ motions }).map(({ kind, endAt, motions: count }) => [kind, endAt, count]), [["part+row", 600, 2], ["row", 1200, 1]])
})

test("text that moves down and back up is a reversal, steady travel is not", () => {
  const window = { startAt: 0, endAt: 100 }
  assert.deepEqual(placeTravel([[0, "a", 100], [16, "a", 90], [32, "a", 70]], window), { reversalPx: 0, largestStepPx: 20 })
  assert.deepEqual(placeTravel([[0, "a", 100], [16, "a", 90], [32, "a", 98]], window), { reversalPx: 8, largestStepPx: 10 })
})

test("a frame that moves the text far more than its neighbours is a snap, a glide over a dropped frame is not", () => {
  const window = { startAt: 0, endAt: 200 }
  const step = 1000 / 60
  assert.deepEqual(placeSnaps([[0, "a", 300], [step, "a", 299], [2 * step, "a", 99], [3 * step, "a", 98]], window).map(({ px }) => px), [199])
  assert.deepEqual(placeSnaps([[0, "a", 300], [step, "a", 280], [4 * step, "a", 220], [5 * step, "a", 200]], window), [])
})
