// `loop pair SCENARIO --timing`: how long each app takes, on the engine that the landing queue built.
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { cpus, freemem, loadavg } from "node:os"
import { setTimeout as wait } from "node:timers/promises"

/** Seconds of processor time that the page's main thread has used. Chrome counts anew in every document, so this looks ten times a
 * second and adds the documents up. What a page did in the last tenth before it was left can be missing. */
export const meter = async (client, pause = () => wait(100)) => {
  let before = 0, last = 0, over = false
  const read = async () => {
    const { metrics } = await client.send("Performance.getMetrics")
    const now = metrics.find(({ name }) => name === "TaskDuration").value
    if (now < last) before += last
    last = now
    return before + now
  }
  await client.send("Performance.enable", { timeDomain: "threadTicks" })
  await read()
  const looking = (async () => { while (!over) { await read().catch(() => undefined); await pause() } })()
  return { read, stop: async () => { over = true; await looking } }
}

const ENGINE = /^\/(nsh\.[0-9a-f]+\.wasm)$/
/** Names the engine files that the page loads. `read` fetches each from the page's own address and says what it is. */
export const engines = (client) => {
  const seen = new Map()
  client.on("Network.responseReceived", ({ response }) => {
    const [, file] = ENGINE.exec(new URL(response.url).pathname) ?? []
    if (file && response.status === 200) seen.set(file, response.url)
  })
  return async () => Promise.all([...seen].map(async ([file, url]) => {
    const bytes = Buffer.from(await (await fetch(url)).arrayBuffer())
    return { file, sha256: createHash("sha256").update(bytes).digest("hex") }
  }))
}

export const middle = (values) => {
  const sorted = [...values].sort((a, b) => a - b), half = sorted.length >> 1
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2
}

/** The value below which `share` of the values lie, between two of them if need be. */
export const at = (values, share) => {
  const sorted = [...values].sort((a, b) => a - b), place = share * (sorted.length - 1), low = Math.floor(place)
  return sorted[low] + (sorted[Math.min(low + 1, sorted.length - 1)] - sorted[low]) * (place - low)
}

/** Rows of [what, { app: [[round, value]] }, digits], from what each play measured. A step or movement that a play has twice counts twice. */
export const rows = (taken) => {
  const found = new Map()
  const add = (what, digits, kind, round, value) => {
    if (!found.has(what)) found.set(what, [what, {}, digits])
    ;(found.get(what)[1][kind] ??= []).push([round, value])
  }
  for (const [kind, plays] of Object.entries(taken)) for (const [index, { seconds, busy, gaps, steps, round = index + 1 }] of plays.entries()) {
    add("whole scenario, s", 2, kind, round, seconds)
    add("main thread busy, s", 2, kind, round, busy)
    for (const [label, gap] of gaps) add(`longest gap between frames in "${label}", ms`, 0, kind, round, gap)
    for (const [label, ms, used] of steps) {
      add(`step "${label}", ms`, 0, kind, round, ms)
      add(`step "${label}", main thread ms`, 0, kind, round, used)
    }
  }
  return [...found.values()]
}

const aligned = (lines) => {
  const widths = lines[0].map((_, column) => Math.max(...lines.map((line) => line[column].length)))
  return lines.map((line) => `  ${line.map((text, column) => text.padEnd(widths[column])).join("   ").trimEnd()}`)
}

export const table = (taken) => {
  const kinds = Object.keys(taken)
  const cell = (found, digits, plays) => {
    if (!found) return "none"
    const values = found.map(([, value]) => value)
    return `${middle(values).toFixed(digits)} (${at(values, 0.25).toFixed(digits)} to ${at(values, 0.75).toFixed(digits)})${values.length === plays ? "" : `, ${values.length} times`}`
  }
  return aligned([["median (quartiles)", ...kinds], ...rows(taken).map(([what, by, digits]) => [what, ...kinds.map((kind) => cell(by[kind], digits, taken[kind].length))])])
}

/** Fewer rounds than this say nothing: even if all agree, chance does that more often than once in a hundred. */
export const ENOUGH = 8
/** One more, so that a play that failed does not cost the verdict. */
export const PLAYS = ENOUGH + 1
const CHANCE = 0.01
/** Milliseconds by which a version has to be slower before somebody takes a landing back: a twentieth of what the other one takes, but at least 50,
 * which nobody notices, and at most 300, or a scenario of 20 s could lose a second. `--revert MS` says another number. */
export const revertAt = (usual) => Math.min(300, Math.max(50, usual / 20))

/** Between what the true difference lies, in 99 of 100 cases, and its best guess. From the differences of the rounds, by the signed ranks of
 * Wilcoxon: it needs no normal distribution, and one play that stood still for a second cannot decide. Undefined for too few. */
