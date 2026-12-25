/**
 * Shared Chrome DevTools Protocol helpers for OpenChamber performance tooling.
 *
 * `scripts/profile-browser.mjs` and `scripts/profile-idle.mjs` both drive Chrome
 * over CDP. Launching, target discovery, and the minimal protocol client live
 * here so both entry points stay thin and behave identically.
 */

import { spawn } from "node:child_process"
import { createServer } from "node:net"
import { existsSync, mkdtempSync, readdirSync, readlinkSync, rmSync } from "node:fs"
import { platform, tmpdir } from "node:os"
import { join, resolve } from "node:path"
import process from "node:process"

export const wait = (milliseconds) => new Promise((resolveWait) => setTimeout(resolveWait, milliseconds))

const chromeCandidates = () => {
  if (platform() === "darwin") {
    return [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
    ]
  }
  if (platform() === "win32") {
    return [
      join(process.env.PROGRAMFILES ?? "", "Google/Chrome/Application/chrome.exe"),
      join(process.env["PROGRAMFILES(X86)"] ?? "", "Google/Chrome/Application/chrome.exe"),
      join(process.env.LOCALAPPDATA ?? "", "Google/Chrome/Application/chrome.exe"),
    ]
  }
  return ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"]
}

export const resolveChrome = (explicit) => {
  if (explicit) {
    const candidate = resolve(explicit)
    if (!existsSync(candidate)) throw new Error(`Chrome executable not found: ${candidate}`)
    return candidate
  }
  const candidate = chromeCandidates().find((path) => path && existsSync(path))
  if (!candidate) throw new Error("Chrome/Chromium was not found. Pass its path with --chrome.")
  return candidate
}

export const reservePort = () => new Promise((resolvePort, reject) => {
  const server = createServer()
  server.unref()
  server.on("error", reject)
  server.listen(0, "127.0.0.1", () => {
    const address = server.address()
    if (!address || typeof address === "string") {
      server.close()
      reject(new Error("Could not reserve a Chrome debugging port"))
      return
    }
    const port = address.port
    server.close(() => resolvePort(port))
  })
})

const waitForJson = async (url, timeoutMs = 15_000) => {
  const deadline = Date.now() + timeoutMs
  let lastError
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url)
      if (response.ok) return await response.json()
    } catch (error) {
      lastError = error
    }
    await wait(100)
  }
  throw new Error(`Chrome debugging endpoint did not start: ${lastError?.message ?? url}`)
}

export const createPageTarget = async (port) => {
  const baseUrl = `http://127.0.0.1:${port}`
  await waitForJson(`${baseUrl}/json/version`)

  try {
    const response = await fetch(`${baseUrl}/json/new?${encodeURIComponent("about:blank")}`, { method: "PUT" })
    if (response.ok) {
      const target = await response.json()
      if (target?.type === "page" && target.webSocketDebuggerUrl) return target
    }
  } catch {
    // Some Chromium variants do not expose /json/new; use their startup page.
  }

  const targets = await waitForJson(`${baseUrl}/json`)
  const target = targets.find((entry) => entry.type === "page" && entry.webSocketDebuggerUrl)
  if (!target) throw new Error("Chrome did not expose or create a page target")
  return target
}

/**
 * The page target of a browser that is already running, such as the desktop
 * shell launched with `--remote-debugging-port`: its application window, not
 * a DevTools page and not a blank tab.
 */
export const findPageTarget = async (port) => {
  const targets = await waitForJson(`http://127.0.0.1:${port}/json`)
  const pages = targets.filter((entry) => entry.type === "page" && entry.webSocketDebuggerUrl && !entry.url.startsWith("devtools://"))
  const target = pages.find((entry) => entry.url !== "about:blank") ?? pages[0]
  if (!target) throw new Error(`No page target is exposed on port ${port}`)
  return target
}

/**
 * Chrome throttles timers and stops producing frames for windows it considers
 * backgrounded or occluded. A profiling run must never silently measure a
 * throttled renderer, so occlusion and background throttling are disabled for
 * every launch: without these the idle report shows zero layouts per second
 * regardless of how much work the page actually schedules.
 */
const ANTI_THROTTLING_ARGS = [
  "--disable-background-timer-throttling",
  "--disable-backgrounding-occluded-windows",
  "--disable-renderer-backgrounding",
  "--disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling",
]

const TEMPORARY_PROFILE_PREFIX = "openchamber-perf-"

const isProcessAlive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === "EPERM"
  }
}

/**
 * Removes temporary profiles left by earlier runs. Ad hoc probe scripts take
 * `.dir` and never call `removeAfter`, and a killed run never gets to it: about
 * 65 MB each, they once filled 32 GB of $TMPDIR in two days. A running Chrome
 * holds `SingletonLock`, a symlink to `<host>-<pid>`, so a profile whose lock
 * names a dead process is stale. A profile without that symlink stays: Windows
 * keeps a plain lock file, so there its age says nothing about a live Chrome.
 */
const sweepStaleProfiles = () => {
  const root = tmpdir()
  let entries
  try {
    entries = readdirSync(root).filter((entry) => entry.startsWith(TEMPORARY_PROFILE_PREFIX))
  } catch {
    return
  }
  for (const entry of entries) {
    const dir = join(root, entry)
    try {
      const pid = Number(readlinkSync(join(dir, "SingletonLock")).split("-").pop())
      if (Number.isInteger(pid) && pid > 0 && !isProcessAlive(pid)) rmSync(dir, { recursive: true, force: true })
    } catch {
      // No lock symlink, another run removed it first, or a file is held open.
    }
  }
}

