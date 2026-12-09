/** Resident memory of a process and everything it started, by kind, from `ps`. */

import { execFileSync } from "node:child_process"

const kindOf = (command) => {
  if (/Chrome|chrom/i.test(command)) return "chrome"
  if (/vite|esbuild/i.test(command)) return "vite"
  if (/opencode/i.test(command)) return "opencode"
  if (/bun|node/i.test(command)) return "server"
  return "other"
}

/**
 * Sums the RSS of `pid` and its descendants (shared pages counted once per
 * process, as `ps` reports them). Null where `ps` is missing (Windows).
 */
export const processTreeMemory = (pid) => {
  if (process.platform === "win32") return null
  let output
  try {
    output = execFileSync("ps", ["-axo", "pid=,ppid=,rss=,command="], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
  } catch {
    return null
  }
  const rows = output.trim().split("\n").map((line) => {
    const [, child, parent, rss, command] = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(line) ?? []
    return { pid: Number(child), ppid: Number(parent), rssKb: Number(rss), command: command ?? "" }
  })
  const tree = new Set([pid])
  for (let grew = true; grew;) {
    grew = false
    for (const row of rows) if (!tree.has(row.pid) && tree.has(row.ppid)) { tree.add(row.pid); grew = true }
  }
  const byKind = {}
  let total = 0
  for (const row of rows.filter((candidate) => tree.has(candidate.pid))) {
    const kind = kindOf(row.command)
    byKind[kind] = (byKind[kind] ?? 0) + row.rssKb
    total += row.rssKb
  }
  const mb = (kb) => Math.round(kb / 1024)
  return { processes: tree.size, rssMb: mb(total), byKindMb: Object.fromEntries(Object.entries(byKind).map(([kind, kb]) => [kind, mb(kb)])) }
}
