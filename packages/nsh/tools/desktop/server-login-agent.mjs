import { execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { readEnterprisePolicy } from "@openchamber/web/server/lib/enterprise-mode.js";
import { createShellEnvironmentLoader } from "../../../electron/shell-environment.mjs";

const recordSchema = z.object({
  userData: z.string().refine(isAbsolute),
  settings: z.string().refine(isAbsolute),
  registry: z.string().regex(/^[a-f0-9]{64}$/),
  cwd: z.string().refine(isAbsolute),
  env: z.object({
    OPENCHAMBER_DATA_DIR: z.string().optional(),
    OPENCHAMBER_RELAY_HOST: z.string().optional(),
    XDG_DATA_HOME: z.string().optional(),
    XDG_CONFIG_HOME: z.string().optional(),
    XDG_STATE_HOME: z.string().optional(),
    XDG_CACHE_HOME: z.string().optional(),
  }).default({}),
});
const recordPath = join(homedir(), "Library", "Application Support", "dev.openchamber.nsh", "server-agent.json");
const settingsSchema = z.object({ desktopKeepServerRunning: z.boolean().optional() });
const buildSchema = z.object({ server: z.string().min(1) });

function readSettings(path) {
  try {
    return settingsSchema.parse(JSON.parse(readFileSync(path, "utf8")));
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
}

async function shellEnvironmentFile(userData) {
  const snapshot = await createShellEnvironmentLoader({ env: { ...process.env, SHELL: process.env.SHELL || userInfo().shell || "/bin/zsh" } })().catch(() => null);
  if (!snapshot) return "";
  const run = join(userData, "run");
  mkdirSync(run, { recursive: true, mode: 0o700 });
  chmodSync(run, 0o700);
  const file = join(run, `shell-env-${randomBytes(8).toString("hex")}.json`);
  writeFileSync(file, JSON.stringify(snapshot), { mode: 0o600 });
  return file;
}

async function launchAtLogin() {
  if (process.platform !== "darwin" || !existsSync(recordPath) || !readEnterprisePolicy().desktopBackgroundServer) return;
  const record = recordSchema.parse(JSON.parse(readFileSync(recordPath, "utf8")));
  if (readSettings(record.settings).desktopKeepServerRunning === false) return;
  const resources = dirname(fileURLToPath(import.meta.url));
  const entry = join(resources, "service.mjs");
  const bundle = dirname(dirname(resources));
  const version = execFileSync("/usr/bin/plutil", ["-extract", "CFBundleShortVersionString", "raw", join(bundle, "Info.plist")], {
    encoding: "utf8",
    timeout: 5000,
  }).trim();
  const digest = createHash("sha256").update(readFileSync(entry)).digest("hex").slice(0, 12);
  const build = buildSchema.parse(JSON.parse(readFileSync(join(resources, "server-build.json"), "utf8")));
  const shellEnv = await shellEnvironmentFile(record.userData);
  const logs = join(record.userData, "logs");
  mkdirSync(logs, { recursive: true, mode: 0o700 });
  const fd = openSync(join(logs, "server.log"), "a", 0o600);
  try {
    const notifier = join(resources, "notifier", "OpenChamber Notifications.app", "Contents", "MacOS", "OpenChamber Notifications");
    const child = spawn(process.execPath, ["--title=OpenChamber Server", "--max-semi-space-size=4", "--heap-growing-percent=50", entry], {
      stdio: ["ignore", fd, fd],
      detached: true,
      env: {
        ...process.env,
        ...record.env,
        OPENCHAMBER_SERVICE_USER_DATA: record.userData,
        OPENCHAMBER_SERVICE_SETTINGS_PATH: record.settings,
        OPENCHAMBER_SERVICE_APP_VERSION: version,
        OPENCHAMBER_SERVICE_BUILD_ID: `${version}+${digest}+${build.server}`,
        OPENCHAMBER_SERVICE_PACKAGED: "1",
        OPENCHAMBER_SERVICE_RESOURCES_PATH: resources,
        OPENCHAMBER_SERVICE_DIST_DIR: join(resources, "web"),
        OPENCHAMBER_SERVICE_REGISTRY_ID: record.registry,
        OPENCHAMBER_SERVICE_OPENCODE_CWD: record.cwd,
        OPENCHAMBER_SERVICE_BUILTIN_EXTENSIONS_DIR: join(resources, "built-in-extensions"),
        OPENCHAMBER_SERVICE_LOGIN_SHELL_ENV: shellEnv,
        OPENCHAMBER_SERVICE_KEEP_RUNNING: "0",
        OPENCHAMBER_SERVICE_NOTIFIER: existsSync(notifier) ? notifier : "",
        OPENCHAMBER_SERVICE_APP_ID: "OpenChamber",
      },
    });
    child.unref();
  } finally {
    closeSync(fd);
  }
}

await launchAtLogin();
