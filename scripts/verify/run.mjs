#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import process from "node:process"

import { startBrowser } from "./browser.mjs"
import { babelSnapshot } from "./babel-snapshot.mjs"
import { createSelector, diffMap, keepingChangedFiles, listChangedFiles, readMapAt, readRecordedRequests, workingTreeFiles } from "./changed.mjs"
import { DEFAULT_MODEL, attachKeptStand, startStand, prepareStandTools } from "./stand.mjs"
import { enterNamespace } from "./namespace.mjs"
import { createGuardReader, describeHostedRequests } from "./guard.mjs"
import { acquireSlot } from "./slots.mjs"
import { acquireMacHeavyJob } from "../lib/mac-check-coordination.mjs"
import { parseShard, splitByWeight } from "../lib/shard.mjs"
import { readDurations, usualSeconds } from "./durations.mjs"
import { ACTION_NAMES, runStep } from "./steps.mjs"
import { prioritizeWindowsProcess } from "./windows-priority.mjs"

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(HERE, "../..")

const HELP = `Usage: bun run verify -- [selection...] [options]

Starts an isolated dev instance on free ports, runs the selected scenarios in
headless Chrome, and exits non-zero when any of them fails.

Selection: a zone (composer), a feature (composer.send) or one scenario
(composer.send.enter). Nothing selected runs every scenario.

Options:
  --changed         Select the scenarios whose sources the change touches:
                    files changed since the branch left origin/main, with
                    uncommitted and new ones. Prints why each file selects
                    what it does, and the changed files no scenario covers
  --base <ref>      With --changed: compare with <ref> instead; A..B takes
                    the files changed between two commits only
  --list            Print the feature map for the selection and exit
  --repeat <n>      Run the selection n times in the same stand
  --retry-failed    Play a failed scenario once more; one that then passes is
                    reported as flaky and does not fail the run
  --shard <k>/<n>   Run the k-th of n parts of about equal length, so n
                    machines play the selection between them. A short
                    selection fills only the first parts
  --out <dir>       Artifacts directory (default: tmp/verify/<time>)
  --keep            Keep the stand running after the run; prints how to attach
  --cold            Ignore the local Babel snapshot and rebuild it on success
  --attach <file>   Reuse a stand kept by --keep (its stand.json)
  --service         Run the server the way the desktop app does: in its own
                    process, under Electron as Node, through the desktop
                    service entry
  --headed          Show the browser window
  --chrome <path>   Chrome executable
  --help            Show this help`

const parseArgs = (argv) => {
  const options = { selection: [], changed: false, base: null, list: false, repeat: 1, retryFailed: false, shard: null, out: null, keep: false, attach: null, headed: false, chrome: null }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (value === "--help") { console.log(HELP); process.exit(0) }
    else if (value === "--changed") options.changed = true
    else if (value === "--base") options.base = argv[++index]
    else if (value === "--list") options.list = true
    else if (value === "--repeat") {
      options.repeat = Number(argv[++index])
      if (!Number.isInteger(options.repeat) || options.repeat < 1) throw new Error("--repeat takes a whole number of at least 1")
    }
    else if (value === "--retry-failed") options.retryFailed = true
    else if (value === "--shard") options.shard = argv[++index]
    else if (value === "--out") options.out = resolve(argv[++index])
    else if (value === "--keep") options.keep = true
    else if (value === "--cold") options.cold = true
    else if (value === "--attach") options.attach = resolve(argv[++index])
    else if (value === "--headed") options.headed = true
    else if (value === "--service") process.env.OPENCHAMBER_VERIFY_SERVICE = "1"
    else if (value === "--chrome") options.chrome = argv[++index]
    else if (value.startsWith("--")) throw new Error(`Unknown option: ${value}`)
    else options.selection.push(value)
  }
  if (options.changed && options.selection.length) throw new Error("--changed picks the scenarios itself; leave out the selection")
  if (options.base && !options.changed) throw new Error("--base goes with --changed")
  if (options.attach && options.cold) throw new Error("--cold needs a fresh stand; remove --attach")
  return options
}

