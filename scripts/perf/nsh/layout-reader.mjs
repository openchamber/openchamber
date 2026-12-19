// Opening Chromium's LevelDB through a writer would take the app's LOCK.
// Read sorted blocks and write batches directly; only decode layout values.
import { readFileSync, readdirSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

const layoutKey = /^(ui-store|session-tabs-store|oc\.sessions\.(projectCollapse|groupCollapse|activityCollapse|folderCollapse|workExpand|expandedParents\.v3|activeSessionByProject)(?:\..*)?)$/
const decode = b => b.subarray(1).toString(b[0] === 1 ? "latin1" : "utf16le")

function reader(data) {
  let pos = 0
  const take = n => {
    if (n < 0 || pos + n > data.length) throw new Error("Incomplete layout block")
    pos += n
    return data.subarray(pos - n, pos)
  }
  function number() {
    let value = 0
    for (let scale = 1; scale <= 2 ** 49; scale *= 128) {
      const byte = take(1)[0]
      value += (byte & 127) * scale
      if (byte < 128) return value
    }
    throw new Error("Invalid layout offset")
  }
  return { take, number, more: () => pos < data.length }
}

function uncompress(block) {
  const { take, number, more } = reader(block)
  const size = number()
  if (size > 32 * 1024 * 1024) throw new Error("Oversized layout block")
  const out = Buffer.alloc(size)
  let pos = 0
  while (more()) {
    const tag = take(1)[0]
    const mode = tag & 3
    const count = tag >> 2
    if (!mode) {
      const n = count < 60 ? count : take(count - 59).readUIntLE(0, count - 59)
      pos += take(n + 1).copy(out, pos)
      continue
    }
    const bytes = 1 << (mode - 1)
    const back = take(bytes).readUIntLE(0, bytes) + (mode === 1 ? (tag & 224) << 3 : 0)
    const length = mode === 1 ? 4 + (count & 7) : count + 1
    if (!back || back > pos || pos + length > size) throw new Error("Invalid layout reference")
    for (let i = 0; i < length; i++, pos++) out[pos] = out[pos - back]
  }
  if (pos !== size) throw new Error("Incomplete compressed layout")
  return out
}

function* entries(file, handle) {
  const offset = handle.number()
  const size = handle.number()
  const raw = file.subarray(offset, offset + size)
  const block = file[offset + size] === 1 ? uncompress(raw) : raw
  const restarts = block.readUInt32LE(block.length - 4)
  const { take, number, more } = reader(block.subarray(0, block.length - 4 * (restarts + 1)))
  let key = Buffer.alloc(0)
  while (more()) {
    const common = number(), extra = number(), length = number()
    key = Buffer.concat([key.subarray(0, common), take(extra)])
    yield [key, take(length)]
  }
}

function* batches(log) {
  let chunks = []
  for (let pos = 0; pos + 7 <= log.length;) {
    const left = 32768 - pos % 32768
    if (left < 7) { pos += left; continue }
    const size = log.readUInt16LE(pos + 4)
    const type = log[pos + 6]
    if (!type) { pos += left; continue }
    if (pos + 7 + size > log.length) break
    if (type === 1 || type === 2) chunks = []
    chunks.push(log.subarray(pos + 7, pos + 7 + size))
    pos += 7 + size
    if (type === 1 || type === 4) yield Buffer.concat(chunks)
  }
}

function readProfile(path) {
  const profile = new Map()
  function record(key, value, seq) {
    if (key[0] !== 95) return
    const split = key.indexOf(0)
    if (split < 1 || key.toString("utf8", 1, split) !== "openchamber-ui://app") return
    const name = decode(key.subarray(split + 1))
    if (!layoutKey.test(name)) return
    if ((profile.get(name)?.seq ?? -1) < seq) profile.set(name, { seq, value: value && decode(value) })
  }
  for (const name of readdirSync(path).filter(n => /^\d+\.(ldb|log)$/.test(n))) {
    const bytes = readFileSync(join(path, name))
    if (name.endsWith(".ldb")) {
      const footer = reader(bytes.subarray(-48))
      footer.number()
      footer.number()
      for (const [, handle] of entries(bytes, footer)) {
        for (const [key, value] of entries(bytes, reader(handle))) {
          const tag = key.readBigUInt64LE(key.length - 8)
          record(key.subarray(0, -8), tag & 1n ? value : null, Number(tag >> 8n))
        }
      }
    } else {
      for (const batch of batches(bytes)) {
        const seq = Number(batch.readBigUInt64LE())
        const { take, number } = reader(batch.subarray(12))
        for (let i = 0; i < batch.readUInt32LE(8); i++) {
          const kind = take(1)[0]
          record(take(number()), kind ? take(number()) : null, seq + i)
        }
      }
    }
  }
  if (!profile.get("ui-store")?.value) throw new Error("Desktop layout not found")
  return Object.fromEntries([...profile].filter(([, entry]) => entry.value).map(([k, entry]) => [k, JSON.parse(entry.value)]))
}

export function readLayout() {
  const path = join(homedir(), "Library/Application Support/OpenChamber/Local Storage/leveldb")
  try {
    return readProfile(path)
  } catch (error) {
    // Chromium can finish a compaction between listing and opening a table.
    if (error.code === "ENOENT") return readProfile(path)
    throw error
  }
}
