// node --test tools/nsh-lab/loop/tests/test_profile.mjs
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { gunzipSync, zstdCompressSync } from "node:zlib"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { name, own, parts } from "../profile.mjs"
import { match, parse } from "../wasm-names.mjs"

const number = (value, padded) => {
  const out = []
  do { out.push(value & 127 | 128); value >>>= 7 } while (value || padded && out.length < 5)
  out[out.length - 1] &= 127
  return out
}
const string = (value) => [...number(value.length), ...Buffer.from(value)]
const list = (items) => [...number(items.length), ...items.flat()]
const section = (id, content) => [id, ...number(content.length), ...content]
const call = (index, padded) => [0x10, ...number(index, padded)]
const constant = (value) => [0x41, value, 0x1a]

/** `bodies` are instructions, `slots` functions in the table from slot 1 on, `symbols` {index: name}. */
const wasm = ({ imports = [], exports = {}, slots = [], bodies, symbols }) => {
  const table = symbols && list(Object.entries(symbols).map(([index, name]) => [0, 0, ...number(Number(index)), ...string(name)]))
  return Uint8Array.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0,
    ...section(1, [1, 0x60, 0, 0]),
    ...section(2, list(imports.map((name) => [...string("main"), ...string(name), 0, 0]))),
    ...section(3, list(bodies.map(() => [0]))),
    ...section(4, [1, 0x70, 0, 9]),
    ...section(7, list(Object.entries(exports).map(([name, index]) => [...string(name), 0, ...number(index)]))),
    ...section(9, [1, 0, 0x41, 1, 0x0b, ...list(slots.map((index) => number(index)))]),
    ...section(10, list(bodies.map((code) => { const body = [0, ...code, 0x0b]; return [...number(body.length), ...body] }))),
    ...(table ? section(0, [...string("linking"), 2, 8, ...number(table.length), ...table]) : [])])
}

// Function 0 is an import. 1 calls 3 and 2, which differ only in what they call. 4 is in the table, 5 is not in the main module.
const runtime = {
  imports: ["log"], exports: { start: 1 }, slots: [4],
  bodies: [[...call(3, true), ...call(2, true)], [...constant(7), ...call(0, true)], [...constant(7), ...call(4, true)], constant(9), constant(5)],
  symbols: { 1: "start", 2: "paint", 3: "layout", 4: "text", 5: "side" },
}
const names = (served, from = runtime) => {
  const whole = parse(wasm(from)), found = match(whole, parse(wasm(served)))
  return { ...found, names: Object.fromEntries([...found.same].map(([index, origin]) => [index, whole.symbols.get(origin)]).sort()) }
}

test("the files are what a browser takes", () => {
  assert.ok(WebAssembly.validate(wasm(runtime)))
})

test("each function keeps its name in another order and with shorter numbers", () => {
  const served = { imports: ["log"], exports: { start: 4 }, slots: [2], bodies: [[...constant(7), ...call(2)], constant(9), [...constant(7), ...call(0)], [...call(1), ...call(3)]] }
  const { names: found, against, different, all } = names(served)
  assert.deepEqual(found, { 1: "layout", 2: "text", 3: "paint", 4: "start" })
  assert.deepEqual({ against, different, all }, { against: 0, different: 0, all: 4 })
})

test("a side module is named by the numbers that NSH gives its imports and exports", () => {
  const { names: found } = names({ imports: ["__nsh_f4"], exports: { __nsh_f3: 1 }, bodies: [[...constant(7), ...call(0)]] })
  assert.deepEqual(found, { 1: "layout" })
})

test("a function with other code gets no name, and neither does what only it calls", () => {
  const { names: found, different } = names({ imports: ["log"], exports: { start: 1 }, bodies: [[...call(2), ...call(3)], [...constant(8), ...call(0)], [...constant(7), ...call(0)]] })
  assert.deepEqual(found, { 1: "start", 3: "paint" })
  assert.equal(different, 1)
})

test("two ways that lead one function to different names are counted", () => {
  const { against } = names({ imports: ["log"], exports: { start: 1, __nsh_f5: 2 }, slots: [2], bodies: [[...call(2), ...call(2)], constant(9)] })
  assert.ok(against > 0)
})

