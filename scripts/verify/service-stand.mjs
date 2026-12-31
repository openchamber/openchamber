import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { REPO_ROOT } from "../perf/isolated-server.mjs"
import { buildServiceLaunchEnv, launchKeyFor } from "../../packages/electron/server-service/launch.mjs"
import { createServiceConnection } from "../../packages/electron/server-service/client.mjs"

const electronBinary = () => {
  const electronRoot = join(REPO_ROOT, "packages/electron")
  const binary = createRequire(join(electronRoot, "package.json"))("electron")
  if (!existsSync(binary)) execFileSync(process.execPath, [join(electronRoot, "scripts/ensure-electron.mjs")], { cwd: electronRoot, stdio: "ignore" })
  return binary
}

export const serviceLaunch = ({ info, baseEnv, password, bun }) => {
  const settingsPath = join(info.data, "settings.json")
  const settings = JSON.parse(readFileSync(settingsPath, "utf8"))
  const { bloodRoot } = info
  writeFileSync(settingsPath, JSON.stringify({ ...settings, desktopLocalPort: info.apiPort, ...(bloodRoot && { desktopUiPassword: password }) }, null, 2))
  const bundle = join(info.root, "desktop")
  if (bloodRoot && !existsSync(join(bundle, "server-build.json"))) {
    execFileSync(bun, [join(REPO_ROOT, "packages/electron/scripts/bundle-main.mjs"), "--blood-ui", bloodRoot, bundle], { cwd: REPO_ROOT, env: baseEnv })
  }
  const sourceLoader = pathToFileURL(join(REPO_ROOT, "packages/web/scripts/register-server-sources.mjs")).href
  const launch = {
    bloodRoot,
    userDataDir: join(info.root, "electron-user-data"),
    settingsPath,
    appVersion: "verify",
    buildId: "verify",
    packaged: false,
    resourcesPath: "",
    distDir: bloodRoot ? join(bloodRoot, "dist") : join(REPO_ROOT, "packages/web/dist"),
    registryId: "verify",
    opencodeCwd: bloodRoot ? info.project : info.home,
    builtInExtensionsDir: "",
    loginShellEnv: null,
    keepRunning: true,
  }
  const env = buildServiceLaunchEnv(bloodRoot ? baseEnv : {
    ...baseEnv,
    NODE_OPTIONS: `${baseEnv.NODE_OPTIONS ?? ""} --conditions=openchamber-source --import=${sourceLoader}`.trim(),
    OPENCHAMBER_ALLOW_DEV_ORIGINS: "1",
  }, launch)
  return {
    executable: electronBinary(),
    args: ["--max-semi-space-size=4", "--heap-growing-percent=50", bloodRoot ? join(bundle, "service.mjs") : join(REPO_ROOT, "packages/electron/server-service/service.mjs")],
    connect: (spawnService) => createServiceConnection({
      userDataDir: launch.userDataDir, buildId: launch.buildId, spawnService, handlers: {}, log: console,
      launchKey: launchKeyFor(settingsPath, { bindHost: "127.0.0.1", uiPassword: password, lanActive: false }, launch),
    }),
    env,
  }
}
