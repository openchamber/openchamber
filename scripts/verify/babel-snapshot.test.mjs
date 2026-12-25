import assert from "node:assert/strict"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { babelSnapshot } from "./babel-snapshot.mjs"

const local = (name, run) => test(name, { skip: process.getuid?.() === undefined }, t => {
  const parent = realpathSync(mkdtempSync(join(tmpdir(), "babel-snapshot-")))
  t.after(() => rmSync(parent, { recursive: true, force: true }))
  const directory = () => mkdtempSync(join(parent, "dir-"))
  const checkout = directory()
  const start = overrides => babelSnapshot({ parent, checkout, scope: "verify", env: {}, log: () => {}, ...overrides })
  const file = home => join(home, ".cache/openchamber/react-babel", `${"a".repeat(64)}.json`)
  function stage(value) {
    const home = directory()
    mkdirSync(join(home, ".cache/openchamber/react-babel"), { recursive: true })
    writeFileSync(file(home), value)
    const snapshot = start()
    snapshot.stage(home)
    return snapshot
  }
  const read = overrides => {
    const home = directory()
    start(overrides)?.restore(home)
    return existsSync(file(home)) ? readFileSync(file(home), "utf8") : null
  }
  const root = () => join(parent, readdirSync(parent).find(name => name.startsWith("openchamber-babel-")))
  run({ t, checkout, directory, start, stage, read, file, root })
})

local("only registered worktrees inherit matching sources and tools from another checkout", ({ t, checkout, directory, start, stage, read, file }) => {
  const module = "packages/ui/src/Button.tsx"
  const source = "export const Button = () => <button />"
  const standInputs = ["scripts/verify/vite-stand.mjs", "scripts/verify/react-babel-worker.mjs"]
  const portable = JSON.stringify({ code: "compiled", map: { version: 3, sources: [`@@openchamber-checkout-root@@/${module}`], sourcesContent: [source] } })
  const umask = process.umask(0o022)
  t.after(() => process.umask(umask))
  function prepare(path) {
    mkdirSync(join(path, "packages/ui/src"), { recursive: true })
    mkdirSync(join(path, "packages/web"), { recursive: true })
    mkdirSync(join(path, "scripts/verify"), { recursive: true })
    writeFileSync(join(path, module), source)
    for (const name of ["bun.lock", "packages/web/vite.config.ts", "packages/web/vite-react-babel-cache.ts", ...standInputs]) writeFileSync(join(path, name), "same")
    for (const name of ["@vitejs/plugin-react", "@rolldown/plugin-babel", "@babel/core", "babel-plugin-react-compiler", "vite"]) {
      const folder = join(path, "node_modules", name)
      mkdirSync(folder, { recursive: true })
      writeFileSync(join(folder, "package.json"), JSON.stringify({ name, version: "1" }))
    }
  }
  prepare(checkout)
  const linked = directory()
  prepare(linked)
  const registration = join(checkout, ".git/worktrees/feature")
  mkdirSync(registration, { recursive: true })
  writeFileSync(join(registration, "commondir"), "../..\n")
  writeFileSync(join(linked, ".git"), `gitdir: ${registration}\n`)
  const fromLinked = () => read({ checkout: linked })
  stage(portable).finish(true)
  assert.equal(fromLinked(), null)
  writeFileSync(join(registration, "gitdir"), `${linked}/.git\n`)
  assert.equal(fromLinked(), portable)
  chmodSync(join(checkout, ".git/worktrees"), 0o777)
  assert.equal(fromLinked(), null, "anyone could have registered this worktree")
  chmodSync(join(checkout, ".git/worktrees"), 0o775)
  const ownGroup = process.platform === "linux" && process.getgid() === process.getuid()
  assert.equal(fromLinked(), ownGroup ? portable : null)
  chmodSync(join(checkout, ".git/worktrees"), 0o755)
  assert.equal(read({ checkout: linked, cold: true }), null)
  assert.equal(read({ checkout: linked, scope: "react-lab" }), null)
  for (const input of standInputs) {
    const path = join(linked, input)
    writeFileSync(path, "changed")
    assert.equal(fromLinked(), null)
    rmSync(path)
    assert.equal(fromLinked(), null)
    writeFileSync(path, "same")
    assert.equal(fromLinked(), portable)
    const pending = stage("must not publish")
    const original = join(checkout, input)
    rmSync(original)
    pending.finish(true)
    writeFileSync(original, "same")
    assert.equal(read(), portable)
  }
  writeFileSync(join(linked, module), "changed")
  assert.equal(fromLinked(), null)
  writeFileSync(join(linked, module), source)
  for (const name of ["@rolldown/plugin-babel", "@babel/core", "babel-plugin-react-compiler"]) {
    const patched = join(linked, "node_modules", name, "index.js")
    writeFileSync(patched, "patched")
    assert.equal(fromLinked(), null, name)
    rmSync(patched)
    assert.equal(fromLinked(), portable, name)
  }
  stage(portable.replace(module, "node_modules/external/index.js")).finish(true)
  assert.equal(fromLinked(), null)
  stage(portable).finish(true)
  const home = directory()
  const snapshot = start({ checkout: linked })
  snapshot.restore(home)
  writeFileSync(file(home), "local only")
  snapshot.stage(home)
  snapshot.finish(true)
  assert.equal(fromLinked(), "local only")
  assert.equal(read(), portable)
  const sibling = directory()
  prepare(sibling)
  const second = join(checkout, ".git/worktrees/sibling")
  mkdirSync(second)
  writeFileSync(join(second, "commondir"), "../..\n")
  writeFileSync(join(second, "gitdir"), `${sibling}/.git\n`)
  writeFileSync(join(sibling, ".git"), `gitdir: ${second}\n`)
  assert.equal(read({ checkout: sibling }), portable, "a newer cache with nothing usable is passed over")
  const button = portable.replace("compiled", "compiled in the worktree")
  writeFileSync(file(home), button)
  const newer = start({ checkout: linked })
  newer.stage(home)
  newer.finish(true)
  assert.equal(read({ checkout: sibling }), button, "a sibling worktree's newer cache wins")
  rmSync(join(checkout, "node_modules/vite"), { recursive: true })
  assert.equal(read({ checkout: sibling }), button, "a main checkout without an install does not get in the way")
})

