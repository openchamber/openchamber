// node prepack.mjs CACHE SITE...: every file of the sites with brotli 11, as CACHE/SHA256.br, for `loop pair --timing`. NSH's package brings
// its files packed like that, but the copies of it in the lab have none. By content, so only what changed takes time.
import { createHash } from "node:crypto"
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs"
import { extname, join } from "node:path"
import process from "node:process"
import { promisify } from "node:util"
import { brotliCompress, constants } from "node:zlib"
import { PACKS, SMALL } from "./proxy.mjs"

const KEPT_DAYS = 3
const [cache, ...sites] = process.argv.slice(2), began = Date.now(), now = new Date()
mkdirSync(cache, { recursive: true })
const wanted = new Map()
for (const site of sites) for (const name of readdirSync(site, { recursive: true })) {
  const file = join(site, name)
  if (!PACKS.has(extname(file)) || !statSync(file).isFile() || statSync(file).size <= SMALL) continue
  wanted.set(createHash("sha256").update(readFileSync(file)).digest("hex"), file)
}
const left = []
for (const [sum, file] of wanted) {
  const kept = join(cache, `${sum}.br`)
  // Another run may have deleted it as too old a moment ago.
  try { utimesSync(kept, now, now) } catch { left.push([kept, file, statSync(file).size]) }
}
const count = left.length
left.sort(([, , one], [, , other]) => other - one)
await Promise.all(Array.from({ length: 4 }, async () => { // As many as Node packs at once.
  for (let next = left.shift(); next; next = left.shift()) {
    const [kept, file] = next, bytes = readFileSync(file)
    const packed = await promisify(brotliCompress)(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length } })
    writeFileSync(`${kept}.${process.pid}`, packed)
    renameSync(`${kept}.${process.pid}`, kept)
  }
}))
for (const name of readdirSync(cache)) {
  const file = join(cache, name)
  try { if (now - statSync(file).mtimeMs > KEPT_DAYS * 86_400_000) rmSync(file, { force: true }) } catch { /* Another command was first. */ }
}
if (count) console.log(`Packed ${count} files of NSH anew in ${((Date.now() - began) / 1000).toFixed(0)} s`)