const loadMap = () => {
  const vocabulary = JSON.parse(readFileSync(join(HERE, "vocabulary.json"), "utf8"))
  const zones = readdirSync(join(HERE, "zones")).filter((file) => file.endsWith(".json")).sort()
    .map((file) => JSON.parse(readFileSync(join(HERE, "zones", file), "utf8")))
  const scenarios = []
  const problems = []
  for (const zone of zones) {
    for (const source of zone.sources) {
      if (!existsSync(join(REPO_ROOT, source))) problems.push(`${zone.zone}: source ${source} does not exist`)
    }
    for (const feature of zone.features) {
      for (const source of feature.sources ?? []) {
        if (!existsSync(join(REPO_ROOT, source))) problems.push(`${zone.zone}.${feature.id}: source ${source} does not exist`)
      }
      for (const scenario of feature.scenarios) {
        const id = `${zone.zone}.${feature.id}.${scenario.id}`
        scenarios.push({ ...scenario, id, zone, feature })
        for (const [index, step] of scenario.steps.entries()) {
          if (!ACTION_NAMES.includes(step.do)) problems.push(`${id} step ${index + 1}: unknown step "${step.do}"`)
          if (step.on && !vocabulary[step.on]) problems.push(`${id} step ${index + 1}: "${step.on}" is not in the vocabulary`)
          if (step.to?.on && !vocabulary[step.to.on]) problems.push(`${id} step ${index + 1}: "${step.to.on}" is not in the vocabulary`)
        }
      }
    }
  }
  if (problems.length) throw new Error(`The feature map has errors:\n  ${problems.join("\n  ")}`)
  return { vocabulary, zones, scenarios }
}

const select = (scenarios, selection) => {
  if (selection.length === 0) return scenarios
  const chosen = scenarios.filter((scenario) => selection.some((name) => scenario.id === name || scenario.id.startsWith(`${name}.`)))
  const unknown = selection.filter((name) => !scenarios.some((scenario) => scenario.id === name || scenario.id.startsWith(`${name}.`)))
  if (unknown.length) throw new Error(`No scenario matches: ${unknown.join(", ")}. Run with --list to see the map.`)
  return chosen
}

/** The scenarios the change touches, after printing which file led to which features and which no scenario covers. */
const selectChanged = ({ zones, vocabulary }, scenarios, base) => {
  const changed = listChangedFiles(REPO_ROOT, base)
  const mapChanges = diffMap(readMapAt(REPO_ROOT, changed.from), changed.to ? readMapAt(REPO_ROOT, changed.to) : { zones, vocabulary })
  const explained = createSelector(zones, keepingChangedFiles(workingTreeFiles(REPO_ROOT), changed.files), readRecordedRequests(REPO_ROOT)).explain(changed.files, mapChanges)
  const ids = new Set(explained.flatMap((entry) => entry.features))
  const chosen = scenarios.filter((scenario) => ids.has(`${scenario.zone.zone}.${scenario.feature.id}`))
  const of = (reason) => explained.filter((entry) => entry.reason === reason)
  console.log(`${changed.files.length} files changed against ${changed.label}`)
  for (const entry of [...of("net"), ...of("shared"), ...of("scenarios"), ...of("vocabulary"), ...of("server"), ...of("listed"), ...of("imported"), ...of("routes")]) {
    const why = {
      net: "the net's runner or fixtures: every scenario",
      scenarios: entry.features.length ? `changed scenarios of ${entry.features.join(", ")}` : "no scenario changed",
      vocabulary: entry.features.length ? `a changed selector used by ${entry.features.join(", ")}` : "no selector a scenario uses changed",
      shared: `imported by the sources of ${entry.importers} of ${entry.total} features, more than half: every scenario`,
      listed: `listed in the sources of ${entry.features.join(", ")}`,
      imported: `imported by the sources of ${entry.features.join(", ")}`,
      server: "the server's own wiring: every scenario",
      routes: `serves requests of ${entry.features.join(", ")} (through ${entry.routeFiles?.map((routeFile) => routeFile.replace("packages/web/server/", "")).join(", ")})`,
    }[entry.reason]
    console.log(`  ${entry.file}\n    ${why}`)
  }
  const uncovered = of("uncovered")
  if (uncovered.length) console.log(`\nNo scenario covers ${uncovered.length} changed app files; the net does not check them:\n${uncovered.map((entry) => `  ${entry.file}`).join("\n")}`)
  const notApp = of("not-app")
  if (notApp.length) console.log(`\n${notApp.length} changed files are not app code (tests, docs, outside packages/): ${notApp.map((entry) => entry.file).join(", ")}`)
  console.log(`\n${chosen.length} of ${scenarios.length} scenarios selected`)
  return chosen
}