/**
 * The Chrome profile for one run. `--profile-dir` keeps a directory the caller
 * owns; without it every run gets a fresh temporary profile, removed once
 * Chrome exits, and profiles earlier runs left behind are swept first. The app
 * keeps sidebar state, the last session, panel widths and the rail order in
 * localStorage per origin, so a shared default profile carried one run's (and
 * one build's) state into the next.
 */
export const resolveProfileDir = (explicit, name) => {
  if (explicit) return { dir: resolve(explicit), temporary: false, removeAfter: () => {} }
  sweepStaleProfiles()
  const dir = mkdtempSync(join(tmpdir(), `${TEMPORARY_PROFILE_PREFIX}${name}-`))
  return {
    dir,
    temporary: true,
    /** Removes the profile when `chromeProcess` exits (now, if it already has). */
    removeAfter: (chromeProcess) => {
      // Chrome's helpers can still be writing into the profile as the main
      // process exits; the retries ride out the ENOTEMPTY that throws.
      const remove = () => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
      if (!chromeProcess || chromeProcess.exitCode !== null || chromeProcess.signalCode !== null) remove()
      else chromeProcess.once("exit", remove)
    },
  }
}

export const chromeAutomationArgs = ({ profileDir, port, headless, extraArgs = [] }, os = platform()) => {
  // A killed Chrome can leave a 1.4 GB copy of its app bundle in $TMPDIR.
  // Chrome reads one feature list, including any features the probe adds.
  const disabled = new Set(["MacAppCodeSignClone"])
  const args = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profileDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
  ]
  // A temporary HOME and profile still let Chrome reach the login keychain. On
  // Linux it asks the desktop secret service over D-Bus, and a machine whose
  // service never answers holds the first page load for 25 seconds.
  if (os === "darwin") args.push("--use-mock-keychain")
  if (os !== "win32") args.push("--password-store=basic")
  for (const arg of extraArgs) {
    const key = arg.split("=", 1)[0]
    if (key === "--") throw new Error("Chrome extraArgs must not terminate switch parsing")
    if (key === "--user-data-dir") continue
    if (os === "darwin" && key === "--use-mock-keychain") continue
    if (os !== "win32" && key === "--password-store") continue
    if (key === "--disable-features") {
      for (const feature of arg.slice(key.length + 1).split(",")) if (feature) disabled.add(feature)
    } else {
      args.push(arg)
    }
  }
  args.push(`--disable-features=${[...disabled].join(",")}`, "about:blank")
  if (headless) args.unshift("--headless=new", "--disable-gpu")
  return args
}

export const launchChrome = ({ chrome, profileDir, port, headless, extraArgs = [], wrap = (executable, args) => ({ executable, args }) }) => {
  const args = chromeAutomationArgs({ profileDir, port, headless, extraArgs: [...ANTI_THROTTLING_ARGS, ...extraArgs] })
  // Chrome refuses to start as root with its sandbox on, which is how
  // containers and CI runners usually run it.
  if (process.getuid?.() === 0) args.unshift("--no-sandbox")
  const command = wrap(chrome, args)
  return spawn(command.executable, command.args, { stdio: "ignore" })
}

export class CdpClient {
  constructor(url) {
    this.socket = new WebSocket(url)
    this.nextId = 1
    this.pending = new Map()
    this.listeners = new Map()
  }

  async connect() {
    await new Promise((resolveConnect, reject) => {
      this.socket.addEventListener("open", resolveConnect, { once: true })
      this.socket.addEventListener("error", reject, { once: true })
    })
    // A dropped connection fails what is waiting on it instead of leaving it
    // pending until the send timeout.
    this.socket.addEventListener("close", () => {
      for (const [id, pending] of this.pending) {
        this.pending.delete(id)
        pending.reject(new Error("CDP connection closed"))
      }
    })
    this.socket.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data))
      if (message.id) {
        const pending = this.pending.get(message.id)
        if (!pending) return
        this.pending.delete(message.id)
        if (message.error) pending.reject(new Error(message.error.message))
        else pending.resolve(message.result ?? {})
        return
      }
      for (const listener of this.listeners.get(message.method) ?? []) listener(message.params ?? {})
    })
  }

  // Bounded: a reply that never arrives once left a capture waiting for half
  // an hour with its own --timeout unable to fire. Generous enough for
  // Profiler.stop and Tracing.end on long captures.
  send(method, params = {}, { timeoutMs = 300_000 } = {}) {
    const id = this.nextId++
    return new Promise((resolveSend, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`CDP ${method} got no reply within ${Math.round(timeoutMs / 1000)}s`))
      }, timeoutMs)
      const settle = (callback) => (value) => { clearTimeout(timer); callback(value) }
      this.pending.set(id, { resolve: settle(resolveSend), reject: settle(reject) })
      this.socket.send(JSON.stringify({ id, method, params }))
    })
  }

  on(method, listener) {
    const listeners = this.listeners.get(method) ?? new Set()
    listeners.add(listener)
    this.listeners.set(method, listeners)
    return () => listeners.delete(listener)
  }

  once(method, timeoutMs = 15_000) {
    return new Promise((resolveEvent, reject) => {
      const timeout = setTimeout(() => {
        unsubscribe()
        reject(new Error(`Timed out waiting for ${method}`))
      }, timeoutMs)
      const unsubscribe = this.on(method, (params) => {
        clearTimeout(timeout)
        unsubscribe()
        resolveEvent(params)
      })
    })
  }

  close() {
    this.socket.close()
  }
}

export const evaluateValue = async (client, expression) => {
  const result = await client.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })
  return result.result?.value ?? null
}
