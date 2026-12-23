// node --test tools/nsh-lab/loop/tests/test_held.mjs
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import vm from "node:vm"

const FRAME = 16.625

/** A page with just what the clock touches. `native` counts what reaches the browser's own clock. */
const page = () => {
  const native = { frames: [], timers: new Map(), at: 1000.4 }, errors = []
  let next = 1
  class Animation {
    constructor() { Object.assign(this, { playState: "running", playbackRate: 1, currentTime: 40, timeline: new DocumentTimeline() }) }
  }
  class DocumentTimeline {}
  const animations = []
  const window = {
    Date, MessageChannel, DocumentTimeline, Event: class { get timeStamp() { return 5 } },
    MutationObserver: class { observe() {} },
    performance: { now: () => native.at, timeOrigin: 0 },
    // Held, the browser goes on drawing: all callbacks of a frame in one turn, each with its promises finished.
    requestAnimationFrame: (run) => { if (native.draws) setImmediate(run, native.at); else native.frames.push(run); return next++ },
    cancelAnimationFrame: () => {},
    setTimeout: (run, ms) => { native.timers.set(next, { run, ms }); return next++ },
    clearTimeout: (id) => native.timers.delete(id),
    document: { getAnimations: () => animations, querySelectorAll: () => [] },
    reportError: (error) => errors.push(error.message),
  }
  window.window = window
  class Element {
    constructor() { Object.assign(this, { isConnected: true, scrollLeft: 0, scrollTop: 0, parentElement: null }) }
    getRootNode() { return {} }
    scrollTo({ top, behavior }) { assert.equal(behavior, "instant"); this.scrollTop = Math.min(top, 900) }
  }
  window.Element = Element
  vm.runInNewContext(readFileSync(new URL("../held-clock.js", import.meta.url), "utf8"), window)
  const hold = window.__clock.hold
  window.__clock.hold = () => { native.draws = true; hold() }
  return { window, native, errors, animations, Animation, Element }
}

test("until it is held, the page runs on the browser's clock", () => {
  const { window, native } = page()
  const seen = []
  assert.equal(window.performance.now(), 1000.4)
  window.requestAnimationFrame((at) => seen.push(["frame", at]))
  window.setTimeout((word) => seen.push(["timer", word]), 50, "late")
  native.frames[0](1016)
  const [{ run, ms }] = native.timers.values()
  assert.equal(Math.round(ms), 50)
  run()
  assert.deepEqual(seen, [["frame", 1016], ["timer", "late"]])
})

test("held, time passes only in frames, timers fire in order at their own time, then the frame callbacks", async () => {
  const { window, native } = page(), seen = []
  const tell = (name) => () => seen.push([name, window.performance.now() - 1001])
  window.setTimeout(tell("before"), 5)
  window.__clock.hold()
  assert.equal(native.timers.size, 0)
  window.setTimeout(tell("second"), 12)
  window.setTimeout(tell("first"), 3)
  window.clearTimeout(window.setTimeout(tell("cancelled"), 1))
  window.requestAnimationFrame((at) => { seen.push(["frame", at - 1001]); window.requestAnimationFrame(tell("next frame")) })
  native.at = 9000
  assert.equal(window.performance.now(), 1001)
  assert.equal(await window.__clock.frame(FRAME), 1001 + FRAME)
  assert.deepEqual(seen.map(([name]) => name), ["first", "before", "second", "frame"])
  assert.deepEqual([seen[0][1], seen[2][1], seen[3][1]], [3, 12, FRAME])
  await window.__clock.frame(FRAME)
  assert.deepEqual(seen.at(-1), ["next frame", 2 * FRAME])
})

test("held, an interval keeps its pace and Date and event times go along", async () => {
  const { window } = page()
  window.__clock.hold()
  const ticks = [], from = window.Date.now()
  const id = window.setInterval(() => ticks.push(window.performance.now() - 1001), 10)
  for (let frame = 0; frame < 8; frame += 1) await window.__clock.frame(FRAME)
  assert.deepEqual(ticks, [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130])
  assert.equal(window.Date.now() - from, 133)
  assert.equal(new window.Event().timeStamp, 1001 + 8 * FRAME)
  window.clearInterval(id)
  await window.__clock.frame(FRAME)
  assert.equal(ticks.length, 13)
})

test("held, an animation goes on from wherever it is, at its own rate", async () => {
  const { window, animations, Animation } = page()
  const running = new Animation(), fast = Object.assign(new Animation(), { playbackRate: 2, currentTime: 10 }), scrolled = Object.assign(new Animation(), { timeline: {} })
  animations.push(running, fast, scrolled)
  window.__clock.hold()
  await window.__clock.frame(FRAME)
  assert.deepEqual([running.currentTime, fast.currentTime, scrolled.currentTime], [40 + FRAME, 10 + 2 * FRAME, 40])
  // The app replaces a move by one that goes on in its middle, and pauses the other for a while.
  animations[0] = Object.assign(new Animation(), { currentTime: 90 })
  fast.playState = "paused"
  await window.__clock.settle()
  assert.equal(animations[0].currentTime, 90)
  await window.__clock.frame(FRAME)
  assert.deepEqual([animations[0].currentTime, fast.currentTime], [90 + FRAME, 10 + 2 * FRAME])
  fast.playState = "running"
  await window.__clock.frame(FRAME)
  assert.equal(fast.currentTime, 10 + 4 * FRAME)
})

test("held, an animation that starts in a frame stands at its start there", async () => {
  const { window, animations, Animation } = page()
  window.__clock.hold()
  window.setTimeout(() => animations.push(Object.assign(new Animation(), { currentTime: 0 })), 5)
  await window.__clock.frame(FRAME)
  assert.equal(animations[0].currentTime, 0)
  await window.__clock.frame(FRAME)
  assert.equal(animations[0].currentTime, FRAME)
})

test("held, a smooth scroll takes frames, ends where it should, and gives way to another scroll", async () => {
  const { window, Element } = page(), box = new Element(), other = new Element()
  window.__clock.hold()
  box.scrollTo({ top: 5000, behavior: "smooth" })
  other.scrollTo({ top: 400, behavior: "smooth" })
  assert.equal(box.scrollTop, 0)
  const way = []
  for (let frame = 0; frame < 34; frame += 1) {
    if (frame === 5) other.scrollTop = 7
    await window.__clock.frame(FRAME)
    way.push(box.scrollTop)
  }
  assert.equal(way[0], 0)
  assert.ok(way.every((at, frame) => !frame || at >= way[frame - 1]))
  // 900 px take 500 ms in Chrome, and 774 of them half of that.
  assert.ok(Math.abs(way[15] - 774.5) < 3, String(way[15]))
  assert.ok(way[30] < 900 && way[31] === 900)
  assert.equal(other.scrollTop, 7)
})

test("held, a frame callback's promises are done before the next callback", async () => {
  const { window } = page(), seen = []
  window.__clock.hold()
  window.requestAnimationFrame(() => { void Promise.resolve().then(() => seen.push("promise")).then(() => seen.push("its promise")) })
  window.requestAnimationFrame(() => seen.push("second"))
  await window.__clock.frame(FRAME)
  assert.deepEqual(seen, ["promise", "its promise", "second"])
})

test("held, one failing callback is reported and the rest still run", async () => {
  const { window, errors } = page()
  let ran = false
  window.__clock.hold()
  window.requestAnimationFrame(() => { throw new Error("broken") })
  window.requestAnimationFrame(() => { ran = true })
  await window.__clock.frame(FRAME)
  assert.deepEqual([errors, ran], [["broken"], true])
})
