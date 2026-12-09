/** Where the machine's reference stand keeps its pid, state, socket and logs. */

import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import process from "node:process"

import { referenceHome } from "./key.mjs"

export const paths = () => {
  const home = referenceHome()
  return {
    home,
    pid: join(home, "daemon.pid"),
    state: join(home, "daemon.json"),
    log: join(home, "daemon.log"),
    logs: join(home, "logs"),
    socket: process.platform === "win32" ? `\\\\.\\pipe\\openchamber-reference-${Buffer.from(home).toString("hex").slice(-16)}` : join(home, "control.sock"),
  }
}

export const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === "EPERM"
  }
}

/** The daemon's pid when one holds the pid file, else null. */
export const runningPid = () => {
  const { pid } = paths()
  if (!existsSync(pid)) return null
  const value = Number(readFileSync(pid, "utf8").trim())
  return Number.isInteger(value) && value > 0 && alive(value) ? value : null
}