const frame = (id, functionName, url = "", lineNumber = 0) => ({ id, callFrame: { functionName, url, lineNumber, columnNumber: 0 } })

test("only the wasm frames of files with names change, and the others say why", () => {
  const nodes = [frame(1, "wasm-function[7]", "http://127.0.0.1:1/nsh.ab.wasm"), frame(2, "wasm-function[7]", "http://127.0.0.1:1/other.wasm"), frame(3, "draw", "http://127.0.0.1:1/app.js"), frame(4, "wasm-function[8]", "http://127.0.0.1:1/nsh.ab.wasm")]
  const without = name({ nodes }, (file) => file === "nsh.ab.wasm" ? { names: new Map([[7, "_layout"]]) } : { why: "an older base" }, (all) => all.map((text) => text.slice(1)))
  assert.deepEqual(nodes.map(({ callFrame }) => callFrame.functionName), ["layout", "wasm-function[7]", "draw", "wasm-function[8]"])
  assert.deepEqual([...without], [["other.wasm", "an older base"]])
})

test("the scripts of the loop are told from the browser's own functions", () => {
  const nodes = [frame(1, "walk"), frame(2, "fetch")]
  nodes[0].callFrame.scriptId = "9"
  nodes[1].callFrame.scriptId = "0"
  assert.deepEqual(own({ nodes, samples: [1, 2, 1], timeDeltas: [0, 2000, 1000] }).functions.map(({ name: shown, file }) => [shown, file]), [["walk", "the loop itself"], ["fetch", ""]])
})

test("own time lasts until the next sample, adds up over calls from different places and leaves out idling", () => {
  const nodes = [frame(1, "(idle)"), frame(2, "layout", "http://x/nsh.wasm"), frame(3, "layout", "http://x/nsh.wasm"), frame(4, "draw", "http://x/app.js", 3)]
  const { busy, functions } = own({ nodes, samples: [2, 1, 3, 4, 2], timeDeltas: [500, 2000, 9000, 3000, 1000] })
  assert.equal(busy, 6)
  assert.deepEqual(functions, [{ name: "layout", file: "nsh.wasm", ms: 5 }, { name: "draw", file: "app.js", ms: 1 }])
})

test("what the browser does outside of any function is busy time and no function", () => {
  const nodes = [frame(1, "(idle)"), frame(2, "(program)"), frame(3, "draw", "http://x/app.js")]
  const { busy, browser, functions } = own({ nodes, samples: [2, 1, 3, 1], timeDeltas: [0, 3_000_000, 500_000, 1000] })
  assert.deepEqual({ busy, browser, functions }, { busy: 3001, browser: 3000, functions: [{ name: "draw", file: "app.js", ms: 1 }] })
})

test("the engine's time is summed by crate and module", () => {
  const spent = (shown, ms, file = "nsh.wasm") => ({ name: shown, file, ms })
  assert.deepEqual(parts([
    spent("ironcalc::evaluate", 9, "wasm_bg.12ab.wasm"),
    spent("<nsh_core::core::layout_tree::LayoutTree<nsh_core::core::Leaf>>::with", 4), spent("nsh_core::core::layout_tree::has_baseline", 3), spent("taffy::compute::flexbox::rows::{closure#0}", 6),
    spent("<nsh_platform_web::browser::dom::Dom as core::ops::drop::Drop>::drop", 5), spent("<alloc::vec::Vec<nsh_core::core::Node>>::push", 2), spent("<str>::find::<char>", 1), spent("nsh_engine::run", 0.5),
    spent("memcmp", 0.3), spent("wasm-function[9]", 0.2), spent("nsh_core::core::draw", 90, "app.js"),
  ]), [["nsh_core::core::layout_tree", 7], ["taffy::compute::flexbox", 6], ["nsh_platform_web::browser::dom", 5], ["Rust's own library", 3], ["nsh_engine", 0.5], ["without a path", 0.3], ["without a name", 0.2]])
})

