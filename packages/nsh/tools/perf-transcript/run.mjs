import { execFileSync, spawn } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync, createWriteStream } from "node:fs"
import { join } from "node:path"

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const at = args.indexOf(name)
  return at >= 0 ? args[at + 1] : fallback
}
const appPath = opt("--app")
const round = opt("--round", "1")
const out = opt("--out")
const winctl = opt("--winctl")
const probe = opt("--probe", null)
const AX_CLIENT = `${process.env.HOME}/.local/bin/openchamber-perf-native-ax`
const SCROLL = { warm: 20, seconds: 15, px: 200, interval: 16, span: 12000, fx: 0.62, fy: 0.5 }
if (!appPath || !out || !winctl) {
  console.error("usage: run.mjs --app <OpenChamber.app> --round <n> --out <dir> --winctl <binary> [--probe tall|selection]")
  process.exit(2)
}

const dir = join(out, probe ? `${probe}-${round}` : `round-${round}`)
mkdirSync(dir, { recursive: true })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const sh = (cmd, argv, options = {}) => execFileSync(cmd, argv, { encoding: "utf8", ...options })
const log = (...parts) => {
  const line = `[${new Date().toISOString()}] ${parts.join(" ")}`
  console.log(line)
  writeFileSync(join(dir, "run.log"), `${line}\n`, { flag: "a" })
}

const cpuSeconds = (pid) => {
  try {
    const text = sh("ps", ["-o", "time=", "-p", String(pid)]).trim()
    const parts = text.split(":").map(Number)
    return parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : parts[0] * 60 + parts[1]
  } catch {
    return null
  }
}
const footprintMb = (pid) => {
  try {
    const text = sh("/usr/bin/footprint", ["-p", String(pid)], { timeout: 30_000 })
    const m = text.match(/phys_footprint:\s*([\d.]+)\s*(KB|MB|GB)/i)
    return m ? Math.round(+m[1] * { KB: 1 / 1024, MB: 1, GB: 1024 }[m[2].toUpperCase()] * 10) / 10 : null
  } catch {
    return null
  }
}
const windowServer = Number(sh("pgrep", ["-x", "WindowServer"]).trim().split("\n")[0])
const loadAverage = () => sh("sysctl", ["-n", "vm.loadavg"]).trim()

async function measureCpu(pid, run) {
  const before = { app: cpuSeconds(pid), ws: cpuSeconds(windowServer), t: Date.now() }
  const extra = await run()
  const after = { app: cpuSeconds(pid), ws: cpuSeconds(windowServer), t: Date.now() }
  const seconds = (after.t - before.t) / 1000
  const pct = (a, b) => (a == null || b == null ? null : Math.round(((b - a) / seconds) * 1000) / 10)
  return { seconds: Math.round(seconds * 10) / 10, app: pct(before.app, after.app), windowServer: pct(before.ws, after.ws), extra }
}

let axLabel = null
const startAx = (pid) => {
  axLabel = `com.openchamber.perf.ax.${process.pid}.${round}`
  sh("launchctl", ["submit", "-l", axLabel, "-o", join(dir, "ax.out"), "-e", join(dir, "ax.err"), "--", AX_CLIENT, String(pid)])
}
const stopAx = () => {
  if (!axLabel) return
  try {
    sh("launchctl", ["remove", axLabel])
  } catch {}
  axLabel = null
}

const exe = (() => {
  const plist = join(appPath, "Contents", "Info.plist")
  const name = sh("/usr/libexec/PlistBuddy", ["-c", "Print :CFBundleExecutable", plist]).trim()
  return join(appPath, "Contents", "MacOS", name)
})()
const commandFile = join(dir, "command")
const appLog = join(dir, "app.log")
rmSync(commandFile, { force: true })
const marks = () => {
  if (!existsSync(appLog)) return []
  return readFileSync(appLog, "utf8")
    .split("\n")
    .map((line) => line.match(/^\[oc-perf\] (\d+) (.*)$/))
    .filter(Boolean)
    .map((m) => ({ t: Number(m[1]), text: m[2] }))
}
const command = (text) => writeFileSync(commandFile, text)
const waitMark = async (predicate, timeoutMs, since = 0) => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const found = marks().find((mark) => mark.t >= since && predicate(mark.text))
    if (found) return found
    await sleep(50)
  }
  return null
}

const result = { round, probe, startedAt: new Date().toISOString(), loadBefore: loadAverage(), idleSecondsUser: Number(sh(winctl, ["idle"]).trim()) }
const sink = createWriteStream(appLog)
const t0 = Date.now()
const app = spawn(exe, [], {
  env: { ...process.env, OPENCHAMBER_NSH_SCROLL_LOG: "1", OPENCHAMBER_NSH_MARKS: "1", OPENCHAMBER_NSH_COMMAND: commandFile },
  stdio: ["ignore", "pipe", "pipe"],
})
app.stdout.pipe(sink)
app.stderr.pipe(sink)
const pid = app.pid
const quit = async () => {
  stopAx()
  try {
    app.kill("SIGTERM")
  } catch {}
  await sleep(1000)
  try {
    process.kill(pid, 0)
    app.kill("SIGKILL")
  } catch {}
}
process.on("SIGINT", async () => {
  await quit()
  process.exit(130)
})

