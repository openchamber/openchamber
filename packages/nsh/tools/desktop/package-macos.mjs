import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { chmod, cp, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { splitCode } from "./split-code.mjs";

const APP_ID = "dev.openchamber.nsh.testbuild";
const NODE_VERSION = "24.14.1";
const NODE_SHA256 = {
  arm64: "25495ff85bd89e2d8a24d88566d7e2f827c6b0d3d872b2cebf75371f93fcb1fe",
  x64: "2526230ad7d922be82d4fdb1e7ee1e84303e133e3b4b0ec4c2897ab31de0253d",
};
const PAYLOAD_INPUTS = [
  "package.json", "bun.lock", "bun-patches", "scripts",
  "packages/web", "packages/electron", "packages/sdk", "packages/ui", "packages/extensions", "packages/account-core",
  "packages/nsh/tools/desktop/package-macos.mjs",
];
const UNUSED_PACKAGES = [
  /^bun-pty$/, /^@vscode\/ripgrep-/, /^@lydell\/node-pty/, /^@parcel\/watcher/, /^@ff-labs\/fff-/,
  /^ffi-rs$/, /^@yuuang\/ffi-rs/, /^@opencode\/pty/,
];

const nsh = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const repo = resolve(nsh, "../..");
const home = process.env.OPENCHAMBER_NSH_HOME || join(homedir(), ".openchamber-nsh");
const electron = join(repo, "packages/electron");
const web = join(repo, "packages/web");

const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args[at + 1];
};
if (process.platform !== "darwin" || args.includes("--help") || !option("--out")) {
  console.error("Usage, on a Mac: node packages/nsh/tools/desktop/package-macos.mjs --out <new folder> [--quick] [--allow-changes]\n--quick compiles only the parts of the engine that changed since the last quick package, without link-time optimization. For clicks, never for times or a package somebody keeps.");
  process.exit(args.includes("--help") ? 0 : 2);
}
const out = resolve(option("--out"));
const timings = {};
const quick = args.includes("--quick");
const packaging = { ...process.env, OPENCHAMBER_NSH_HOME: home, OPENCHAMBER_NSH_TEST_BUILD: "1", NSH_COMPILER_REQUIRED: "1" };
for (const name of ["OPENCHAMBER_NSH_ONE_TREE", "OPENCHAMBER_NSH_IN_PARTS"]) {
  if (quick) packaging[name] = "1";
  else delete packaging[name];
}

const git = (...words) => run("git", words, { cwd: repo, capture: true }).trim();
const commit = git("rev-parse", "HEAD");
const changed = git("status", "--porcelain", "--untracked-files=normal");
if (changed && !args.includes("--allow-changes")) {
  throw new Error(`The checkout has uncommitted changes:\n${changed}`);
}
if (existsSync(out)) throw new Error(`${out} already exists`);
await mkdir(home, { recursive: true });
await mkdir(dirname(out), { recursive: true });

const compiler = await step("compiler", patchedCompiler);
await step("dependencies", () => run("bun", ["install", "--frozen-lockfile"], { cwd: repo }));
const payload = await step("server", serverPayload);
const built = await step("app", packageApp);

const work = await mkdtemp(join(dirname(out), ".nsh-package-"));
try {
  const app = join(work, basename(built));
  run("/usr/bin/ditto", [built, app]);
  await step("split", () => splitCode(app, packaging));
  await step("sign", () => {
    run(process.execPath, [join(nsh, "tools/desktop/stage-server.mjs"), "macos", app, payload]);
    run("/usr/bin/codesign", ["--force", "--deep", "--sign", "-", app]);
    run("/usr/bin/codesign", ["--verify", "--deep", "--strict", app]);
  });
  const id = run("/usr/bin/plutil", ["-extract", "CFBundleIdentifier", "raw", join(app, "Contents/Info.plist")], { capture: true }).trim();
  if (id !== APP_ID) throw new Error(`The app is ${id}, not ${APP_ID}`);
  const archive = join(work, "app.zip");
  await step("archive", () => run("/usr/bin/ditto", ["-c", "-k", "--keepParent", app, archive]));
  const executable = run("/usr/bin/plutil", ["-extract", "CFBundleExecutable", "raw", join(app, "Contents/Info.plist")], { capture: true }).trim();
  await writeFile(join(work, "build.json"), `${JSON.stringify({
    commit,
    changed: Boolean(changed),
    quick,
    compiler,
    app: basename(app),
    executableSha256: await sha256(join(app, "Contents/MacOS", executable)),
    archiveSha256: await sha256(archive),
    seconds: timings,
  }, null, 2)}\n`);
  await rename(work, out);
} catch (error) {
  await rm(work, { recursive: true, force: true });
  throw error;
}
console.log(`Packaged ${commit.slice(0, 10)}: ${join(out, basename(built))}`);
console.log(Object.entries(timings).map(([name, seconds]) => `${name} ${seconds}s`).join(", "));