// A stand spends about this long starting and warming up, so a part shorter
// than this costs a machine more than it saves.
const WORTH_A_STAND_SECONDS = 60

/**
 * Part `k` of `n`, split by how long each scenario took when last recorded
 * (durations.json). A selection too short for `n` stands fills only the first
 * parts and leaves the others empty.
 */
export const shardOf = (scenarios, shard, durations = readDurations()) => {
  const { part, parts } = parseShard(shard)
  const usual = usualSeconds(durations)
  const secondsOf = (scenario) => durations[scenario.id] ?? usual
  const total = scenarios.reduce((sum, scenario) => sum + secondsOf(scenario), 0)
  const filled = Math.min(parts, Math.max(1, Math.ceil(total / WORTH_A_STAND_SECONDS)))
  return splitByWeight(scenarios, filled, secondsOf)[part - 1] ?? []
}

const printMap = (zones, chosen) => {
  const ids = new Set(chosen.map((scenario) => scenario.id))
  for (const zone of zones) {
    const features = zone.features.filter((feature) => feature.scenarios.some((scenario) => ids.has(`${zone.zone}.${feature.id}.${scenario.id}`)))
    if (!features.length) continue
    console.log(`\n${zone.zone}: ${zone.name}\n  code: ${zone.sources.join(", ")}`)
    for (const feature of features) {
      console.log(`\n  ${zone.zone}.${feature.id}: ${feature.name}${feature.sources ? `\n    code:  ${feature.sources.join(", ")}` : ""}\n    what:  ${feature.what}\n    reach: ${feature.reach}\n    proof: ${feature.proof}`)
      for (const scenario of feature.scenarios) console.log(`    - ${scenario.id} [${scenario.kind}] ${scenario.title}`)
    }
  }
}

const WARMUP = [
  { do: "session.create", as: "s", title: "Warm-up" },
  { do: "session.send", session: "s", prompt: "Так, виправ у retry.ts." },
  { do: "open", session: "s" },
  { do: "see", on: "chat.answer", text: "Змінені файли", timeout: 90 },
  { do: "click", on: "panel.surface", surface: "git" },
  { do: "click", on: "git.file", text: "retry.ts", timeout: 60 },
  { do: "see", on: "diff.added", timeout: 60 },
  { do: "click", on: "panel.surface", surface: "editor" },
  { do: "see", on: "files.row", path: "src", timeout: 60 },
]

const warmUp = async ({ stand, browser, vocabulary, outDir }) => {
  const page = await browser.newPage()
  const ctx = { page, stand, vocabulary, vars: { project: stand.project }, background: [], defaultModel: DEFAULT_MODEL }
  try {
    for (const step of WARMUP) await runStep(step, ctx)
  } catch (error) {
    const shot = join(outDir, "warm-up-failure.png")
    const shown = await page.screenshot(shot).then(() => `\n     ${relative(REPO_ROOT, shot)}`, () => "")
    const errors = [...new Set(page.consoleErrors)].slice(0, 5).map((line) => `\n     page error: ${line}`).join("")
    throw new Error(`The warm-up failed: ${error.message}${shown}${errors}`, { cause: error })
  } finally {
    await page.dispose()
  }
}