export const range = (differences) => {
  const count = differences.length, sums = [1]
  if (count < ENOUGH) return undefined
  // In how many of the 2^count ways of signs the ranks of one sign add up to each sum.
  for (let rank = 1; rank <= count; rank += 1) for (let sum = rank * (rank + 1) / 2; sum >= rank; sum -= 1) sums[sum] = (sums[sum] ?? 0) + (sums[sum - rank] ?? 0)
  let drop = 0
  for (let ways = sums[0]; ways / 2 ** count <= CHANCE / 2; ways += sums[drop]) drop += 1
  const pairs = differences.flatMap((one, index) => differences.slice(index).map((other) => (one + other) / 2)).sort((a, b) => a - b)
  return { low: pairs[drop - 1], guess: middle(pairs), high: pairs.at(-drop) }
}

/** One line for each thing measured: whether `kind` is faster or slower than `other`, or inside the noise. The apps are compared round by
 * round, because what else the server does changes from one minute to the next. Repetitions within one play share its luck, so a round has one
 * number: their median. Where the noise can hide a loss that somebody would take a landing back for, the line says that and no more: it is an
 * answer about the tool, and another run of it would say the same. */
export const verdicts = (taken, kind, other, { enough = ENOUGH, revert } = {}) => aligned(rows(taken).filter(([, by]) => by[kind] && by[other]).map(([what, by, digits]) => {
  const rounds = (side) => Map.groupBy(by[side], ([round]) => round)
  const theirs = rounds(other)
  const differences = [...rounds(kind)].filter(([round]) => theirs.has(round))
    .map(([round, own]) => middle(own.map(([, value]) => value)) - middle(theirs.get(round).map(([, value]) => value)))
  const found = differences.length < enough ? undefined : range(differences)
  if (!found) return [what, `no verdict: ${differences.length} rounds, and it takes ${enough}`]
  const { low, guess, high } = found
  // A steady difference that is smaller than the last digit gets one more, or it would read as nothing.
  const least = low > 0 ? low : high < 0 ? -high : Infinity, size = (value) => Math.abs(value).toFixed(Number(least.toFixed(digits)) ? digits : digits + 1)
  if (low > 0) return [what, `slower by ${size(guess)} (${size(low)} to ${size(high)})`]
  if (high < 0) return [what, `faster by ${size(guess)} (${size(high)} to ${size(low)})`]
  const unit = what.endsWith(", s") ? 1000 : 1, most = revert ?? revertAt(middle(by[other].map(([, value]) => value)) * unit), limit = `${most.toFixed(0)} ms`
  if (high * unit >= most) return [what, `THE TOOL CANNOT TELL (${size(low)} faster to ${size(high)} slower): a loss of ${limit}, enough to take a landing back, can hide in that`]
  return [what, `inside the noise (${size(low)} faster to ${size(high)} slower), and not slower by ${limit}`]
}))

/** Who plays when. The order changes each round, or the one after a heavy app would always pay for it. Two versions of NSH always play one
 * right after the other, and each is first as often as the other: what the server does meanwhile then meets both. */
export const turns = (sides, round) => {
  if (sides.length === 3) {
    const [first, ...pair] = sides, order = round % 2 ? pair : pair.toReversed()
    return Math.floor((round - 1) / 2) % 2 ? [...order, first] : [first, ...order]
  }
  const shift = (round - 1) % sides.length, order = [...sides.slice(shift), ...sides.slice(0, shift)]
  return Math.floor((round - 1) / sides.length) % 2 ? order.reverse() : order
}

const TRIES = 3
/** Plays that started over on a fresh server before the times no longer count. The goal is none in 60: a server that stopped answering was slow
 * before it, and those plays that came to their end may have met that too. On 26 December it was 2 in 60. */
export const allowed = (openings) => Math.max(1, Math.floor(openings / 30))
/** GiB that programs can still get. */
const freeMemory = () => {
  try { return Number(/^MemAvailable:\s+(\d+)/m.exec(readFileSync("/proc/meminfo", "utf8"))[1]) / 2 ** 20 } catch { return freemem() / 2 ** 30 }
}
/** Plays every scenario `plays` times in each app, one app at a time and in turns. Returns whether every play counts.
 * `play(kind, scenario, more)` plays once, `lost(kind, result)` says that only React's known race at the start went wrong. */
