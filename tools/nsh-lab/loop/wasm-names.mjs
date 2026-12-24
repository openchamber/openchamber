// The names of the functions in a wasm file that NSH packaged, which has none itself. They are read from the runtime that
// the file was cut from: the linker leaves its symbol table there. Nothing is built or changed.
//
// NSH cuts the runtime into a main module and side modules, and wasm-bindgen then orders the main one anew, so a function has
// another number in each. NSH keeps three things: exports keep their name, `__nsh_f12` is function 12 of the runtime, and each
// table slot keeps its function. From those the calls lead to all others: the third call in a function goes to the same
// function in both files. Each pair found so must also have the same instructions and constants, or it gets no name.

const text = new TextDecoder()

const reader = (bytes, at = 0) => ({
  bytes, at,
  byte() { return this.bytes[this.at++] },
  /** An unsigned number, or the low 32 bits of a signed one without its sign. */
  number() { let value = 0, shift = 0, byte; do { byte = this.bytes[this.at++]; if (shift < 35) value += (byte & 127) * 2 ** shift; shift += 7 } while (byte & 128); return value },
  /** A signed number, however many bytes it was padded to. */
  signed() { let value = 0n, shift = 0n, byte; do { byte = this.bytes[this.at++]; value |= BigInt(byte & 127) << shift; shift += 7n } while (byte & 128); return BigInt.asIntN(64, byte & 64 ? value | (-1n << shift) : value) },
  string() { const size = this.number(); this.at += size; return text.decode(this.bytes.subarray(this.at - size, this.at)) },
})

/** The parts of a module that naming needs. */
export const parse = (bytes) => {
  if (bytes.length < 8 || bytes[0] !== 0 || text.decode(bytes.subarray(1, 4)) !== "asm") throw new Error("not a WebAssembly file")
  const module = { bytes, imports: [], exports: [], slots: new Map(), bodies: [], symbols: new Map() }
  const read = reader(bytes, 8)
  while (read.at < bytes.length) {
    const id = read.byte(), size = read.number(), end = read.at + size
    if (id === 0 && read.string() === "linking") symbols(read, end, module.symbols)
    else if (id === 2) for (let left = read.number(); left > 0; left -= 1) {
      const from = read.string(), name = read.string(), kind = read.byte()
      if (kind === 0) { read.number(); module.imports.push({ from, name }) }
      else if (kind === 3) { read.at += 2 }
      else if (kind === 4) { read.byte(); read.number() }
      else {
        if (kind === 1) read.byte()
        const limits = read.number()
        read.number()
        if (limits & 1) read.number()
      }
    }
    else if (id === 7) for (let left = read.number(); left > 0; left -= 1) {
      const name = read.string(), kind = read.byte(), index = read.number()
      if (kind === 0) module.exports.push({ name, index })
    }
    else if (id === 9) for (let left = read.number(); left > 0; left -= 1) elements(read, module.slots)
    else if (id === 10) for (let left = read.number(); left > 0; left -= 1) {
      const length = read.number()
      module.bodies.push([read.at, read.at + length])
      read.at += length
    }
    read.at = end
  }
  return module
}

const symbols = (read, end, found) => {
  read.number()
  while (read.at < end) {
    const part = read.byte(), size = read.number(), next = read.at + size
    if (part === 8) for (let left = read.number(); left > 0; left -= 1) {
      const kind = read.byte(), flags = read.number(), missing = flags & 0x10
      if (kind === 1) { read.string(); if (!missing) { read.number(); read.number(); read.number() } continue }
      const index = read.number()
      if (kind === 3 || missing && !(flags & 0x40)) continue
      const name = read.string()
      if (kind === 0 && !found.has(index)) found.set(index, name)
    }
    read.at = next
  }
}

const elements = (read, slots) => {
  const flags = read.number(), active = !(flags & 1), expressions = flags & 4
  if (active && flags & 2) read.number()
  let slot = 0
  if (active) { if (read.byte() !== 0x41) throw new Error("a table offset that is no constant"); slot = Number(read.signed()); read.byte() }
  if (flags & 3) read.number()
  for (let left = read.number(); left > 0; left -= 1, slot += 1) {
    let index
    if (!expressions) index = read.number()
    else { const code = read.byte(); const value = read.number(); read.byte(); if (code === 0xd2) index = value }
    if (active && index !== undefined) slots.set(slot, index)
  }
}