/**
 * A cold first load can outlast the wait for the composer on a busy runner.
 * With `retry` the warm-up gets the second try a scenario gets, on modules the
 * first one already compiled. A second failure stops the run.
 */
export const warmUpOrRetry = async (play, reset, { retry, log }) => {
  try {
    return await play()
  } catch (error) {
    if (!retry) throw error
    log(`the warm-up failed and is played again: ${error.message}`)
    const again = await reset()
    if (again?.failure) throw new Error(again.failure)
    await play()
    return false
  }
}

const stamp = () => new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)

const chargeHosted = (result, requests) => {
  if (!requests.length) return
  result.ok = false
  result.hosted = true
  result.failure = { step: result.failure?.step ?? null, do: "hosted model", on: null, message: describeHostedRequests(requests) }
}

export const runScenario = async ({ scenario, stand, browser, vocabulary, outDir, round, hostedRequests = () => [] }) => {
  const dir = join(outDir, round > 1 ? `round-${round}` : "", scenario.id)
  mkdirSync(dir, { recursive: true })
  const startedAt = Date.now()
  const result = { id: scenario.id, title: scenario.title, ok: true, seconds: 0, failure: null, artifacts: [], sourceUpdates: [], pageErrors: [], requests: [], dir: relative(REPO_ROOT, dir) }
  try {
    const reset = await stand.reset()
    if (reset?.failure) throw new Error(reset.failure)
  } catch (error) {
    result.ok = false
    result.failure = { step: null, do: "reset", on: null, message: error.message }
    chargeHosted(result, hostedRequests())
    result.seconds = Math.round((Date.now() - startedAt) / 100) / 10
    writeFileSync(join(dir, "result.json"), JSON.stringify(result, null, 2))
    return result
  }
  const page = await browser.newPage()
  await page.client.send("Page.addScriptToEvaluateOnNewDocument", { source: "try { localStorage.setItem('pwa-install-toast-dismissed', 'true') } catch {}" })
  await page.client.send("Browser.grantPermissions", { permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"], origin: stand.uiUrl, browserContextId: page.browserContextId }).catch(() => undefined)
  const downloadDir = join(dir, "downloads")
  await page.allowDownloads(downloadDir)
  const ctx = { page, stand, vocabulary, vars: { project: stand.project }, background: [], requests: new Set(), dir, downloadDir, shots: 0, artifacts: result.artifacts, defaultModel: DEFAULT_MODEL }
  for (const [index, step] of scenario.steps.entries()) {
    try {
      await runStep(step, ctx)
    } catch (error) {
      result.ok = false
      result.failure = { step: index + 1, do: step.do, on: step.on ?? null, message: error.message }
      break
    }
  }
  try {
    const name = result.ok ? "end.png" : "failure.png"
    await page.screenshot(join(dir, name))
    ctx.artifacts.push(name)
  } catch {
    result.artifacts.push("no screenshot: the page did not answer")
  }
  for (const task of ctx.background) task.stop()
  await Promise.all(ctx.background.map((task) => task.done))
  result.pageErrors = [...new Set(page.consoleErrors)].slice(0, 5)
  result.sourceUpdates = [...new Set(page.sourceUpdates)]
  result.requests = [...new Set([...(page.apiRequests ?? []), ...ctx.requests])].sort()
  if (result.ok && result.sourceUpdates.length) {
    result.ok = false
    result.failure = { step: null, do: "page", on: null, message: "the page reloaded or hot-updated during the scenario, so its result does not count; rerun it with the source unchanged" }
  }
  await page.dispose()
  chargeHosted(result, hostedRequests())
  result.seconds = Math.round((Date.now() - startedAt) / 100) / 10
  writeFileSync(join(dir, "result.json"), JSON.stringify(result, null, 2))
  return result
}

const describeFailure = (failure) => `${failure.step ? `step ${failure.step} ` : ""}${failure.do}${failure.on ? ` ${failure.on}` : ""}: ${failure.message}`

/**
 * One scenario's result from `play(outDir)`. With `retryFailed` a failed
 * scenario is played once more into `retry/`; when that passes, the result is
 * the passing one with the first failure kept as `flaky`.
 */
export const playOrRetry = async (play, outDir, retryFailed) => {
  const first = await play(outDir)
  if (first.ok || first.hosted || !retryFailed) return first
  const again = await play(join(outDir, "retry"))
  if (again.hosted) return again
  return again.ok ? { ...again, flaky: { ...first.failure, dir: first.dir, artifacts: first.artifacts } } : first
}

const main = async () => {
  prioritizeWindowsProcess()
  const options = parseArgs(process.argv.slice(2))
  const { vocabulary, zones, scenarios } = loadMap()
  const selected = options.changed ? selectChanged({ zones, vocabulary }, scenarios, options.base) : select(scenarios, options.selection)
  const chosen = options.shard ? shardOf(selected, options.shard) : selected
  if (options.shard) console.log(`[verify] part ${options.shard}: ${chosen.length} of ${selected.length} scenarios`)
  if (options.list) {
    printMap(zones, chosen)
    console.log(`\n${chosen.length} scenarios`)
    return 0
  }
  if (chosen.length === 0) {
    console.log("[verify] nothing to run")
    return 0
  }
  if (process.platform === "linux" && options.attach) throw new Error("--attach does not work on Linux: a kept stand runs in a network namespace of its own")
  using coordination = { [Symbol.dispose]: await acquireMacHeavyJob("verify") }
  await prepareStandTools()
  const handedOver = await enterNamespace()
  if (handedOver !== null) return handedOver
  const outDir = options.out ?? join(REPO_ROOT, "tmp/verify", stamp())
  mkdirSync(outDir, { recursive: true })
  const log = (message) => console.log(`[verify] ${message}`)
  const startedAt = Date.now()
  let browser = null
  let browserStarting = null
  let stopStand = async () => undefined
  let stopping = null
  const stopAll = () => {
    stopping ??= (async () => {
      try {
        const running = browser ?? await browserStarting?.catch(() => null)
        browser = null
        browserStarting = null
        await running?.stop()
      } finally {
        await stopStand()
      }
    })().finally(() => { stopping = null })
    return stopping
  }
  let starting = null
  let exiting = false
  for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143]]) {
    process.on(signal, () => {
      if (exiting) return
      exiting = true
      void (async () => {
        try { await stopAll() } finally {
          await starting?.catch(() => undefined)
          await stopAll()
        }
      })().then(() => process.exit(code), (error) => { console.error(`[verify] cleanup failed: ${error.message}`); process.exit(2) })
    })
  }
  const results = []
  let snapshot
  let stand
  // Before the stand's home goes away. An entry is keyed by the module's code, so
  // what a failed run compiled is as good as a green one's. After --cold only a
  // green run replaces the old snapshot.
  let kept = false
  const keepCompiled = () => {
    if (kept || !stand || options.keep || exiting) return
    kept = true
    if (!options.cold || (results.length > 0 && results.every((result) => result.ok))) snapshot?.stage(stand.home)
  }
  let releaseSlot = () => undefined
  try {
    if (!options.attach) {
      releaseSlot = await acquireSlot({ log })
      snapshot = babelSnapshot({ scope: "verify", cold: options.cold, log })
    }
    starting = options.attach
      ? attachKeptStand(JSON.parse(readFileSync(options.attach, "utf8")))
      : startStand({ log, logsDir: join(outDir, "logs"), snapshot, onStop: (stop) => { stopStand = stop } })
    stand = await starting
    const standFile = join(outDir, "stand.json")
    if (!options.attach) writeFileSync(standFile, JSON.stringify(stand.describe(), null, 2))
    log(`stand ready after ${Math.round((Date.now() - startedAt) / 1000)}s; ${chosen.length} scenarios × ${options.repeat}; warming up`)
    const hostedRequests = createGuardReader(stand.describe().guardLog)
    const refuseHosted = (when) => {
      const requests = hostedRequests()
      if (requests.length) throw new Error(`${when} ${describeHostedRequests(requests)}`)
    }
    browserStarting = startBrowser({ chrome: options.chrome, headed: options.headed, onSpawn: stand.trackProcess })
    browser = await browserStarting
    const reset = await stand.reset()
    if (reset?.failure) throw new Error(reset.failure)
    await warmUpOrRetry(() => warmUp({ stand, browser, vocabulary, outDir }), () => stand.reset(), { retry: options.retryFailed, log })
    refuseHosted("The warm-up")
    log(`warmed up after ${Math.round((Date.now() - startedAt) / 1000)}s`)
    for (let round = 1; round <= options.repeat; round += 1) {
      for (const scenario of chosen) {
        const result = await playOrRetry((dir) => runScenario({ scenario, stand, browser, vocabulary, outDir: dir, round, hostedRequests }), outDir, options.retryFailed)
        if (result.flaky) console.log(`FLAKY ${scenario.id}: failed, then passed when played again\n     ${describeFailure(result.flaky)}${result.flaky.artifacts.length ? `\n     ${result.flaky.dir}/${result.flaky.artifacts.at(-1)}` : ""}`)
        result.round = round
        results.push(result)
        const line = `${result.ok ? "PASS" : "FAIL"} ${scenario.id} (${result.seconds}s)`
        const changed = result.sourceUpdates.length ? `\n     the source changed during this scenario: ${result.sourceUpdates.join(", ")}` : ""
        const artifact = result.artifacts.length ? `\n     ${result.dir}/${result.artifacts.at(-1)}` : ""
        console.log(result.ok ? line : `${line}\n     ${describeFailure(result.failure)}${artifact}${changed}`)
      }
    }
    await browser.stop()
    browser = null
    browserStarting = null
    // Work in the background can still ask a model until the server is down.
    keepCompiled()
    if (!options.keep) await stopAll()
    const late = hostedRequests()
    if (late.length) {
      results.push({ id: "after the last scenario", ok: false, hosted: true, failure: { step: null, do: "hosted model", on: null, message: describeHostedRequests(late) } })
      console.log(`FAIL after the last scenario\n     ${describeHostedRequests(late)}`)
    }
    const failedCount = results.filter((result) => !result.ok).length
    const totalSeconds = Math.round((Date.now() - startedAt) / 1000)
    const flaky = results.filter((result) => result.flaky).map((result) => result.id)
    writeFileSync(join(outDir, "summary.json"), JSON.stringify({ passed: results.length - failedCount, failed: failedCount, flaky, seconds: totalSeconds, results }, null, 2))
    log(`${results.length - failedCount} passed${flaky.length ? ` (${flaky.length} flaky: ${flaky.join(", ")})` : ""}, ${failedCount} failed in ${totalSeconds}s; artifacts in ${relative(REPO_ROOT, outDir)}`)
    if (options.keep && !options.attach) {
      log(`the stand keeps running at ${stand.uiUrl}; run more with --attach ${relative(REPO_ROOT, standFile)}; Ctrl-C stops it`)
      await new Promise(() => undefined)
    }
  } finally {
    keepCompiled()
    try { await stopAll() } finally {
      snapshot?.finish(!exiting)
      releaseSlot()
    }
  }
  return results.some((result) => !result.ok) ? 1 : 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().then((code) => { process.exitCode = code }, (error) => {
    console.error(`[verify] ${error.message}`)
    process.exitCode = 2
  })
}
