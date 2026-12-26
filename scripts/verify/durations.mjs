#!/usr/bin/env node
// Writes durations.json: how many seconds each scenario took in the runs given
// as artifact folders. `--shard` splits a selection by it.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import process from "node:process"

import { splitByWeight } from "../lib/shard.mjs"

const HERE = dirname(fileURLToPath(import.meta.url))
const TARGET = join(HERE, "durations.json")
// The parts a pull request plays the net in (behavior-net in oc-review.yml).
const PARTS = 24
// How much longer than need be the longest part may get before the file is rewritten.
const TOLERATED = 1.15

export const readDurations = () => existsSync(TARGET) ? JSON.parse(readFileSync(TARGET, "utf8")) : {}

/** The median, for a scenario nobody timed yet. */
export const usualSeconds = (durations) => {
  const seconds = Object.values(durations).sort((a, b) => a - b)
  return seconds[Math.floor(seconds.length / 2)] ?? 1
}

/** Whole seconds per scenario that passed, averaged over the runs, sorted by id. */
export const measureDurations = (results) => {
  const seconds = new Map()
  for (const result of results) if (result.ok) seconds.set(result.id, [...seconds.get(result.id) ?? [], result.seconds])
  return Object.fromEntries([...seconds].sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([id, values]) => [id, Math.max(1, Math.round(values.reduce((sum, value) => sum + value, 0) / values.length))]))
}

const longestPart = (ids, planned, measured) => {
  const usual = usualSeconds(planned)
  return Math.max(...splitByWeight(ids, PARTS, (id) => planned[id] ?? usual).map((part) => part.reduce((sum, id) => sum + measured[id], 0)))
}

/**
 * The recorded durations while a split by them stays close to the best one,
 * else the measured ones. Every night measures a little differently; only a
 * split that got worse is worth a pull request.
 */
export const refreshDurations = (recorded, measured) => {
  const ids = Object.keys(measured)
  if (!ids.length) return recorded
  if (longestPart(ids, recorded, measured) <= longestPart(ids, measured, measured) * TOLERATED) return recorded
  return Object.fromEntries(Object.entries({ ...recorded, ...measured }).sort(([a], [b]) => (a < b ? -1 : 1)))
}

const main = () => {
  const folders = process.argv.slice(2)
  if (!folders.length) throw new Error("Usage: node scripts/verify/durations.mjs <run artifacts folder>...")
  const results = folders.flatMap((folder) => readdirSync(folder, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name === "result.json")
    .map((entry) => JSON.parse(readFileSync(join(entry.parentPath, entry.name), "utf8"))))
  const known = new Set(readdirSync(join(HERE, "zones")).filter((file) => file.endsWith(".json"))
    .map((file) => JSON.parse(readFileSync(join(HERE, "zones", file), "utf8")))
    .flatMap((zone) => zone.features.flatMap((feature) => feature.scenarios.map((scenario) => `${zone.zone}.${feature.id}.${scenario.id}`))))
  const recorded = Object.fromEntries(Object.entries(readDurations()).filter(([id]) => known.has(id)))
  const next = refreshDurations(recorded, measureDurations(results.filter((result) => known.has(result.id))))
  if (next === recorded) {
    console.log("durations.json still splits the net evenly")
    return
  }
  writeFileSync(TARGET, `${JSON.stringify(next, null, 2)}\n`)
  console.log(`durations.json: ${Object.keys(next).length} scenarios`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { main() } catch (error) { console.error(`[verify] ${error.message}`); process.exitCode = 2 }
}
