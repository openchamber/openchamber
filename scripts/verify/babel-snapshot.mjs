import { createHash, randomUUID } from "node:crypto"
import { constants, closeSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { otherCheckouts, portable, repository, toolchain } from "./babel-snapshot-worktree.mjs"

const checkoutRoot = fileURLToPath(new URL("../../", import.meta.url))
const digest = bytes => createHash("sha256").update(bytes).digest("hex")
const generation = /^ready-\d{13}-[a-f0-9-]{36}(-[a-f0-9]{64})?$/
const maxAge = 7 * 86400_000
const maxBytes = 512 * 1024 * 1024
const cache = home => join(home, ".cache", "openchamber", "react-babel")

function privateDirectory(path) {
  const stat = lstatSync(path)
  if (!stat.isDirectory() || stat.uid !== process.getuid() || stat.mode & 0o077) {
    throw new Error("unsafe snapshot directory")
  }
}

// Each immutable generation contains key.contentHash.json. Validate the bytes
// we write, even when another run is retiring the generation we are reading.
function copy(source, destination, restoring, accept) {
  const pattern = restoring ? /^([a-f0-9]{64})\.([a-f0-9]{64})\.json$/ : /^([a-f0-9]{64})\.json$/
  const cutoff = Date.now() - maxAge
  // Avoid retaining thousands of file buffers while the browser is open.
  const scratch = process.platform === "darwin" ? Buffer.alloc(4 * 1024 * 1024) : null
  let count = 0, bytes = 0
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    const match = pattern.exec(entry.name)
    if (!entry.isFile() || !match) continue
    const fd = openSync(join(source, entry.name), constants.O_RDONLY | constants.O_NOFOLLOW)
    try {
      const stat = fstatSync(fd)
      if (!stat.isFile() || stat.mtimeMs < cutoff || stat.size > 32 * 1024 * 1024) continue
      if (count >= 8000 || bytes + stat.size > maxBytes) break
      const reuse = scratch && stat.size <= scratch.length
      const data = reuse ? scratch.subarray(0, stat.size) : readFileSync(fd)
      if (reuse && readSync(fd, data) !== stat.size) continue
      const hash = digest(data)
      if (restoring && hash !== match[2]) continue
      if (accept && !accept(data)) continue
      const file = join(destination, restoring ? `${match[1]}.json` : `${match[1]}.${hash}.json`)
      writeFileSync(file, data, { flag: "wx", mode: 0o600 })
      utimesSync(file, stat.mtime, stat.mtime)
      bytes += data.length
      count++
    } finally {
      closeSync(fd)
    }
  }
  return count
}

