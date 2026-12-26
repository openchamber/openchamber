// compress.mjs GENERATION: `.br` and `.gz` beside the files of a published generation, which the preview serves from then on.
// `nsh package` can make them too, but a landing would wait half a minute for that. The preview works without them.
import { existsSync, linkSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { brotliCompressSync, constants, gzipSync } from "node:zlib"

// As in nsh-cli/src/web/compress.rs. The preview's server writes into pages and compresses those by itself.
const COMPRESSIBLE = /\.(wasm|m?js|css|json|webmanifest|svg|txt|map|bin)$/
const LEAST = 1024
const PACK = {
  ".br": (data) => brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: data.length } }),
  ".gz": (data) => gzipSync(data, { level: 9 }),
}

export const compressSite = (generation) => {
  const own = resolve(generation), others = readdirSync(dirname(own)).map((name) => join(dirname(own), name)).filter((folder) => folder !== own && existsSync(join(folder, "receipt.json")))
  const files = readdirSync(own, { recursive: true }).filter((name) => COMPRESSIBLE.test(name) && name !== "receipt.json").map((name) => ({ name, size: statSync(join(own, name)).size }))
  const count = { made: 0, taken: 0 }
  for (const { name, size } of files.filter(({ size }) => size >= LEAST).sort((a, b) => b.size - a.size)) {
    const file = join(own, name)
    let data
    for (const [suffix, pack] of Object.entries(PACK)) {
      const target = file + suffix, part = `${file}.${process.pid}.part`
      if (existsSync(target)) continue
      data ??= readFileSync(file)
      // Most files are the same as in the landing before, the engine too if no Rust landed.
      const same = others.find((folder) => {
        try { return statSync(join(folder, name)).size === size && existsSync(join(folder, name + suffix)) && readFileSync(join(folder, name)).equals(data) } catch { return false }
      })
      try {
        let linked = false
        try { if (same) { linkSync(join(same, name + suffix), part); linked = true } } catch {}  // A landing deleted that generation just now.
        if (!linked) {
          const packed = pack(data)
          if (packed.length >= size) continue
          writeFileSync(part, packed, { flush: true })  // Later landings take this copy, so a crash must not leave half of it.
        }
        renameSync(part, target)  // The preview is live: half a copy would be served as the file.
        count[linked ? "taken" : "made"]++
      } finally { rmSync(part, { force: true }) }
    }
  }
  return count
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  const began = Date.now()
  try {
    const { made, taken } = compressSite(process.argv[2])
    console.log(`${new Date().toISOString()} ${process.argv[2]}: ${made} compressed, ${taken} taken from an older landing, ${Math.round((Date.now() - began) / 1000)}s`)
  } catch (error) {
    // Only the newest few generations stay, and a landing can delete this one meanwhile.
    if (error.code !== "ENOENT" || existsSync(process.argv[2])) throw error
  }
}