async function serverPayload() {
  const inputs = createHash("sha256");
  for (const path of PAYLOAD_INPUTS) inputs.update(`${path} ${git("rev-parse", `HEAD:${path}`)}\n`);
  inputs.update(NODE_VERSION + process.arch);
  const folder = join(home, "server-payloads");
  const kept = join(folder, inputs.digest("hex").slice(0, 20));
  if (!changed && existsSync(join(kept, "service.mjs"))) return kept;

  run("bun", ["run", "build:web-assets"], { cwd: electron });
  run("bun", ["run", "prepare:opencode-server"], { cwd: electron });
  run("bun", ["run", "prepare:ripgrep"], { cwd: electron });
  run("bun", ["run", "bundle:main"], { cwd: electron });

  await mkdir(folder, { recursive: true });
  const target = await mkdtemp(join(folder, ".making-"));
  try {
    await copy(await nodeBinary(), join(target, "node"));
    await chmod(join(target, "node"), 0o755);
    await copy(join(electron, "dist-bundle/service.mjs"), join(target, "service.mjs"));
    await copy(join(electron, "dist-bundle/server-build.json"), join(target, "server-build.json"));
    await copy(join(electron, "resources/web-dist"), join(target, "web"));
    await copy(join(electron, "resources/opencode-server"), join(target, "opencode-server"));
    await copy(join(electron, "resources/ripgrep"), join(target, "ripgrep"));
    await copy(join(web, "build/server/built-in-extensions"), join(target, "built-in-extensions"));
    await copyModules(join(target, "node_modules"));
    if (changed) {
      const once = join(folder, `changed-${process.pid}`);
      await rename(target, once);
      return once;
    }
    for (const old of await readdir(folder)) {
      if (!old.startsWith(".making-")) await rm(join(folder, old), { recursive: true, force: true });
    }
    await rename(target, kept);
    return kept;
  } catch (error) {
    await rm(target, { recursive: true, force: true });
    throw error;
  }
}

async function copyModules(target) {
  const install = await mkdtemp(join(home, ".server-modules-"));
  try {
    const manifests = git("ls-files", "package.json", "bun.lock", "bun-patches", "packages/*/package.json", "packages/extensions/*/package.json").split("\n");
    for (const file of manifests) await copy(join(repo, file), join(install, file));
    run("bun", ["install", "--frozen-lockfile", "--production", "--ignore-scripts", "--linker", "hoisted", "--filter", "@openchamber/web"], { cwd: install });
    const modules = join(install, "node_modules");
    await cp(modules, target, {
      recursive: true,
      filter: async (source) => {
        const path = relative(modules, source).split(sep).join("/");
        if (path === "") return true;
        const last = path.lastIndexOf("node_modules/");
        const inside = last < 0 ? path : path.slice(last + "node_modules/".length);
        const name = inside.split("/").slice(0, inside.startsWith("@") ? 2 : 1).join("/");
        if (name.startsWith("@openchamber/") || inside === ".bin" || inside === ".cache" || UNUSED_PACKAGES.some((unused) => unused.test(name))) return false;
        if (/\.(ts|mts|cts|tsx|map)$/.test(inside)) return false;
        const entry = await lstat(source);
        return entry.isDirectory() || entry.isFile();
      },
    });
    const nested = join(install, "packages/web/node_modules");
    const own = join(target, "@openchamber/web");
    await copy(join(web, "package.json"), join(own, "package.json"));
    await copy(join(web, "build/server"), join(own, "build/server"));
    if (existsSync(nested)) {
      await cp(nested, join(own, "node_modules"), {
        recursive: true,
        filter: async (source) => {
          const entry = await lstat(source);
          return basename(source) !== ".bin" && (entry.isDirectory() || entry.isFile());
        },
      });
    }
    await copy(join(repo, "packages/sdk/package.json"), join(target, "@openchamber/sdk/package.json"));
    await copy(join(repo, "packages/sdk/dist"), join(target, "@openchamber/sdk/dist"));
    const helper = join(target, `node-pty/prebuilds/darwin-${process.arch}/spawn-helper`);
    if (existsSync(helper)) await chmod(helper, 0o755);
  } finally {
    await rm(install, { recursive: true, force: true });
  }
}

