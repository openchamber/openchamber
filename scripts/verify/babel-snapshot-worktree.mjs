import { createHash } from "node:crypto"
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs"
import { createRequire } from "node:module"
import { basename, dirname, join, relative, resolve } from "node:path"

// Linux gives each user a group of their own with the user's number, and Git
// run under such a setup creates folders that group may write to.
const writableByOthers = ({ mode, uid, gid }) =>
  mode & 0o002 || (mode & 0o020 && !(process.platform === "linux" && gid === uid))

function owned(path, directory) {
  const stat = lstatSync(path)
  if (!(directory ? stat.isDirectory() : stat.isFile()) || stat.uid !== process.getuid() ||
      writableByOthers(stat) || realpathSync(path) !== path) throw new Error("unsafe worktree metadata")
  return stat
}

function pointer(file, prefix = "") {
  if (owned(file, false).size > 4096) throw new Error("oversized worktree pointer")
  const line = readFileSync(file, "utf8").replace(/\r?\n$/, "")
  if (!line.startsWith(prefix) || /[\r\n\0]/.test(line) || line.length === prefix.length) throw new Error("invalid worktree pointer")
  const target = line.slice(prefix.length)
  const path = resolve(dirname(file), target)
  if (realpathSync(target.startsWith("/") ? target : `${dirname(file)}/${target}`) !== path) throw new Error("redirected worktree pointer")
  return path
}

// A checkout's own .git file is a claim. Only the common directory's
// reciprocal registration grants read access to a main checkout generation.
export function repository(checkout) {
  const marker = join(checkout, ".git")
  const linked = lstatSync(marker).isFile()
  let common = marker
  if (linked) {
    const registration = pointer(marker, "gitdir: ")
    owned(registration, true)
    const registry = dirname(registration)
    owned(registry, true)
    common = dirname(registry)
    if (basename(registry) !== "worktrees" || basename(common) !== ".git" ||
        pointer(join(registration, "commondir")) !== common ||
        pointer(join(registration, "gitdir")) !== marker) throw new Error("unregistered worktree")
  }
  const main = dirname(common)
  owned(main, true)
  const { dev, ino, birthtimeMs } = owned(common, true)
  return { main, linked, identity: [common, dev, ino, birthtimeMs] }
}

/** The other checkouts of this repository, the main one first. */
export function otherCheckouts({ main, linked }, checkout) {
  const registry = join(main, ".git/worktrees")
  const names = lstatSync(registry, { throwIfNoEntry: false }) ? readdirSync(registry) : []
  const registered = names.flatMap(name => {
    try {
      const path = dirname(pointer(join(registry, name, "gitdir")))
      return repository(path).main === main ? [path] : []
    } catch {
      return [] // A removed or foreign worktree has nothing to offer.
    }
  })
  return [...(linked ? [main] : []), ...registered.filter(path => path !== checkout)]
}

// A lockfile alone misses local edits in installed packages. Hash the actual
// JS and data in the React transform dependency graph, including resolution
// edges, without executing anything from another checkout.
export function toolchain(checkout) {
  const hash = createHash("sha256").update(process.version)
  const visited = new Set()
  const web = join(checkout, "packages/web")
  const add = path => {
    const data = readFileSync(path)
    hash.update(JSON.stringify([relative(checkout, path), data.length])).update(data)
  }
  // Both transform paths can write the same entries. Missing inputs must
  // disable restoration and publication rather than yield a partial stamp.
  for (const path of [
    "bun.lock",
    "packages/web/vite.config.ts",
    "packages/web/vite-react-babel-cache.ts",
    "scripts/verify/vite-stand.mjs",
    "scripts/verify/react-babel-worker.mjs",
  ]) add(join(checkout, path))
  function visit(from, name) {
    const paths = createRequire(join(from, "package.json")).resolve.paths(name)
    let directory
    for (const path of paths) {
      if (!path.startsWith(`${checkout}/`)) break
      try { directory = realpathSync(join(path, name)); break }
      catch (error) { if (error.code !== "ENOENT") throw error }
    }
    if (!directory?.startsWith(`${checkout}/node_modules/`) && !directory?.startsWith(`${web}/node_modules/`)) {
      throw new Error(`unresolved local dependency: ${name}`)
    }
    hash.update(JSON.stringify([relative(checkout, from), name, relative(checkout, directory)]))
    if (visited.has(directory)) return
    visited.add(directory)
    function scan(dir) {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === "node_modules") continue
        const file = join(dir, entry.name)
        if (entry.isSymbolicLink()) throw new Error("redirected compiler file")
        if (entry.isDirectory()) scan(file)
        else if (/\.(?:[cm]?js|json|node|wasm)$/.test(entry.name)) add(file)
      }
    }
    scan(directory)
    const manifest = JSON.parse(readFileSync(join(directory, "package.json"), "utf8"))
    if (manifest.name !== name || !manifest.version) throw new Error("unknown compiler package")
    if (name === "vite") return
    for (const dep of Object.keys(manifest.dependencies ?? {}).sort()) {
      if (!dep.startsWith("@types/")) visit(directory, dep)
    }
  }
  visit(web, "@vitejs/plugin-react")
  visit(web, "@rolldown/plugin-babel")
  visit(web, "@babel/core")
  visit(web, "babel-plugin-react-compiler")
  visit(web, "vite")
  return hash.digest("hex")
}

export function portable(data, main, checkout) {
  try {
    const text = data.toString()
    if (text.includes(main) || text.includes(checkout)) return false
    const { code, map } = JSON.parse(text)
    const prefix = "@@openchamber-checkout-root@@/"
    if (!map || map.version !== 3 || map.sourceRoot || map.file || map.sources?.length !== 1 ||
        map.sourcesContent?.length !== 1 || !map.sources[0].startsWith(prefix)) return false
    const path = map.sources[0].slice(prefix.length)
    if (!/^packages\/[\w-]+\/(?:src|dist|server)\/[\w./-]+\.[cm]?[jt]sx?$/.test(path) || path.includes("/node_modules/")) return false
    const file = `${checkout}/${path}`
    if (realpathSync(file) !== file || !lstatSync(file).isFile()) return false
    const source = map.sourcesContent[0]
    if (source.includes(prefix) || readFileSync(file, "utf8") !== source) return false
    // Any path in the compiled code must refer to exactly this module.
    return code.split(prefix).slice(1).every(part => part.startsWith(`${path}"`))
  } catch {
    return false
  }
}
