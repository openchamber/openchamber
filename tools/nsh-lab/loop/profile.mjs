// Puts names into the CPU profiles of a pair, and prints where each app spent its time.
//   node profile.mjs OUT RUNTIME KIND=SITE...
// Without a SITE the wasm files of that app were compiled from other Rust than RUNTIME.
// side.mjs left SCENARIO.KIND.cpuprofile in OUT. RUNTIME is what the wasm files were cut from (wasm-names.mjs). The queue's is
// compressed (.zst) and is unpacked only in memory.
import { spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import process from "node:process"
import { pathToFileURL } from "node:url"
import { gzipSync, zstdDecompressSync } from "node:zlib"
import { match, parse } from "./wasm-names.mjs"

const TOP = 25, PARTS = 15
// The least share of the main module that must agree with the runtime. In the few functions that drop values of JavaScript
// wasm-bindgen writes the calls anew, and what only they call is not reached: 174 of 144,145 in the loop's engine on 24 December, and
// 788 of 43,971 in the queue's, where each function holds more. With a runtime of other Rust at most 42 % of the loop's engine agreed,
// also when the two runtimes differed by 4 bytes in size.
const AGREE = 0.9
const LIBRARY = /^(?:core|alloc|std|hashbrown|dlmalloc|compiler_builtins|__rustc)$/
const MAIN = /^nsh\.[0-9a-f]+\.wasm$/
const FUNCTION = /^wasm-function\[(\d+)\]$/
const fileOf = (url) => /([^/?#]+\.wasm)(?:[?#].*)?$/.exec(url)?.[1]

/** Rust names from the linker's, without the numbers that tell equal crates apart. */
export const readable = (names) => {
  const done = spawnSync("c++filt", { input: names.join("\n"), encoding: "utf8", maxBuffer: 2 ** 28 })
  const lines = done.status === 0 ? done.stdout.split("\n") : names
  return names.map((name, at) => (lines[at] || name).replace(/\[[0-9a-f]{4,16}\]/g, "").replace(/::h[0-9a-f]{16}$/, ""))
}

/** Names the wasm frames of `profile` in place. `origins(file)` gives `names`, {index in the file: name of the linker}, or `why` there are none. */
export const name = (profile, origins, demangle = readable) => {
  const frames = [], without = new Map(), files = new Map()
  for (const { callFrame } of profile.nodes) {
    const index = FUNCTION.exec(callFrame.functionName)?.[1], file = fileOf(callFrame.url)
    if (index === undefined) continue
    if (!files.has(file)) files.set(file, file ? origins(file) : { why: "a script made it, so it is no file of the site" })
    const { names, why } = files.get(file), linked = names?.get(Number(index))
    if (linked) frames.push([callFrame, linked])
    else if (why) without.set(file ?? callFrame.url, why)
  }
  const all = [...new Set(frames.map(([, linked]) => linked))], shown = new Map(demangle(all).map((text, at) => [all[at], text]))
  for (const [callFrame, linked] of frames) callFrame.functionName = shown.get(linked)
  return without
}

/** The crate and at most two modules that a Rust function is in. */
const partOf = (shown) => {
  const path = /^[<&*[(\s]*(?:(?:mut|const|dyn) )*([A-Za-z_]\w*(?:::[A-Za-z_]\w*)*)/.exec(shown)?.[1].split("::") ?? []
  if (LIBRARY.test(path[0]) || path.length === 1 && shown.startsWith("<")) return "Rust's own library"
  if (path.length < 2) return "without a path"
  const type = path.findIndex((step) => /^[A-Z]/.test(step))
  // The last step is the function or its type.
  return path.slice(0, Math.min(3, type > 0 ? type : path.length - 1)).join("::")
}

/** Own time of the engine by its parts, the longest first. */
export const parts = (functions) => {
  const spent = new Map()
  for (const { name: shown, file, ms } of functions) {
    if (!/^nsh[-.].*wasm$/.test(file)) continue // React's workbook preview has a wasm of its own.
    const part = FUNCTION.test(shown) ? "without a name" : partOf(shown)
    spent.set(part, (spent.get(part) ?? 0) + ms)
  }
  return [...spent].sort(([, one], [, other]) => other - one)
}

/** Own time of each function in ms, the longest first, of the page while it was not idle, and `browser`: what Chrome did outside
 * of any function. That is mostly style, layout and paint. */
export const own = ({ nodes, samples = [], timeDeltas = [] }) => {
  const byId = new Map(nodes.map((node) => [node.id, node.callFrame])), spent = new Map()
  let busy = 0, browser = 0
  samples.forEach((id, at) => {
    // A sample lasts until the next one. The last has no end.
    const ms = Math.max(0, timeDeltas[at + 1] ?? 0) / 1000, { functionName, url, lineNumber, columnNumber, scriptId } = byId.get(id)
    if (functionName === "(idle)") return
    busy += ms
    if (functionName === "(program)") { browser += ms; return }
    // A script without an address was put into the page by the loop, which reads the screen while it waits. The browser's own have number 0.
    const file = !url && Number(scriptId) > 0 ? "the loop itself" : url.split(/[?#]/)[0].split("/").at(-1), key = `${functionName}\n${file}${file.endsWith(".wasm") ? "" : `:${lineNumber}:${columnNumber}`}`
    const entry = spent.get(key) ?? { name: functionName || "(anonymous)", file, ms: 0 }
    entry.ms += ms
    spent.set(key, entry)
  })
  return { busy, browser, functions: [...spent.values()].sort((one, other) => other.ms - one.ms) }
}

const main = ([out, runtimeFile, ...given]) => {
  const sites = Object.fromEntries(given.map((item) => [item.slice(0, item.indexOf("=")), item.slice(item.indexOf("=") + 1)]))
  const known = new Map(), counted = new Map()
  let runtime
  const origins = (site) => (file) => {
    if (site === undefined) return { why: "it is no part of the engine" }
    if (!site) return { why: "its engine was compiled from other Rust than the runtime here, whose names these would be" }
    const path = join(site, file), main = MAIN.test(file)
    // One runtime makes all files of a site, and the main module has by far the most to compare.
    if (!main) {
      const first = readdirSync(site).find((other) => MAIN.test(other)), { why } = first ? origins(site)(first) : { why: "the site has none" }
      if (why) return { why: `the main module has no names: ${why}` }
    }
    if (known.has(path)) return known.get(path)
    const found = (() => {
      if (!existsSync(runtimeFile)) return { why: "the runtime it was cut from is not here" }
      if (!existsSync(path)) return { why: "it is not among the files of the site" }
      try {
        runtime ??= parse(runtimeFile.endsWith(".zst") ? zstdDecompressSync(readFileSync(runtimeFile)) : readFileSync(runtimeFile))
        if (!runtime.symbols.size) return { why: "the runtime has no names" }
        const { same, against, all } = match(runtime, parse(readFileSync(path)))
        if (against || same.size < (main ? all * AGREE : all)) return { why: `it was cut from another runtime than the one here (${same.size} of ${all} functions agree, ${against} contradict)` }
        counted.set(path, [same.size, all])
        return { names: new Map([...same].map(([index, from]) => [index, runtime.symbols.get(from)])) }
      } catch (error) { return { why: `it could not be read: ${error.message}` } }
    })()
    known.set(path, found)
    return found
  }
  for (const saved of readdirSync(out).filter((file) => file.endsWith(".cpuprofile")).sort()) {
    const path = join(out, saved), kind = saved.split(".").at(-2), profile = JSON.parse(readFileSync(path, "utf8"))
    console.log(`\n# CPU profile ${saved}`)
    const used = new Set(), of = origins(sites[kind])
    const without = name(profile, (file) => { used.add(join(sites[kind] ?? "", file)); return of(file) })
    // It repeats itself so much that a twentieth is left. The client unpacks it.
    writeFileSync(`${path}.gz`, gzipSync(JSON.stringify(profile)))
    rmSync(path)
    const counts = [...used].flatMap((file) => counted.has(file) ? [counted.get(file)] : []), sum = (at) => counts.reduce((total, count) => total + count[at], 0)
    if (counts.length) console.log(`  ${sum(0)} of ${sum(1)} functions in ${counts.length} wasm files have a name`)
    for (const [file, why] of without) console.log(`  NO NAMES for ${file}: ${why}. Its functions stay numbers.`)
    const { busy, browser, functions } = own(profile), engine = parts(functions)
    const row = (ms, shown) => console.log(`  ${ms.toFixed(1).padStart(8)} ms ${(busy ? 100 * ms / busy : 0).toFixed(1).padStart(5)}%  ${shown}`)
    console.log(`  ${busy.toFixed(0)} ms busy`)
    row(browser, "the browser's own work outside of any function: mostly style, layout and paint")
    if (engine.length) {
      row(engine.reduce((total, [, ms]) => total + ms, 0), "the engine. Own time by its parts:")
      for (const [part, ms] of engine.slice(0, PARTS)) row(ms, `  ${part}`)
    }
    console.log("  The functions with the most own time:")
    for (const { name: shown, file, ms } of functions.slice(0, TOP)) row(ms, `${shown.length > 150 ? `${shown.slice(0, 147)}...` : shown}${file ? `  (${file})` : ""}`)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2))
