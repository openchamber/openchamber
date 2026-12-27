import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { chmod, cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const NODE_VERSION = "24.14.1";
const NODE_SHA256 = {
  "darwin-arm64": "25495ff85bd89e2d8a24d88566d7e2f827c6b0d3d872b2cebf75371f93fcb1fe",
  "darwin-x64": "2526230ad7d922be82d4fdb1e7ee1e84303e133e3b4b0ec4c2897ab31de0253d",
  "win32-x64": "58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f",
};
const PAYLOAD_INPUTS = [
  "package.json", "bun.lock", "bun-patches", "scripts",
  "packages/web", "packages/electron", "packages/sdk", "packages/ui", "packages/extensions", "packages/account-core",
  "packages/nsh/tools/desktop/packaging.mjs",
];
const UNUSED_PACKAGES = [
  /^bun-pty$/, /^@vscode\/ripgrep-/, /^@lydell\/node-pty/, /^@parcel\/watcher/, /^@ff-labs\/fff-/,
  /^ffi-rs$/, /^@yuuang\/ffi-rs/, /^@opencode\/pty/,
];

const windows = process.platform === "win32";
export const exe = windows ? ".exe" : "";
export const nsh = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const repo = resolve(nsh, "../..");
const home = process.env.OPENCHAMBER_NSH_HOME || join(homedir(), ".openchamber-nsh");
const electron = join(repo, "packages/electron");
const web = join(repo, "packages/web");
export const timings = {};
export const packaging = { ...process.env, OPENCHAMBER_NSH_HOME: home.replaceAll("\\", "/"), OPENCHAMBER_NSH_TEST_BUILD: "1", NSH_COMPILER_REQUIRED: "1" };
export const quick = process.argv.includes("--quick");
for (const name of ["OPENCHAMBER_NSH_ONE_TREE", "OPENCHAMBER_NSH_IN_PARTS"]) {
  if (quick) packaging[name] = "1";
  else delete packaging[name];
}

const git = (...words) => run("git", words, { cwd: repo, capture: true }).trim();
export const commit = git("rev-parse", "HEAD");
export const changed = git("status", "--porcelain", "--untracked-files=normal");

export async function newFolder(system, name) {
  const args = process.argv.slice(2);
  const at = args.indexOf("--out");
  if (process.platform !== system || args.includes("--help") || at < 0 || !args[at + 1]) {
    console.error(`Usage, on ${windows ? "Windows" : "a Mac"}: node packages/nsh/tools/desktop/${name} --out <new folder> [--quick] [--allow-changes]\n--quick compiles only the parts of the engine that changed since the last quick package, without link-time optimization. For clicks, never for times or a package somebody keeps.`);
    process.exit(args.includes("--help") ? 0 : 2);
  }
  const out = resolve(args[at + 1]);
  if (changed && !args.includes("--allow-changes")) throw new Error(`The checkout has uncommitted changes:\n${changed}`);
  if (existsSync(out)) throw new Error(`${out} already exists`);
  await mkdir(home, { recursive: true });
  await mkdir(dirname(out), { recursive: true });
  return out;
}

export const installDependencies = () => run("bun", ["install", "--frozen-lockfile"], { cwd: repo });

export function script(name, words = [], options = {}) {
  const bash = () => resolve(run("git", ["--exec-path"], { capture: true }).trim(), "../../../bin/bash.exe");
  return run(windows ? bash() : "bash", [...(windows ? ["--login"] : []), join(nsh, "scripts", name).replaceAll("\\", "/"), ...words], { cwd: nsh, env: { ...packaging, CHERE_INVOKING: "1" }, ...options });
}

export async function patchedCompiler() {
  script("setup.sh");
  script("nsh-compiler-cli.sh");
  const version = /^NSH_PINNED_VERSION=(.+)$/m.exec(await readFile(join(nsh, "scripts/nsh"), "utf8"))[1];
  const patches = script("nsh-compiler.sh", ["--revision"], { capture: true }).trim();
  const released = await realpath(join(home, `nsh-${version}`));
  const cli = join(`${released}${patches && `-${patches}`}`, `bin/nsh${exe}`);
  if (!existsSync(cli)) throw new Error(`${cli} is missing: the compiler of the patches ${patches} was not built`);
  return { patches: patches || null, sha256: await sha256(cli) };
}

export async function serverPayload() {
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
    await copy(await nodeBinary(), join(target, `node${exe}`));
    await chmod(join(target, `node${exe}`), 0o755);
    await copy(join(electron, "dist-bundle/service.mjs"), join(target, "service.mjs"));
    await copy(join(electron, "dist-bundle/server-build.json"), join(target, "server-build.json"));
    await copy(join(electron, "resources/web-dist"), join(target, "web"));
    await copy(join(electron, "resources/opencode-server"), join(target, "opencode-server"));
    await copy(join(electron, "resources/ripgrep"), join(target, "ripgrep"));
    await copy(join(web, "build/server/built-in-extensions"), join(target, "built-in-extensions"));
    await copyModules(join(target, "node_modules"));
    if (changed) {
      const once = join(folder, `changed-${process.pid}`);
      await move(target, once);
      return once;
    }
    for (const old of await readdir(folder)) {
      if (!old.startsWith(".making-")) await rm(join(folder, old), { recursive: true, force: true });
    }
    await move(target, kept);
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
  const system = `${process.platform}-${process.arch}`;
  const pinned = NODE_SHA256[system];
  if (!pinned) throw new Error(`No pinned Node for ${system}`);
  const name = `node-v${NODE_VERSION}-${windows ? "win" : process.platform}-${process.arch}`;
  const kept = join(home, "node", name);
  if (existsSync(kept)) return kept;
  await mkdir(dirname(kept), { recursive: true });
  const folder = await mkdtemp(join(dirname(kept), ".download-"));
  try {
    if (windows) {
      const binary = join(folder, "node.exe");
      run("curl.exe", ["-fsSL", "-o", binary, `https://nodejs.org/dist/v${NODE_VERSION}/win-${process.arch}/node.exe`]);
      if ((await sha256(binary)) !== pinned) throw new Error(`${name} has another checksum than the pinned one`);
      await move(binary, kept);
      return kept;
    }
    const archive = join(folder, "node.tar.gz");
    run("/usr/bin/curl", ["-fsSL", "-o", archive, `https://nodejs.org/dist/v${NODE_VERSION}/${name}.tar.gz`]);
    if ((await sha256(archive)) !== pinned) throw new Error(`${name} has another checksum than the pinned one`);
    run("/usr/bin/tar", ["-xzf", archive, "-C", folder, `${name}/bin/node`]);
    await rename(join(folder, name, "bin/node"), kept);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
  return kept;
}

export async function copy(from, to) {
  await mkdir(dirname(to), { recursive: true });
  await cp(from, to, { recursive: true, dereference: true });
}

export async function move(from, to) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await rename(from, to);
    } catch (error) {
      if (!windows || attempt === 60 || !["EPERM", "EACCES", "EBUSY"].includes(error.code)) throw error;
      await new Promise((done) => setTimeout(done, 1000));
    }
  }
}

export async function sha256(file) {
  const hash = createHash("sha256");
  for await (const part of createReadStream(file)) hash.update(part);
  return hash.digest("hex");
}

export async function step(name, work) {
  const from = performance.now();
  console.log(`== ${name}`);
  const result = await work();
  timings[name] = Math.round((performance.now() - from) / 1000);
  return result;
}

export function run(command, words, { capture = false, ...options } = {}) {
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
