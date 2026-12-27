#!/usr/bin/env node
/**
 * Keeps dozens of agents working on a perf stand, for as long as it runs.
 *
 * Each lead starts its subagents through OpenCode's own `subagent` tool and
 * all of them think, stream, read, write and run shell commands against the
 * fixture provider. A lead that finished is replaced by a new one, so the
 * number of working agents holds while turns start and end as they do on a
 * working machine. `profile:load` measures a page while this runs.
 *
 *   node scripts/perf/load-agents.mjs --url http://127.0.0.1:4799 --root <stand> --leads 10 --children 3
 *
 * Prints one JSON line per change with the lead sessions that are working.
 */

import { existsSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import process from "node:process"

import { wait } from "./cdp.mjs"
import { ensureProject } from "./isolated-server.mjs"

const HELP = `Usage: node scripts/perf/load-agents.mjs --url <url> --root <stand root> [options]

Options:
  --leads <n>      Lead sessions working at once (default: 10)
  --children <n>   Subagents each lead starts, 3 or 6 (default: 3)
  --help           Show this help`

const parseArgs = (argv) => {
  const options = { url: null, root: null, leads: 10, children: 3 }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (value === "--help") { console.log(HELP); process.exit(0) }
    else if (value === "--url") options.url = argv[++index]
    else if (value === "--root") options.root = resolve(argv[++index])
    else if (value === "--leads") options.leads = Number(argv[++index])
    else if (value === "--children") options.children = Number(argv[++index])
    else throw new Error(`Unknown option: ${value}`)
  }
  if (!options.url || !options.root) throw new Error("--url and --root are required")
  // The prompts go to whatever server answers, so it must be a stand's own.
  if (!existsSync(join(options.root, "state/oc-data/settings.json"))) throw new Error(`${options.root} is not a perf stand`)
  return options
}

const control = async (url, action, input) => {
  const response = await fetch(new URL("/api/openchamber/control", url), {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, input }),
  })
  const body = await response.json().catch(() => null)
  if (!response.ok) throw new Error(`${action} answered ${response.status}: ${JSON.stringify(body).slice(0, 300)}`)
  return body
}

const main = async () => {
  const options = parseArgs(process.argv.slice(2))
  const { projects } = JSON.parse(readFileSync(join(options.root, "state/oc-data/settings.json"), "utf8"))
  const directories = projects.map((project) => project.path).filter((path) => path.startsWith(`${options.root}/`))
  if (directories.length === 0) throw new Error("The stand's projects lie outside its root")
  for (const directory of directories) ensureProject(directory)

  const leads = new Map()
  let started = 0
  const startLead = async () => {
    const directory = directories[started % directories.length]
    started += 1
    const { sessionId } = await control(options.url, "session.create", {
      directory, title: `Load lead ${started}`, prompt: `Lead ${started}: audit the module graph.`, model: `perf/load-lead-${options.children}-300cps`,
    })
    leads.set(sessionId, directory)
  }
  const report = () => console.log(JSON.stringify({ at: new Date().toISOString(), leads: [...leads].map(([sessionId, directory]) => ({ sessionId, directory })) }))

  while (true) {
    for (const [sessionId, directory] of leads) {
      const status = await control(options.url, "session.status", { sessionId, directory }).catch(() => null)
      const type = status?.sessionStatus?.type ?? status?.status
      if (type === "idle") leads.delete(sessionId)
    }
    const missing = options.leads - leads.size
    let failure = null
    for (let index = 0; index < missing; index += 1) {
      // A project opened for the first time answers before its model list is read.
      await startLead().catch((error) => { failure = error })
    }
    if (failure) console.error(`retrying: ${failure.message}`)
    if (missing > 0) report()
    await wait(failure ? 3_000 : 15_000)
  }
}

main().catch((error) => {
  console.error(`load-agents failed: ${error.message}`)
  process.exitCode = 1
})