// A cache failure costs a cold transform, never a skipped check. Only the
// runner owns publication; children receive their own ordinary HOME.
// OPENCHAMBER_VERIFY_SNAPSHOT_DIR names the directory itself, for CI, where the
// workflow carries it between machines and every checkout is a new one.
export function babelSnapshot({ scope, cold, log, checkout = checkoutRoot, parent = tmpdir(), env = process.env }) {
  const shared = env.OPENCHAMBER_VERIFY_SNAPSHOT_DIR
  if (process.getuid?.() === undefined || !shared && ["CI", "GITHUB_ACTIONS", "GITLAB_CI", "BUILDKITE", "TF_BUILD", "JENKINS_URL"].some(key => key in env)) return
  let root
  let staged = false
  const report = error => log(`Babel snapshot skipped: ${error.message}`)
  const ready = directory => readdirSync(directory).filter(name => generation.test(name)).sort()
  const directoryFor = path => {
    const { dev, ino, birthtimeMs } = lstatSync(path)
    const key = digest(JSON.stringify([scope, path, dev, ino, birthtimeMs]))
    return join(realpathSync(parent), `openchamber-babel-${process.getuid()}-${key}`)
  }
  let path, provenance
  const identify = () => {
    const repo = repository(path)
    const tools = toolchain(path)
    const suffix = linked => `-${digest(JSON.stringify([repo.identity, linked, tools]))}`
    return { ...repo, suffix: suffix(repo.linked), suffixes: [suffix(false), suffix(true)] }
  }
  try {
    path = realpathSync(checkout)
    root = shared ? resolve(shared) : directoryFor(path)
    if (root.startsWith(`${path}/`)) throw new Error("snapshot directory inside the checkout")
    mkdirSync(root, { recursive: true, mode: 0o700 })
    privateDirectory(root)
    if (!shared && lstatSync(join(path, ".git"), { throwIfNoEntry: false })) {
      try { provenance = identify() } catch (error) {
        if (process.platform === "darwin") throw error
        log(`Babel snapshot: other checkouts are left alone (${error.message})`)
      }
    }
    log(`Babel snapshot: ${root}`)
    for (const name of readdirSync(root)) {
      const match = /^pending-([1-9]\d*)-[a-f0-9-]{36}$/.exec(name)
      if (!match) continue
      try { process.kill(Number(match[1]), 0) } catch (error) {
        if (error.code === "ESRCH") rmSync(join(root, name), { recursive: true, force: true })
      }
    }
  } catch (error) {
    report(error)
    return
  }
  // What other checkouts of this repository compiled with the same tools, newest
  // first. `portable` then takes only modules whose source is the same here.
  const offers = () => otherCheckouts(provenance, path).flatMap(checkout => {
    try {
      const directory = directoryFor(checkout)
      privateDirectory(directory)
      const latest = ready(directory).at(-1)
      return latest && provenance.suffixes.includes(`-${latest.split("-").at(-1)}`) ? [{ checkout, directory, latest }] : []
    } catch {
      return []
    }
  }).sort((a, b) => a.latest < b.latest ? 1 : -1)
  const pending = join(root, `pending-${process.pid}-${randomUUID()}`)
  return {
    shared: Boolean(shared),
    restore(home) {
      const start = performance.now()
      let copied = 0
      try {
        const own = !cold && ready(root).at(-1)
        const take = (directory, name, accept) => {
          const source = join(directory, name)
          privateDirectory(source)
          mkdirSync(cache(home), { recursive: true, mode: 0o700 })
          copied = copy(source, cache(home), true, accept)
        }
        if (own && generation.exec(own)[1] === provenance?.suffix) take(root, own)
        else if (!cold && provenance && !/["\\\r\n]/.test(path)) {
          for (const offer of offers()) {
            take(offer.directory, offer.latest, data => portable(data, offer.checkout, path))
            if (!copied) continue
            log(`Babel snapshot: inherited ${copied} entries from ${offer.checkout}`)
            break
          }
        }
      } catch (error) { report(error) }
      const ms = Math.round(performance.now() - start)
      log(`Babel snapshot: restored ${copied} entries in ${ms}ms`)
      return { copied, copyMs: ms }
    },
    stage(home) {
      try {
        const source = cache(home)
        if (realpathSync(source) !== source) throw new Error("redirected Babel cache")
        mkdirSync(pending, { mode: 0o700 })
        staged = copy(source, pending, false) > 0
      } catch (error) { report(error) }
    },
    finish(success) {
      try {
        if (success && staged) {
          if (provenance && identify().suffix !== provenance.suffix) throw new Error("Babel inputs changed during the run")
          // Names sort by time, so two runs ending in one millisecond need distinct stamps.
          const newest = Number(ready(root).at(-1)?.split("-")[1] ?? 0)
          const stamp = Math.max(Date.now(), newest + 1)
          renameSync(pending, join(root, `ready-${stamp}-${randomUUID()}${provenance?.suffix ?? ""}`))
          // All writers keep the same newest complete generation.
          for (const name of ready(root).slice(0, -1)) rmSync(join(root, name), { recursive: true, force: true })
        }
      } catch (error) { report(error) }
      finally {
        try { rmSync(pending, { recursive: true, force: true }) } catch (error) { report(error) }
      }
    },
  }
}
