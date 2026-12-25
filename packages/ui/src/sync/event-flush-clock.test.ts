import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test"
import { BACKGROUND_WINDOW_MS, createEventFlushClock } from "./event-flush-clock"

const flushes: number[] = []
let clock: ReturnType<typeof createEventFlushClock>

beforeEach(() => {
  jest.useFakeTimers()
  flushes.length = 0
  clock = createEventFlushClock(() => { flushes.push(Date.now()); clock.flushed() })
  clock.flushed()
})
afterEach(() => { jest.useRealTimers() })

describe("createEventFlushClock", () => {
  test("holds text nobody sees for the background window", () => {
    clock.schedule("background", false)
    jest.advanceTimersByTime(BACKGROUND_WINDOW_MS - 1)
    expect(flushes).toHaveLength(0)
    jest.advanceTimersByTime(1)
    expect(flushes).toHaveLength(1)
  })

  test("a status arriving after such text keeps its own window", () => {
    clock.schedule("background", false)
    clock.schedule("window", false)
    jest.advanceTimersByTime(100)
    expect(flushes).toHaveLength(1)
    jest.advanceTimersByTime(BACKGROUND_WINDOW_MS)
    expect(flushes).toHaveLength(1)
  })

  test("such text does not put off a status already waiting", () => {
    clock.schedule("window", false)
    clock.schedule("background", false)
    jest.advanceTimersByTime(100)
    expect(flushes).toHaveLength(1)
  })
})
