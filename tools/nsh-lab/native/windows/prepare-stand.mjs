import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const [react] = process.argv.slice(2)
if (!react) throw new Error("usage: node prepare-stand.mjs <private React checkout>")

// Write a sibling entry point so the fixture imports and REPO_ROOT stay the same.
// Fail on fixture drift before running anything.
function replaceOnce(source, before, after) {
  const at = source.indexOf(before)
  if (at < 0 || source.indexOf(before, at + before.length) >= 0) {
    throw new Error(`Seed harness changed: cannot match ${before}`)
  }
  return source.slice(0, at) + after + source.slice(at + before.length)
}

const design = join(react, "scripts", "design")
let shots = readFileSync(join(design, "shots.mjs"), "utf8").replaceAll("\r\n", "\n")
shots = replaceOnce(shots, 'from "../perf/isolated-server.mjs"', 'from "../perf/isolated-server-windows.mjs"')
shots = replaceOnce(shots, "const fixturePort = await reservePort()\n  const serverPort = await reservePort()", `const fixturePort = 18994
  const serverPort = 18990`)
shots = replaceOnce(shots, '  const chromePort = await reservePort()', `  if (options.holdOnly) {
    log(\`holding: server \${server.url}, sessions \${JSON.stringify(seed.ids)}\`)
    await new Promise(() => {})
    return
  }
  const chromePort = await reservePort()`)
const perf = join(react, "scripts", "perf")
let isolated = readFileSync(join(perf, "isolated-server.mjs"), "utf8").replaceAll("\r\n", "\n")
isolated = replaceOnce(isolated, '"serve", "--port", String(port), "--foreground"', '"serve", "--host", "127.0.0.1", "--port", String(port), "--foreground"')
isolated = replaceOnce(isolated, "    ...extraEnv,\n  }\n  if (opencodeBinary)", `    ...extraEnv,
    USERPROFILE: join(state, "home"),
    APPDATA: join(state, "home", "AppData", "Roaming"),
    LOCALAPPDATA: join(state, "home", "AppData", "Local"),
    XDG_CONFIG_HOME: join(state, "home", ".config"),
    XDG_DATA_HOME: join(state, "home", ".local", "share"),
    XDG_CACHE_HOME: join(state, "home", ".cache"),
    XDG_STATE_HOME: join(state, "home", ".local", "state"),
    TEMP: process.env.TEMP,
    TMP: process.env.TMP,
    SystemRoot: process.env.SystemRoot,
    ComSpec: process.env.ComSpec,
    PATHEXT: process.env.PATHEXT,
    OPENCODE_PORT: "18995",
    OPENCODE_DISABLE_AUTOUPDATE: "1",
    OPENCODE_DISABLE_DEFAULT_PLUGINS: "1",
    OPENCODE_RIPGREP_PATH: process.env.OPENCODE_RIPGREP_PATH,
  }
  if (opencodeBinary)`)
writeFileSync(join(perf, "isolated-server-windows.mjs"), isolated)
writeFileSync(join(design, "shots-windows.mjs"), shots)