try {
  const window = sh(winctl, ["window", String(pid), "15000"]).trim().split(" ").map(Number)
  const mounted = await waitMark((text) => text.startsWith("mounted"), 5000)
  result.startup = { windowMs: window[0] - t0, mountedMs: mounted ? mounted.t - t0 : null, mounted: mounted?.text }
  result.window = { id: window[1], x: window[2], y: window[3], w: window[4], h: window[5] }
  log("window", JSON.stringify(result.startup), JSON.stringify(result.window))
  result.front = { start: sh(winctl, ["raise", String(pid)]).trim() }
  startAx(pid)
  await sleep(45_000)

  if (probe === "tall") {
    const park = async (cmd) => {
      command(cmd)
      await waitMark((text) => text === `command ${cmd}`, 5000, Date.now() - 100)
      await sleep(5000)
      return footprintMb(pid)
    }
    result.tall = { end0: footprintMb(pid) }
    for (const step of ["tall", "end", "tall", "end"]) result.tall[`${step}${Object.keys(result.tall).length}`] = await park(step)
    log("tall", JSON.stringify(result.tall))
    try {
      writeFileSync(join(dir, "vmmap-end.txt"), sh("vmmap", ["--summary", String(pid)], { timeout: 60_000 }))
      command("tall")
      await sleep(5000)
      writeFileSync(join(dir, "vmmap-tall.txt"), sh("vmmap", ["--summary", String(pid)], { timeout: 60_000 }))
    } catch (error) {
      log("vmmap failed", String(error))
    }
  } else if (probe === "selection") {
    const saved = sh("pbpaste", [])
    const copy = async () => {
      sh("pbcopy", [], { input: "" })
      sh(winctl, ["key", String(pid), "8", "cmd"])
      await sleep(400)
      return sh("pbpaste", [])
    }
    const shot = (name) => sh("screencapture", ["-x", "-o", "-l", String(result.window.id), join(dir, `${name}.png`)])
    const [x1, y1, x2, y2] = opt("--select", "0.30,0.36,0.62,0.36").split(",").map(Number)
    const at = (fx, fy) => [result.window.x + result.window.w * fx, result.window.y + result.window.h * fy].map((v) => String(Math.round(v)))
    shot("0-open")
    sh(winctl, ["select", String(pid), ...at(x1, y1), ...at(x2, y2)])
    await sleep(500)
    shot("1-selected")
    const before = await copy()
    command("row 4")
    await sleep(2500)
    shot("2-away")
    command("end")
    await sleep(2500)
    shot("3-back")
    const after = await copy()
    sh("pbcopy", [], { input: saved })
    result.selection = { before, after, survived: before.length > 0 && before === after }
    log("selection", JSON.stringify(result.selection))
  } else {
    result.memIdle = footprintMb(pid)
    result.cpuIdle = await measureCpu(pid, () => sleep(10_000))
    log("idle", result.memIdle, JSON.stringify(result.cpuIdle))

    result.front.stream = sh(winctl, ["raise", String(pid)]).trim()
    const sentAt = Date.now()
    command("send")
    const busy = await waitMark((text) => text === "busy", 10_000, sentAt)
    result.cpuStream = await measureCpu(pid, async () => {
      const idle = await waitMark((text) => text === "idle", 90_000, (busy?.t ?? sentAt) + 1)
      return { busyAt: busy?.t ?? null, idleAt: idle?.t ?? null }
    })
    await sleep(5000)
    result.memAfterStream = footprintMb(pid)
    log("stream", result.memAfterStream, JSON.stringify(result.cpuStream))

    stopAx()
    result.front.scroll = sh(winctl, ["raise", String(pid)]).trim()
    const scrollArgs = [String(SCROLL.px), String(SCROLL.interval), String(SCROLL.span), String(SCROLL.fx), String(SCROLL.fy)]
    sh(winctl, ["scroll", String(pid), String(SCROLL.warm), ...scrollArgs], { timeout: 60_000 })
    await sleep(3000)
    const startedAt = Date.now()
    result.cpuScroll = await measureCpu(pid, async () => JSON.parse(sh(winctl, ["scroll", String(pid), String(SCROLL.seconds), ...scrollArgs], { timeout: 60_000 })))
    const endedAt = Date.now()
    await sleep(1500)
    const scrolls = marks().filter((mark) => mark.text.startsWith("scroll ")).map((mark) => ({ t: mark.t, travelled: Number(mark.text.split(" ")[1]) }))
    const lastBefore = scrolls.filter((s) => s.t <= startedAt).at(-1)
    const lastIn = scrolls.filter((s) => s.t <= endedAt + 1000).at(-1)
    result.scrollPx = lastBefore && lastIn ? lastIn.travelled - lastBefore.travelled : null
    await sleep(3500)
    result.memAfterScroll = footprintMb(pid)
    result.windowServerOverIdle = result.cpuScroll.windowServer != null && result.cpuIdle.windowServer != null
      ? Math.round((result.cpuScroll.windowServer - result.cpuIdle.windowServer) * 10) / 10
      : null
    result.windowServerStreamOverIdle = result.cpuStream.windowServer != null && result.cpuIdle.windowServer != null
      ? Math.round((result.cpuStream.windowServer - result.cpuIdle.windowServer) * 10) / 10
      : null
    log("scroll", result.memAfterScroll, result.scrollPx, JSON.stringify(result.cpuScroll))
  }
  result.front.end = sh(winctl, ["raise", String(pid)]).trim()
} catch (error) {
  result.error = String(error?.stack ?? error)
  log("ERROR", result.error)
} finally {
  result.loadAfter = loadAverage()
  writeFileSync(join(dir, "result.json"), JSON.stringify(result, null, 2))
  await quit()
  rmSync(commandFile, { force: true })
  log("done")
}
