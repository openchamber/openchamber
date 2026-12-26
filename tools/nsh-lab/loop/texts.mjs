// What the ratchet of `check:changed` finds in the text of the changed files, on the author's Mac and in about a second. The same
// check on the build server took 20 to 60, and an author who asked for types or tests first learned of a comment minutes later.
//
//   node texts.mjs NODE_MODULES BASE TREE    in a copy. Ends with 10 if a landing would refuse the change, 0 if not, else it could not tell.
//
// It has no say in a landing: the server and the queue check everything again.
import { execFileSync, spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, relative, resolve } from "node:path"
import { pathToFileURL } from "node:url"

const [modules, base, tree] = process.argv.slice(-3) // Also with `node -e`, where no file comes before them.
const CONFIG = "oxlint.anti-slop.config.ts", LINTED = /\.(ts|tsx|js|jsx|mjs|cjs)$/, MOST = 1500
// What tools/oxlint reads outside its own folder. Without these no rule loads, and this check finds nothing.
const READ = ["tools/page-css/strangers.ts", "tools/page-css/words.ts", "src/web/page/classes.ts", "tests/ui/page-classes.cases.json"].map((file) => `packages/nsh/${file}`)
const git = (args, options) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"], ...options })

const work = mkdtempSync(join(tmpdir(), "nsh-texts-"))
process.on("exit", () => rmSync(work, { recursive: true, force: true }))
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(signal, () => process.exit(1))

function unpack(name, commit, files) {
  const folder = join(work, name)
  mkdirSync(folder)
  // The rules last and for both sides from the edit, as the check has them: a new rule must not find its whole backlog new.
  const read = git(["ls-tree", "--name-only", tree, "--", ...READ]).split("\n").filter(Boolean)
  for (const [from, paths] of [[tree, ["package.json", "scripts", ...read]], [commit, files], [tree, ["tools/oxlint", CONFIG]]]) {
    if (paths.length) execFileSync("tar", ["x", "-C", folder], { input: git(["--literal-pathspecs", "archive", from, "--", ...paths], { encoding: "buffer" }) })
  }
  return folder
}

const status = git(["diff", "--name-status", "--no-renames", base, tree]).split("\n").map((line) => line.split("\t")).filter(([, file]) => file && LINTED.test(file))
const now = status.filter(([kind]) => kind !== "D").map(([, file]) => file), before = status.filter(([kind]) => kind !== "A").map(([, file]) => file)
if (!now.length) process.exit(0)
if (now.length + before.length > MOST) process.exit(1)

symlinkSync(modules, join(work, "node_modules"))
const folders = { now: unpack("now", tree, now), before: unpack("before", base, before) }
const wanted = JSON.parse(readFileSync(join(folders.now, "package.json"), "utf8")).devDependencies?.oxlint
if (JSON.parse(readFileSync(join(modules, "oxlint/package.json"), "utf8")).version !== wanted) process.exit(1)
// The rules of what counts as grown are the check's own.
const { findOversizedGrowth, findRatchetViolations, parseOxlintReport, parseRenames } = await import(pathToFileURL(join(folders.now, "scripts/check-changed.mjs")))

async function lint(folder, files) {
  if (!files.length) return []
  const run = spawn(join(modules, ".bin/oxlint"), ["-c", CONFIG, "-f", "json", ...files], { cwd: folder, stdio: ["ignore", "pipe", "ignore"] })
  let said = ""
  run.stdout.setEncoding("utf8").on("data", (part) => { said += part })
  await new Promise((done, fail) => run.on("close", done).on("error", fail))
  return parseOxlintReport(said).map(({ filename, code = "does not parse", message, labels }) => ({ file: relative(folder, resolve(folder, filename)), code, message, line: labels?.[0]?.span?.line }))
}
const [found, had] = await Promise.all([lint(folders.now, now), lint(folders.before, before)])
const counted = (list) => list.reduce((counts, { file, code }) => counts.set(`${file}\0${code}`, (counts.get(`${file}\0${code}`) ?? 0) + 1), new Map())

const lines = (name, file) => existsSync(join(folders[name], file)) ? readFileSync(join(folders[name], file), "utf8").replace(/\n$/, "").split("\n") : null
const grown = findRatchetViolations(counted(had), counted(found))
for (const { rule, base: old, current, files } of grown) {
  console.log(`  ${rule}: ${old} → ${current}`)
  for (const file of files) {
    const known = new Set(lines("before", file)), all = lines("now", file)
    for (const { line } of found.filter((one) => one.file === file && one.code === rule && !known.has(all[one.line - 1]))) console.log(`    ${file}:${line}  ${(all[line - 1] ?? "").trim().slice(0, 100)}`)
  }
}
const renames = parseRenames(git(["diff", "--break-rewrites", "--find-copies", "--name-status", base, tree]))
const sizes = now.map((file) => {
  const basePath = renames.get(file) ?? file
  return { file, basePath, baseLines: lines("before", basePath)?.length ?? null, currentLines: lines("now", file).length }
})
const long = findOversizedGrowth(sizes)
for (const { file, baseLines, currentLines } of long) console.log(`  ${file}: ${baseLines ?? "new"} → ${currentLines} lines, over the limit of 800`)
process.exit(grown.length || long.length ? 10 : 0)