async function nodeBinary() {
  const name = `node-v${NODE_VERSION}-darwin-${process.arch}`;
  const kept = join(home, "node", name);
  if (existsSync(kept)) return kept;
  await mkdir(dirname(kept), { recursive: true });
  const folder = await mkdtemp(join(dirname(kept), ".download-"));
  try {
    const archive = join(folder, "node.tar.gz");
    run("/usr/bin/curl", ["-fsSL", "-o", archive, `https://nodejs.org/dist/v${NODE_VERSION}/${name}.tar.gz`]);
    if ((await sha256(archive)) !== NODE_SHA256[process.arch]) throw new Error(`${name} has another checksum than the pinned one`);
    run("/usr/bin/tar", ["-xzf", archive, "-C", folder, `${name}/bin/node`]);
    await rename(join(folder, name, "bin/node"), kept);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
  return kept;
}

async function patchedCompiler() {
  run("sh", [join(nsh, "scripts/setup.sh")], { cwd: nsh });
  run("bash", [join(nsh, "scripts/nsh-compiler-cli.sh")], { env: packaging });
  const ask = (word) => run("sh", [join(nsh, "scripts/nsh-compiler.sh"), word], { capture: true, env: packaging }).trim();
  const version = /^NSH_PINNED_VERSION=(.+)$/m.exec(await readFile(join(nsh, "scripts/nsh"), "utf8"))[1];
  const patches = ask("--revision");
  const cli = ask(join(home, `nsh-${version}/bin/nsh`));
  if (patches && !cli.endsWith(`nsh-${version}-${patches}/bin/nsh`)) throw new Error(`${cli} is not the compiler of the patches ${patches}`);
  return { patches: patches || null, sha256: await sha256(cli) };
}

async function packageApp() {
  run(join(nsh, "scripts/nsh"), ["package", "--target", "macos", "."], {
    cwd: nsh,
    env: packaging,
  });
  const folder = join(nsh, ".nsh/out");
  const manifest = JSON.parse(await readFile(join(nsh, "nsh.json"), "utf8"));
  const app = join(folder, `${manifest.name}.app`);
  if (!existsSync(app)) throw new Error(`nsh package left no ${app}`);
  return app;
}

async function copy(from, to) {
  await mkdir(dirname(to), { recursive: true });
  await cp(from, to, { recursive: true, dereference: true });
}

async function sha256(file) {
  const hash = createHash("sha256");
  for await (const part of createReadStream(file)) hash.update(part);
  return hash.digest("hex");
}

async function step(name, work) {
  const from = performance.now();
  console.log(`== ${name}`);
  const result = await work();
  timings[name] = Math.round((performance.now() - from) / 1000);
  return result;
}

function run(command, words, { capture = false, ...options } = {}) {
  const result = spawnSync(command, words, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: capture ? ["ignore", "pipe", "inherit"] : ["ignore", "inherit", "inherit"],
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${words.join(" ")} ended with ${result.status ?? result.signal}`);
  return result.stdout ?? "";
}