local("only a successful local run in this checkout can seed a fresh private home", ({ directory, start, stage, read, file }) => {
  const value = JSON.stringify({ code: "export default 1", map: null })
  const first = stage(value)
  assert.equal(read(), null)
  first.finish(true)
  const home = directory()
  assert.equal(start().restore(home).copied, 1)
  writeFileSync(file(home), "private changes")
  assert.equal(read(), value)
  assert.equal(read({ checkout: directory() }), null)
  assert.equal(read({ scope: "react-lab" }), null)
  assert.equal(read({ cold: true }), null)
  assert.equal(start({ env: { CI: "true" } }), undefined)
  assert.equal(start({ env: { GITHUB_ACTIONS: "true" } }), undefined)
})

local("a named directory carries the snapshot between machines and checkouts, CI included", ({ directory, start, file, read }) => {
  const env = { CI: "true", OPENCHAMBER_VERIFY_SNAPSHOT_DIR: join(directory(), "carried") }
  const home = directory()
  mkdirSync(join(home, ".cache/openchamber/react-babel"), { recursive: true })
  writeFileSync(file(home), "compiled")
  const snapshot = start({ env })
  snapshot.stage(home)
  snapshot.finish(true)
  assert.equal(read({ env, checkout: directory() }), "compiled")
  assert.equal(read(), null)
})

local("overlapping runs cannot expose pending or failed writes", ({ t, stage, read, root }) => {
  const now = Date.now()
  t.mock.method(Date, "now", () => now)
  const first = stage('{"code":"first"}')
  const second = stage('{"code":"second"}')
  first.finish(true)
  // The highest possible id: only the stamp can put a later run after this one.
  const published = readdirSync(root()).find(name => name.startsWith("ready-"))
  renameSync(join(root(), published), join(root(), `ready-${now}-ffffffff-ffff-ffff-ffff-ffffffffffff`))
  assert.equal(read(), '{"code":"first"}')
  second.finish(false)
  assert.equal(read(), '{"code":"first"}')
  const third = stage('{"code":"third"}')
  assert.equal(read(), '{"code":"first"}')
  third.finish(true)
  assert.equal(readdirSync(root()).length, 1)
  assert.equal(read(), '{"code":"third"}')
})

local("corrupt, expired and redirected entries are cold misses", ({ directory, read, root, stage }) => {
  const value = '{"code":"original"}'
  stage(value).finish(true)
  const generation = join(root(), readdirSync(root())[0])
  const entry = join(generation, readdirSync(generation)[0])
  writeFileSync(entry, '{"code":"different"}')
  assert.equal(read(), null)
  writeFileSync(entry, value)
  utimesSync(entry, 0, 0)
  assert.equal(read(), null)
  rmSync(entry)
  const other = join(directory(), "foreign")
  writeFileSync(other, value)
  symlinkSync(other, entry)
  assert.equal(read(), null)
})
