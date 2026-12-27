import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

import { playOrRetry, runScenario, shardOf, warmUpOrRetry } from "./run.mjs"

test("the vocabulary gives each target one definition", () => {
  const vocabulary = readFileSync(new URL("./vocabulary.json", import.meta.url), "utf8")
  const names = [...vocabulary.matchAll(/^  "([^"]+)":/gm)].map((match) => match[1])
  assert.equal(names.length, Object.keys(JSON.parse(vocabulary)).length, "Duplicate vocabulary names silently replace an earlier definition")
})

test("reset failures become scenario results and do not stop later scenarios", async () => {
  const outDir = mkdtempSync(join(tmpdir(), "verify-run-reset-"))
  try {
    let resets = 0
    const stand = {
      reset: async () => {
        resets += 1
        if (resets === 1) return { failure: "Git reset failed; rebuilt the fixture" }
        if (resets === 3) throw new Error("Settings reset failed")
      },
    }
    let pages = 0
    const browser = { newPage: async () => {
      pages += 1
      return {
        client: { send: async () => {} },
        allowDownloads: async () => {},
        screenshot: async () => {},
        dispose: async () => {},
        consoleErrors: [],
        sourceUpdates: [],
      }
    } }
    for (const id of ["recovered", "next", "unrecoverable"]) {
      const result = await runScenario({ scenario: { id, title: id, steps: [] }, stand, browser, outDir, round: 1 })
      assert.equal(result.ok, id === "next")
      if (!result.ok) {
        assert.equal(result.failure.do, "reset")
        assert.equal(result.failure.message, id === "recovered" ? "Git reset failed; rebuilt the fixture" : "Settings reset failed")
      }
      assert.deepEqual(JSON.parse(readFileSync(join(outDir, id, "result.json"), "utf8")), result)
    }
    assert.equal(resets, 3)
    assert.equal(pages, 1)
  } finally {
    rmSync(outDir, { recursive: true, force: true })
  }
})

test("the parts of a sharded selection cover every scenario once and take about equally long", () => {
  const scenarios = Array.from({ length: 40 }, (_, index) => ({ id: `s${index}` }))
  const durations = Object.fromEntries(scenarios.map(({ id }, index) => [id, index % 4 ? 5 : 40]))
  const parts = [1, 2, 3, 4].map((part) => shardOf(scenarios, `${part}/4`, durations))
  assert.deepEqual(parts.flat().map((scenario) => scenario.id).sort(), scenarios.map((scenario) => scenario.id).sort())
  const seconds = parts.map((part) => part.reduce((sum, { id }) => sum + durations[id], 0))
  assert.ok(Math.max(...seconds) - Math.min(...seconds) <= 5, `${seconds}`)
  assert.deepEqual(shardOf(scenarios, "1/1", durations), scenarios)
})

test("a short selection fills only the first parts, and a scenario nobody timed is still played", () => {
  const scenarios = ["a", "b", "new"].map((id) => ({ id }))
  const parts = [1, 2, 3, 4].map((part) => shardOf(scenarios, `${part}/4`, { a: 10, b: 10 }))
  assert.deepEqual(parts, [scenarios, [], [], []])
  assert.deepEqual([1, 2, 3, 4].map((part) => shardOf(scenarios, `${part}/4`, { a: 50, b: 50 }).length), [1, 1, 1, 0])
})

test("a failed warm-up is played again only when failures are retried, and a second failure stops the run", async () => {
  const run = async (outcomes, retry) => {
    let resets = 0
    const play = async () => {
      const outcome = outcomes.shift()
      if (outcome instanceof Error) throw outcome
      return outcome
    }
    const clean = await warmUpOrRetry(play, async () => { resets += 1 }, { retry, log: () => {} })
    return { clean, resets }
  }
  const slow = () => new Error("the app did not show its composer")
  assert.deepEqual(await run([true], true), { clean: true, resets: 0 })
  assert.deepEqual(await run([slow(), true], true), { clean: false, resets: 1 })
  await assert.rejects(run([slow(), true], false), /composer/)
  await assert.rejects(run([slow(), slow()], true), /composer/)
})

test("a shard outside its range is refused", () => {
  for (const shard of ["0/4", "5/4", "2", "a/b", undefined]) assert.throws(() => shardOf([], shard), /--shard takes/)
})

test("a failed scenario is played once more only when asked, and a pass after a failure is flaky", async () => {
  const failure = { step: 3, do: "see", on: "toast", message: "not visible" }
  const plays = (outcomes) => {
    const dirs = []
    return { dirs, play: async (dir) => { dirs.push(dir); return outcomes.shift() } }
  }
  const failed = () => ({ ok: false, failure, dir: "first", artifacts: ["failure.png"] })

  const once = plays([failed()])
  assert.equal((await playOrRetry(once.play, "out", false)).ok, false)
  assert.deepEqual(once.dirs, ["out"])

  const flaky = plays([failed(), { ok: true, failure: null, dir: "second", artifacts: [] }])
  const result = await playOrRetry(flaky.play, "out", true)
  assert.equal(result.ok, true)
  assert.deepEqual(result.flaky, { ...failure, dir: "first", artifacts: ["failure.png"] })
  assert.deepEqual(flaky.dirs, ["out", join("out", "retry")])

  const broken = plays([failed(), { ok: false, failure: { ...failure, step: 4 }, dir: "second", artifacts: [] }])
  const still = await playOrRetry(broken.play, "out", true)
  assert.equal(still.ok, false)
  assert.equal(still.failure.step, 3)
  assert.equal(still.flaky, undefined)

  const green = plays([{ ok: true, failure: null, dir: "first", artifacts: [] }])
  assert.equal((await playOrRetry(green.play, "out", true)).flaky, undefined)
  assert.deepEqual(green.dirs, ["out"])
})
