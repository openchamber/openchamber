import { access, cp, lstat, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

const [platform, appArg, payloadArg, ...extra] = process.argv.slice(2);
if (!["macos", "linux", "windows"].includes(platform) || !appArg || !payloadArg || extra.length) {
  throw new Error("Usage: node stage-server.mjs <macos|linux|windows> <unpacked-app> <server-payload>");
}

const app = resolve(appArg);
const payload = resolve(payloadArg);
const resources = platform === "macos" ? join(app, "Contents", "Resources") : app;
const destination = join(resources, "openchamber-server");
if (platform === "macos" && !basename(app).endsWith(".app")) {
  throw new Error("The macOS target must be an unpacked .app bundle");
}

const exe = platform === "windows" ? ".exe" : "";
const required = [
  `node${exe}`,
  "service.mjs",
  "server-build.json",
  "documents.mjs",
  "documents.wasm",
  join("web", "index.html"),
  join("opencode-server", "serve.mjs"),
  join("opencode-server", "assets", "manifest.json"),
];
for (const relative of required) {
  const path = join(payload, relative);
  if (!(await lstat(path)).isFile()) throw new Error(`Missing sidecar file: ${relative}`);
}
if (platform !== "windows") {
  await access(join(payload, "node"), constants.X_OK);
}

await access(resources, constants.W_OK);
const temporary = await mkdtemp(join(dirname(destination), ".openchamber-server-"));
try {
  // Node 22 cp treats an existing destination directory as a conflict with errorOnExist, so the
  // copy itself creates the directory; mkdir here made every staging fail with EEXIST.
  const staged = join(temporary, "server");
  await cp(payload, staged, {
    recursive: true,
    force: false,
    errorOnExist: true,
    filter: async (source) => {
      const entry = await lstat(source);
      if (!entry.isDirectory() && !entry.isFile()) throw new Error(`Non-regular entry in sidecar payload: ${source}`);
      return true;
    },
  });
  try {
    await lstat(destination);
    throw new Error("The app already contains a server payload; start from an unstaged app");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  await rename(staged, destination);
  if (platform === "macos") {
    const agent = await lstat(join(destination, "server-login-agent.mjs")).catch((error) => {
      if (error.code !== "ENOENT") throw error;
      return null;
    });
    if (agent?.isFile()) {
      const agents = join(app, "Contents", "Library", "LaunchAgents");
      await mkdir(agents, { recursive: true });
      await writeFile(join(agents, "dev.openchamber.nsh.server.plist"), loginPlist(), { flag: "wx" });
    }
  }
} finally {
  await rm(temporary, { recursive: true, force: true });
}

function loginPlist() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>dev.openchamber.nsh.server</string>
  <key>BundleProgram</key><string>Contents/Resources/openchamber-server/node</string>
  <key>ProgramArguments</key>
  <array>
    <string>node</string>
    <string>--input-type=module</string>
    <string>-e</string>
    <string>import {dirname,join} from 'node:path'; import {pathToFileURL} from 'node:url'; await import(pathToFileURL(join(dirname(process.execPath),'server-login-agent.mjs')));</string>
  </array>
  <key>RunAtLoad</key><true/>
</dict>
</plist>
`;
}