export const takeTimes = async ({ scenarios, sides, plays, play, lost, engine, enough, revert, timeUp = () => false, load = () => loadavg()[0], free = freeMemory, say = console.log }) => {
  let whole = true
  const named = (kind) => engine.names?.[kind] ?? kind
  let stopped = false
  for (const [number, scenario] of scenarios.entries()) {
    if (stopped ||= timeUp()) {
      whole = false
      say(`\n# ${scenario.name}: NOT PLAYED, the 90 minutes that a timing may hold an old base were over. Run loop update and then this one with --only`)
      continue
    }
    say(`\n# ${scenario.name}, ${plays} ${plays === 1 ? "play" : "plays"} of each app, one app at a time`)
    const taken = Object.fromEntries(sides.map((kind) => [kind, []])), notes = {}, loads = [], memory = [], restarts = {}
    let openings = 0
    for (let round = 1; round <= plays && !stopped; round += 1) for (const kind of turns(sides, round)) {
      if (kind === turns(sides, round)[0] && round > 1 && timeUp()) {
        stopped = true
        whole = false
        say(`  STOPPED after ${round - 1} of ${plays} rounds: a timing may hold an old base for 90 minutes. What follows is from these rounds. For more, run loop update and time it again`)
        break
      }
      const more = number + 1 < scenarios.length || round < plays
      let result = await play(kind, scenario, more)
      openings += 1
      for (let again = 1; again < TRIES && (result.server || lost(kind, result)); again += 1) {
        say(result.server ? `  play ${round}  ${named(kind).padEnd(8)}  starts over on a fresh server, the old one stopped answering. ${result.error}${result.stopped ? `, at ${result.stopped.at}` : ""}`
          : "  React left a new chat's folder while it was reading it, so this play starts over")
        if (result.server) restarts[kind] = (restarts[kind] ?? 0) + 1
        result = await play(kind, scenario, more)
        openings += 1
      }
      for (const line of result.said) say(line)
      const { timing } = result, ran = timing?.engines ?? [], wanted = { nsh: engine, before: engine.before }[kind]
      const wrong = result.error ?? (result.messages.length ? `page errors: ${result.messages.join("; ").slice(0, 500)}` : undefined)
        ?? (wanted && !(ran.length === 1 && ran[0].file === wanted.file && ran[0].sha256 === wanted.sha256)
          ? `the page ran ${ran.map(({ file, sha256 }) => `${file} (sha256 ${sha256})`).join(" and ") || "no engine file"} and not the queue's ${wanted.file}` : undefined)
      loads.push(load())
      memory.push(free())
      if (wrong !== undefined) {
        whole = false
        say(`  play ${round}  ${named(kind).padEnd(8)}  does not count: ${wrong}${result.stopped ? `, at ${result.stopped.at}` : ""}`)
        continue
      }
      taken[kind].push({ ...timing, round })
      notes[kind] ??= new Map(result.notes)
      say(`  play ${round}  ${named(kind).padEnd(8)}  ${timing.seconds.toFixed(2)} s, main thread busy ${timing.busy.toFixed(2)} s, server load ${loads.at(-1).toFixed(0)}`)
    }
    say("")
    const lostServers = Object.values(restarts).reduce((sum, count) => sum + count, 0), steady = lostServers <= allowed(openings)
    if (!steady) whole = false
    const during = `server load ${Math.min(...loads).toFixed(0)} to ${Math.max(...loads).toFixed(0)}, ${middle(loads).toFixed(0)} in the middle, on ${cpus().length} cores; ${Math.min(...memory).toFixed(0)} to ${Math.max(...memory).toFixed(0)} GiB of memory free`
    if (sides.every((kind) => taken[kind].length)) {
      const shown = Object.fromEntries(Object.entries(taken).map(([kind, plays]) => [named(kind), plays]))
      for (const line of table(shown)) say(line)
      const said = []
      if (steady) for (const other of ["before", "react"].filter((kind) => sides.includes(kind))) {
        say(`\n  ${named("nsh")} against ${named(other)}${engine.same && other === "before" ? ", THE SAME CODE: what is not inside the noise here is chance or a fault of the measurement" : ""} (${during})`)
        for (const line of verdicts(shown, named("nsh"), named(other), { enough, revert })) { said.push(line); say(line) }
      }
      if (steady) say(`\n  "inside the noise" is no proof that nothing changed: the brackets say how large a difference may still hide. About one line in a hundred is faster or slower by chance.`)
      if (!stopped && said.some((line) => line.includes("CANNOT TELL"))) say(`  "THE TOOL CANNOT TELL" is final for this server. Do not play it again: decide by what the change does, by a profile, or leave it.`)
    } else say("  No table: an app has no play that counts")
    say(`  ${lostServers} of ${openings} openings started over because the app's server stopped answering${lostServers ? `: ${Object.entries(restarts).map(([kind, count]) => `${named(kind)} ${count}`).join(", ")}` : ""}. At most ${allowed(openings)} may`)
    if (!steady) say("  NO VERDICT: that is too many, so these times do not count. Run the same command again. If it happens twice, tell the lab's owner, with this output")
    if (!steady || !sides.every((kind) => taken[kind].length)) say(`  In this run: ${during}`)
    if (taken.nsh?.length) say(`  Every ${engine.names ? named("nsh") : "NSH"} play that counts ran ${engine.file}, sha256 ${engine.sha256}`)
    const [first, ...others] = sides.filter((kind) => notes[kind])
    const differ = [...new Set(sides.flatMap((kind) => [...notes[kind]?.keys() ?? []]))].filter((key) => others.some((kind) => notes[kind].get(key) !== notes[first].get(key)))
    if (differ.length) say(`  The apps did not do the same, so compare these times with care. Different: ${differ.join(", ")}. An ordinary loop pair shows how`)
  }
  return whole
}
