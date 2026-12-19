import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { parseArgs } from "node:util"
import { acquireMacHeavyJob } from "../../../scripts/lib/mac-check-coordination.mjs"
import { startBrowser } from "../../../scripts/verify/browser.mjs"
import { createGuardReader, describeHostedRequests } from "../../../scripts/verify/guard.mjs"
import { enterNamespace } from "../../../scripts/verify/namespace.mjs"
import { acquireSlot } from "../../../scripts/verify/slots.mjs"
import { DEFAULT_MODEL, prepareStandTools, startStand } from "../../../scripts/verify/stand.mjs"
import { openView } from "./page.mjs"
import { babelSnapshot } from "../../../scripts/verify/babel-snapshot.mjs"

const { values: { keep, headed, measure, view, out, cold } } = parseArgs({ options: {
  keep: { type: "boolean" }, headed: { type: "boolean" }, measure: { type: "boolean" },
  out: { type: "string" }, cold: { type: "boolean" },
  view: { type: "string", default: "diff" },
} })
if (!["chat", "diff", "split"].includes(view)) throw new Error("Choose --view chat, diff or split")
const log = message => console.error(message)
const output = data => console.log(JSON.stringify(data))
using coordination = { [Symbol.dispose]: await acquireMacHeavyJob("react-lab", log) }
const start = performance.now()
const elapsed = () => Math.round(performance.now() - start)
async function time(phase, fn) {
  const before = elapsed()
  const result = await fn()
  const at = elapsed()
  if (measure) output({ phase, ms: at - before, at })
  return result
}

function metrics(stand, stage) {
  const dev = readFileSync(stand.serverLog, "utf8")
  const last = [...dev.matchAll(/^lab-babel (.*)$/gm)].at(-1)
  if (!last) throw new Error("Vite did not report React Babel measurements")
  const cache = join(stand.home, ".cache", "openchamber", "react-babel")
  output({ stage, ...JSON.parse(last[1]), ...stand.restored, cacheEntries: readdirSync(cache).length })
}

async function run() {
  const release = await time("slot", () => acquireSlot({ log }))
  const logsDir = mkdtempSync(join(tmpdir(), "react-lab-app-"))
  let stopStand, browser, stand, guard
  const snapshot = babelSnapshot({ scope: "react-lab", cold, log })
  let complete = false
  const stopped = Promise.withResolvers()
  let closing = false
  const stop = () => {
    closing = true
    stopped.resolve()
  }
  process.on("SIGINT", stop)
  process.on("SIGTERM", stop)
  function refuseHosted() {
    const requests = guard?.()
    if (requests?.length) throw new Error(describeHostedRequests(requests))
  }
  try {
    if (out) mkdirSync(out, { mode: 0o700 })
    stand = await time("stand", () => startStand({
      logsDir, log, snapshot, onStop: fn => { stopStand = fn },
      vitePlugin: measure ? new URL("./vite.mjs", import.meta.url).href : undefined,
    }))
    guard = createGuardReader(stand.guardLog)
    if (closing) return
    browser = await time("browser", () => startBrowser({ headed, onSpawn: stand.trackProcess }))
    for (let visit = 1; !closing && visit <= (measure ? 2 : 1); visit++) {
      const entered = elapsed()
      const { failure } = await time("reset", () => stand.reset())
      if (failure) throw new Error(failure)
      const page = await time("page", () => browser.newPage())
      const { sessionId } = await time("create", () => stand.cli(["create", "--title", "React Lab"]))
      await time("send", () => stand.cli(["send", "--session", sessionId, "--prompt", "Так, виправ у retry.ts.", "--model", DEFAULT_MODEL, "--wait", "--timeout", "90"]))
      refuseHosted()
      const url = `${stand.uiUrl}/?session=${encodeURIComponent(sessionId)}`
      await openView(page, url, { view, measure, time, capture: async stage => {
        if (measure) metrics(stand, stage)
        if (out) await page.screenshot(join(out, `${visit}-${stage}.png`))
      } })
      refuseHosted()
      if (visit === 1) await time("stage", () => snapshot?.stage(stand.home))
      const hold = keep && (!measure || visit === 2)
      output({ event: "ready", visit, view, ms: elapsed(), visitMs: elapsed() - entered, ...(hold && { pid: process.pid, url, cdp: page.client.socket.url }) })
      if (hold) {
        page.client.socket.addEventListener("close", stop, { once: true })
        await stopped.promise
      }
      if (page.client.socket.readyState === WebSocket.OPEN) await page.dispose()
      complete = !measure || visit === 2
    }
  } finally {
    let cleaned = false
    try {
      try { await time("browserStop", () => browser?.stop()) }
      finally { await time("standStop", () => stopStand?.()) }
      refuseHosted()
      if (stand && existsSync(stand.root)) throw new Error("Stand root survived cleanup")
      cleaned = true
    } finally {
      snapshot?.finish(complete && cleaned)
      release()
      rmSync(logsDir, { recursive: true, force: true })
      process.off("SIGINT", stop)
      process.off("SIGTERM", stop)
    }
    output({ event: "closed", ms: elapsed() })
  }
}

await time("tools", prepareStandTools)
const code = await enterNamespace()
if (code === null) await run()
else process.exitCode = code
