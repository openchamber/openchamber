import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import "../../packages/web/scripts/register-server-sources.mjs"

const { openHeavyRuns } = await import("../../packages/web/server/lib/heavy-runs/queue.ts")

test("queued stands keep their order across callers and a reservation can be claimed only once", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "oc-heavy-runs-"))
  const first = openHeavyRuns({ dir, pressure: () => null })
  const second = openHeavyRuns({ dir, pressure: () => null })
  t.after(() => { first.close(); second.close(); rmSync(dir, { recursive: true }) })
  first.setCapacity(1)
  assert.equal(second.capacity(), 1)
  const holder = await first.acquire("Build", false, assert.fail)
  const reasons = []
  const oldest = second.acquire("Stand", true, reason => reasons.push(reason))
  const next = first.acquire("Suite", false, reason => reasons.push(reason))
  assert.deepEqual(first.list().map(row => row.state), ["running", "waiting", "waiting"])
  assert.match(reasons[0], /Build/)
  assert.match(reasons[1], /Stand/)
  first.release(holder)
  const reservation = await oldest
  assert.equal(first.claim(reservation), true)
  assert.equal(second.claim(reservation), false)
  assert.equal(first.list()[1].state, "waiting")
  first.release(reservation)
  second.release(await next)
  assert.deepEqual(first.list(), [])
})