const ONE = new Set([0x0c, 0x0d, 0x07, 0x08, 0x09, 0x18, 0x14, 0x15, 0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x3f, 0x40, 0xd0, 0xd5, 0xd6])

/** What a function calls, in order, and a sum over its instructions and constants. Left out is what a file numbers by itself:
 * functions, types, globals and locals. */
export const outline = ({ bytes, bodies, imports }, index) => {
  const [start, end] = bodies[index - imports.length], read = reader(bytes, start), calls = []
  let sum = 0x811c9dc5
  const add = (value) => { sum = Math.imul(sum ^ value, 0x01000193) >>> 0 }
  const constant = (value) => { add(Number(value & 0xffffffffn)); add(Number(value >> 32n & 0xffffffffn)) }
  const raw = (count) => { while (count-- > 0) add(read.byte()) }
  const memory = () => { const align = read.number(); if (align & 64) read.number(); add(align & 63); add(read.number()) }
  for (let left = read.number(); left > 0; left -= 1) { read.number(); if ([0x63, 0x64].includes(read.byte())) read.signed() }
  while (read.at < end) {
    const code = read.byte()
    add(code)
    if (code === 0x10 || code === 0x12 || code === 0xd2) calls.push(read.number())
    else if (code === 0x41 || code === 0x42) constant(read.signed())
    else if (code >= 0x28 && code <= 0x3e) memory()
    else if (ONE.has(code) || code >= 0x02 && code <= 0x04 || code === 0x06) read.number()
    else if (code === 0x11 || code === 0x13) { read.number(); read.number() }
    else if (code === 0x0e) for (let labels = read.number() + 1; labels > 0; labels -= 1) add(read.number())
    else if (code === 0x1c) for (let types = read.number(); types > 0; types -= 1) read.number()
    else if (code === 0x43) raw(4)
    else if (code === 0x44) raw(8)
    else if (code === 0x1f) {
      read.number()
      for (let left = read.number(); left > 0; left -= 1) { if (read.byte() < 2) read.number(); read.number() }
    }
    else if (code === 0xfc) {
      const more = read.number()
      add(more)
      if (more >= 8) read.number()
      if ([8, 10, 12, 14].includes(more)) read.number()
    }
    else if (code === 0xfd) {
      const more = read.number()
      add(more)
      if (more <= 11 || more === 92 || more === 93) memory()
      else if (more === 12 || more === 13) raw(16)
      else if (more >= 21 && more <= 34) raw(1)
      else if (more >= 84 && more <= 91) { memory(); raw(1) }
    }
    else if (code === 0xfe) { const more = read.number(); add(more); if (more === 3) read.byte(); else memory() }
    else if (code > 0xd6 || code > 0xc4 && code < 0xd0) throw new Error(`function ${index} has an instruction this reader does not know (0x${code.toString(16)})`)
  }
  if (read.at !== end) throw new Error(`function ${index} was not read to its end`)
  return { calls, sum }
}

/** Which function of `runtime` each function of `served` is. `different` counts those reached whose code is not the same,
 * which get no name, and `against` the calls that lead one function to two of the runtime. */
export const match = (runtime, served) => {
  const found = new Map(), open = []
  let different = 0, against = 0
  const pair = (index, origin) => {
    if (origin === undefined) return
    if (found.has(index)) { if (found.get(index) !== origin) against += 1; return }
    found.set(index, origin)
    open.push(index)
  }
  const exported = new Map(runtime.exports.map(({ name, index }) => [name, index]))
  const origin = (name) => /^__nsh_f\d+$/.test(name) ? Number(name.slice(7)) : exported.get(name)
  for (const { name, index } of served.exports) pair(index, origin(name))
  served.imports.forEach(({ name }, index) => { if (name.startsWith("__nsh_f")) pair(index, origin(name)) })
  for (const [slot, index] of served.slots) pair(index, runtime.slots.get(slot))
  const last = runtime.imports.length + runtime.bodies.length, same = new Map()
  while (open.length) {
    const index = open.pop(), from = found.get(index)
    if (index < served.imports.length || from < runtime.imports.length) continue
    if (from >= last) { different += 1; continue }
    const here = outline(served, index), there = outline(runtime, from)
    if (here.sum !== there.sum || here.calls.length !== there.calls.length) { different += 1; continue }
    same.set(index, from)
    here.calls.forEach((callee, at) => pair(callee, there.calls[at]))
  }
  return { same, different, against, all: served.bodies.length }
}