/** The command itself, for a page whose main module and side module ran for 1 ms each. */
const command = (t, { main, side = { imports: ["__nsh_f4"], exports: { __nsh_f3: 1 }, bodies: [[...constant(7), ...call(0)]] }, given, samples = [1, 2, 3], kind = "nsh", from = runtime, packed = false }) => {
  const folder = mkdtempSync(join(tmpdir(), "profile-")), site = join(folder, "site"), out = join(folder, "out")
  t.after(() => rmSync(folder, { recursive: true }))
  mkdirSync(site)
  mkdirSync(out)
  const linked = join(folder, packed ? "engine.wasm.zst" : "runtime.wasm")
  writeFileSync(linked, packed ? zstdCompressSync(wasm(from)) : wasm(from))
  writeFileSync(join(site, "nsh.0123456789.wasm"), wasm(main))
  writeFileSync(join(site, "nsh-editor.0123456789.wasm"), wasm(side))
  const nodes = [frame(1, "wasm-function[1]", "http://x/nsh.0123456789.wasm"), frame(2, "wasm-function[1]", "http://x/nsh-editor.0123456789.wasm"), frame(3, "(idle)")]
  writeFileSync(join(out, `one.${kind}.cpuprofile`), JSON.stringify({ nodes, samples, timeDeltas: samples.map(() => 1000) }))
  const done = spawnSync("node", [new URL("../profile.mjs", import.meta.url).pathname, out, linked, given ?? `${kind}=${site}`], { encoding: "utf8" })
  assert.equal(done.status, 0, done.stderr)
  return { left: readdirSync(folder).sort(), said: done.stdout, shown: JSON.parse(gunzipSync(readFileSync(join(out, `one.${kind}.cpuprofile.gz`)))).nodes.map(({ callFrame }) => callFrame.functionName) }
}
const cut = { imports: ["log"], exports: { start: 1 }, slots: [2], bodies: [[...call(4), ...call(3)], constant(9), [...constant(7), ...call(0)], [...constant(7), ...call(2)]] }

test("both files of a page get their names", (t) => {
  const { said, shown } = command(t, { main: cut })
  assert.deepEqual(shown, ["start", "layout", "(idle)"])
  assert.match(said, /5 of 5 functions in 2 wasm files have a name/)
})

test("the queue's compressed runtime gives the same names and leaves no unpacked file", (t) => {
  const { shown, left } = command(t, { main: cut, packed: true })
  assert.deepEqual(shown, ["start", "layout", "(idle)"])
  assert.deepEqual(left, ["engine.wasm.zst", "out", "site"])
})

test("nine of ten functions have to agree with the runtime", (t) => {
  // Function 1 calls all others, and the last `other` of them have other code.
  const many = (other) => ({ imports: ["log"], exports: { start: 1 }, bodies: [Array.from({ length: 99 }, (_, at) => call(at + 2, true)).flat(), ...Array.from({ length: 99 }, (_, at) => constant(at < 99 - other ? 1 : 2))] })
  const from = { ...many(0), symbols: { 1: "start", 2: "paint" } }
  const side = { imports: [], exports: { __nsh_f2: 0 }, bodies: [constant(1)] }
  for (const [other, first] of [[10, "start"], [11, "wasm-function[1]"]]) {
    const { said, shown } = command(t, { main: many(other), side, from })
    assert.equal(shown[0], first)
    assert.equal(/NO NAMES for nsh\.0123456789\.wasm: it was cut from another runtime.*89 of 100/.test(said), other === 11)
  }
})

test("an app with other Rust gets no names, however alike its files are", (t) => {
  const { said, shown } = command(t, { main: cut, kind: "tip", given: "tip=" })
  assert.deepEqual(shown, ["wasm-function[1]", "wasm-function[1]", "(idle)"])
  assert.equal(said.match(/NO NAMES for .*other Rust/g).length, 2)
})

test("a side module gets no names when the main module has none, though it fits", (t) => {
  const { said, shown } = command(t, { main: { ...cut, bodies: [...cut.bodies.slice(0, 3), [...constant(8), ...call(2)]] } })
  assert.deepEqual(shown, ["wasm-function[1]", "wasm-function[1]", "(idle)"])
  assert.match(said, /NO NAMES for nsh-editor.*the main module has no names/)
})

test("a page that did nothing has no share that is no number", (t) => {
  const { said } = command(t, { main: cut, samples: [3, 3] })
  assert.match(said, /0 ms busy/)
  assert.doesNotMatch(said, /NaN/)
})
