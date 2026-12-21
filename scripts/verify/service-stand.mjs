import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { REPO_ROOT } from "../perf/isolated-server.mjs"
import { buildServiceLaunchEnv } from "../../packages/electron/server-service/launch.mjs"

export const usesServerService = () => process.env.OPENCHAMBER_VERIFY_SERVICE === "1"

const electronBinary = () => {
  const electronRoot = join(REPO_ROOT, "packages/electron")
  const binary = createRequire(join(electronRoot, "package.json"))("electron")
  if (!existsSync(binary)) execFileSync(process.execPath, [join(electronRoot, "scripts/ensure-electron.mjs")], { cwd: electronRoot, stdio: "ignore" })
  return binary
}

export const serviceLaunch = ({ info, baseEnv }) => {
  const settingsPath = join(info.data, "settings.json")
  const settings = JSON.parse(readFileSync(settingsPath, "utf8"))
  writeFileSync(settingsPath, JSON.stringify({ ...settings, desktopLocalPort: info.apiPort }, null, 2))
  const sourceLoader = pathToFileURL(join(REPO_ROOT, "packages/web/scripts/register-server-sources.mjs")).href
  const env = buildServiceLaunchEnv({
    ...baseEnv,
    NODE_OPTIONS: `${baseEnv.NODE_OPTIONS ?? ""} --conditions=openchamber-source --import=${sourceLoader}`.trim(),
    OPENCHAMBER_ALLOW_DEV_ORIGINS: "1",
  }, {
    userDataDir: join(info.root, "electron-user-data"),
    settingsPath,
    appVersion: "verify",
    buildId: "verify",
    packaged: false,
    resourcesPath: "",
    distDir: join(REPO_ROOT, "packages/web/dist"),
    registryId: "verify",
    opencodeCwd: info.home,
    builtInExtensionsDir: "",
    loginShellEnv: null,
    keepRunning: true,
  })
  return {
    executable: electronBinary(),
    args: ["--max-semi-space-size=4", "--heap-growing-percent=50", join(REPO_ROOT, "packages/electron/server-service/service.mjs")],
    env,
  }
}
