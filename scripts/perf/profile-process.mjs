import { spawn } from "node:child_process"
import { once } from "node:events"
import { acquireMacHeavyJob } from "../lib/mac-check-coordination.mjs"
import { stopMonitoredGroup } from "../verify/processes.mjs"

// A profiler can be killed between spawning a target and recording its PID.
// Let the monitor own the target from birth and hold its own lock through teardown.
export function spawnProfileProcess(command, args, options) {
  if (process.platform !== "darwin" || process.env.CI || process.env.GITHUB_ACTIONS) return spawn(command, args, options)
  const monitor = spawn(process.execPath, [import.meta.filename, String(process.pid), command, ...args], {
    ...options, detached: true, stdio: [...options.stdio, "ipc"],
  })
  monitor.once("message", ({ pid }) => { monitor.targetPid = pid })
  monitor.stopProfile = async () => {
    if (monitor.exitCode !== null || monitor.signalCode) return []
    const done = once(monitor, "exit")
    if (monitor.connected) monitor.disconnect()
    await done
    return []
  }
  return monitor
}

async function monitorTarget() {
  const [owner, command, ...args] = process.argv.slice(2)
  const stop = Promise.withResolvers()
  for (const event of ["disconnect", "SIGTERM", "SIGINT", "SIGHUP"]) process.once(event, stop.resolve)
  using coordination = { [Symbol.dispose]: await acquireMacHeavyJob("profile") }
  if (!process.connected || process.ppid !== Number(owner)) return
  const target = spawn(command, args, { stdio: ["ignore", "inherit", "inherit"] })
  const exited = once(target, "exit")
  if (target.pid) process.send({ pid: target.pid }, error => { if (error) stop.resolve() })
  try {
    await Promise.race([exited, stop.promise])
    await stopMonitoredGroup()
    process.exitCode = target.exitCode ?? 1
  } finally {
    target.unref()
    if (process.connected) process.disconnect()
  }
}

if (import.meta.main && process.send) await monitorTarget()
