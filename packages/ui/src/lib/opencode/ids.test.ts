import { describe, expect, test } from "bun:test"
import { ascendingId, ascendingIdCreatedAt, descendingId } from "./ids"

const OPENCODE_ID = /^(msg|ses)_[0-9a-f]{12}[0-9A-Za-z]{14}$/

const later = () => new Promise((resolve) => setTimeout(resolve, 2))

describe("client-minted ids", () => {
  test("message ids count up with time, as OpenCode mints them", async () => {
    const older = ascendingId("msg")
    await later()
    const newer = ascendingId("msg")
    expect(OPENCODE_ID.test(older)).toBe(true)
    expect(OPENCODE_ID.test(newer)).toBe(true)
    expect(older < newer).toBe(true)
  })

  test("session ids count down with time, as OpenCode mints them, so a new session lists first", async () => {
    const older = descendingId("ses")
    await later()
    const newer = descendingId("ses")
    expect(OPENCODE_ID.test(older)).toBe(true)
    expect(OPENCODE_ID.test(newer)).toBe(true)
    expect(newer < older).toBe(true)
    // Within one millisecond the counter keeps the order too.
    const first = descendingId("ses")
    const second = descendingId("ses")
    expect(second <= first).toBe(true)
  })
})

describe("when an id was minted", () => {
  test("reads the creation time back from an ascending id", () => {
    const before = Date.now()
    const createdAt = ascendingIdCreatedAt(ascendingId("msg"))
    expect(createdAt).toBeGreaterThanOrEqual(before)
    expect(createdAt).toBeLessThanOrEqual(Date.now())
  })

  test("places an id from before the clock bits repeated in the earlier cycle", () => {
    // An OpenCode credential made on 22 Oct 2026, read on 4 Dec 2026 and again three years on.
    const id = "cred_1645ad03d001pg8JyxEgMM228b"
    const made = Date.UTC(2026, 9, 22, 16, 3, 55)
    expect(Math.abs((ascendingIdCreatedAt(id, Date.UTC(2026, 11, 4)) ?? 0) - made)).toBeLessThan(1000)
    expect(ascendingIdCreatedAt(id, Date.UTC(2029, 11, 4))).toBeGreaterThan(made)
  })

  test("answers nothing for an id of another shape", () => {
    expect(ascendingIdCreatedAt("work-account")).toBeNull()
  })
})
