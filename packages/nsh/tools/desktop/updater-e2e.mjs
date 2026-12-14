import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { writeUpdaterConfig } from "./updater-config.mjs";

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const nsh = path.join(packageDir, "scripts/nsh");
const target = process.argv.includes("--target") ? process.argv[process.argv.indexOf("--target") + 1] : "linux";
const keep = process.argv.includes("--keep");
const diagnose = process.argv.includes("--diagnose");
const work = mkdtempSync(path.join(tmpdir(), "oc-nsh-updater-"));
const cacheArg = process.argv.includes("--cache") ? process.argv[process.argv.indexOf("--cache") + 1] : null;
const cache = cacheArg ? path.resolve(cacheArg) : work;
const launched = [];

const run = (args, options = {}) => {
  const result = spawnSync(nsh, args, { cwd: packageDir, stdio: "inherit", ...options });
  if (result.status !== 0) throw new Error(`nsh ${args.join(" ")} exited ${result.status}`);
};

const files = (dir) => readdirSync(dir, { recursive: true }).map((name) => path.join(dir, String(name)));

const keyPath = (name) => path.join(cache, "keys", name);

function keygen(name) {
  if (!existsSync(`${keyPath(name)}.pub`)) run(["keygen", keyPath(name)]);
  return readFileSync(`${keyPath(name)}.pub`, "utf8").trim();
}

let port = 0;
let feedDir = "";
let archiveMode = "whole";
const ranges = [];
const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  const file = path.join(feedDir, decodeURIComponent(url.pathname));
  if (!file.startsWith(feedDir) || !existsSync(file) || !statSync(file).isFile()) {
    response.writeHead(404).end();
    return;
  }
  let bytes = readFileSync(file);
  const archive = !file.endsWith(".json") && !file.endsWith(".sig") && !file.endsWith(".md");
  if (archive && archiveMode === "corrupt") bytes = Buffer.from(bytes.map((byte, index) => (index === 100 ? byte ^ 0xff : byte)));
  const range = /^bytes=(\d+)-$/.exec(request.headers.range ?? "");
  if (archive && range) {
    ranges.push(Number(range[1]));
    const start = Number(range[1]);
    response.writeHead(206, { "Content-Length": bytes.length - start, "Content-Range": `bytes ${start}-${bytes.length - 1}/${bytes.length}` });
    response.end(bytes.subarray(start));
    return;
  }
  response.writeHead(200, { "Content-Length": bytes.length, "Accept-Ranges": "bytes" });
  if (archive && archiveMode === "cut-once") {
    archiveMode = "whole";
    response.write(bytes.subarray(0, Math.floor(bytes.length / 2)), () => request.socket.destroy());
    return;
  }
  response.end(bytes);
});

function packageVersion(version, build, publicKey) {
  const out = path.join(cache, `package-${version}`);
  const versioned = (file) => path.basename(file).includes(`-${version}-`) && /\.(tar\.gz|zip)$/.test(file);
  const built = existsSync(out) ? files(out).find(versioned) : null;
  if (built) {
    console.log(`reusing ${built}`);
    return built;
  }
  const restore = writeUpdaterConfig({ feed: `http://127.0.0.1:${port}`, publicKey, canary: false, version, build });
  try {
    run(["package", "--target", target, "-o", out], { env: { ...process.env, OPENCHAMBER_NSH_UPDATER_PROBE_BUILD: "1" } });
  } finally {
    restore();
  }
  const archive = files(out).find(versioned);
  if (!archive) throw new Error(`no archive in ${out}`);
  return archive;
}

function feed(name, archive, version, key, publicKey) {
  const dir = path.join(work, "feeds", name);
  mkdirSync(dir, { recursive: true });
  const restore = writeUpdaterConfig({ feed: `http://127.0.0.1:${port}`, publicKey, canary: false, version });
  try {
    run(["update-manifest", "--key", `${keyPath(key)}.secret`, "-o", path.join(dir, "stable"), archive]);
  } finally {
    restore();
  }
  copyFileSync(archive, path.join(dir, "stable", path.basename(archive)));
  return dir;
}

function install(archive, name) {
  const dir = path.join(work, "installs", name);
  mkdirSync(dir, { recursive: true });
  const unpack = archive.endsWith(".zip") ? ["unzip", "-q", archive, "-d", dir] : ["tar", "-xzf", archive, "-C", dir];
  const result = spawnSync(unpack[0], unpack.slice(1), { stdio: "inherit" });
  if (result.status !== 0) throw new Error(`could not unpack ${archive}`);
  return dir;
}

function executable(dir) {
  if (target === "macos") {
    const app = files(dir).find((file) => file.endsWith(".app"));
    if (!app) throw new Error(`no .app in ${dir}`);
    const binaries = readdirSync(path.join(app, "Contents/MacOS"));
    return path.join(app, "Contents/MacOS", binaries[0]);
  }
  const desktopFile = files(dir).find((file) => file.endsWith(".desktop"));
  const exec = desktopFile ? /^Exec=(\S+)/m.exec(readFileSync(desktopFile, "utf8"))?.[1] : null;
  const runnable = (file) => {
    const stat = statSync(file);
    return stat.isFile() && (stat.mode & 0o111) !== 0;
  };
  const candidate = exec ? files(dir).find((file) => path.basename(file) === path.basename(exec) && runnable(file)) : null;
  if (!candidate) throw new Error(`no executable in ${dir}`);
  return candidate;
}

class DiagnoseDone extends Error {}

const tail = (file, count = 60) => (existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").slice(-count).join("\n") : "(none)");

async function launch(dir, log, until, timeoutMs = 120_000) {
  const program = executable(dir);
  const env = { ...process.env, OPENCHAMBER_NSH_UPDATER_PROBE: log };
  if (target === "linux" && !process.env.DISPLAY) throw new Error("run the e2e under one display and session bus for all launches: xvfb-run -a dbus-run-session node tools/desktop/updater-e2e.mjs, so a relaunch after an update finds the display its first run had");
  const [command, args] = [program, []];
  const output = `${log}.out`;
  const fd = openSync(output, "a");
  const child = spawn(command, args, { env, detached: true, stdio: ["ignore", fd, fd] });
  closeSync(fd);
  launched.push(child.pid);
  let exit = null;
  child.on("exit", (code, signal) => {
    exit = { code, signal };
  });
  child.on("error", (error) => {
    exit = { code: null, signal: null, error: error.message };
  });
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const lines = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean) : [];
    if (until(lines)) return lines;
    if (exit && lines.length === 0) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error([
    exit ? `the launcher exited before the probe settled: ${JSON.stringify(exit)}` : `timed out after ${timeoutMs} ms`,
    `program: ${program}`,
    `probe log: ${tail(log)}`,
    `program output (${output}):\n${tail(output)}`,
  ].join("\n"));
}

function stopLaunched() {
  for (const pid of launched.splice(0)) {
    try {
      process.kill(-pid, "SIGTERM");
    } catch {}
  }
  spawnSync("pkill", ["-f", work]);
}

const expectLines = (name, lines, expected) => {
  const ok = expected.every((pattern, index) => (pattern instanceof RegExp ? pattern.test(lines[index] ?? "") : lines[index] === pattern));
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${JSON.stringify(lines)}`);
  if (!ok) process.exitCode = 1;
};

const settled = (lines) => lines.some((line) => line === "none" || line.startsWith("error"));

try {
  const portFile = path.join(cache, "port");
  const cachedPort = existsSync(portFile) ? Number(readFileSync(portFile, "utf8")) : 0;
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(cachedPort, "127.0.0.1", resolve);
  });
  port = server.address().port;
  mkdirSync(cache, { recursive: true });
  writeFileSync(portFile, String(port));
  const testKey = keygen("test");
  const wrongKey = keygen("wrong");
  const v1 = packageVersion("0.0.1", 1, testKey);
  const v2 = packageVersion("0.0.2", 2, testKey);
  const good = feed("good", v2, "0.0.2", "test", testKey);
  const forged = feed("forged", v2, "0.0.2", "wrong", wrongKey);
  const older = feed("older", v1, "0.0.1", "test", testKey);

  feedDir = good;
  archiveMode = "whole";
  if (diagnose) {
    const dir = install(v1, "diagnose");
    console.log(`install tree:\n${files(dir).map((file) => path.relative(dir, file)).slice(0, 80).join("\n")}`);
    console.log(`program: ${executable(dir)}`);
    const lines = await launch(dir, path.join(work, "diagnose.log"), (seen) => settled(seen) || seen.includes("downloaded"), 60_000);
    console.log(`DIAGNOSE probe log: ${JSON.stringify(lines)}`);
    console.log(`program output:\n${tail(path.join(work, "diagnose.log.out"))}`);
    stopLaunched();
    throw new DiagnoseDone();
  }
  const upgrade = await launch(install(v1, "upgrade"), path.join(work, "upgrade.log"), (lines) => lines.includes("started 0.0.2") && settled(lines));
  expectLines("newer version offered, downloaded, applied and relaunched", upgrade, ["started 0.0.1", "offered 0.0.2", "downloaded", "installing", "started 0.0.2", "none"]);
  stopLaunched();

  feedDir = forged;
  const forgedLines = await launch(install(v1, "forged"), path.join(work, "forged.log"), settled);
  expectLines("a manifest signed with another key is refused", forgedLines, ["started 0.0.1", /^error .*signature/i]);
  stopLaunched();

  feedDir = older;
  const downgrade = await launch(install(v2, "downgrade"), path.join(work, "downgrade.log"), settled);
  expectLines("an older version is never offered", downgrade, ["started 0.0.2", "none"]);
  stopLaunched();

  feedDir = good;
  archiveMode = "cut-once";
  ranges.length = 0;
  const resumed = await launch(install(v1, "resume"), path.join(work, "resume.log"), (lines) => lines.includes("started 0.0.2") && settled(lines));
  expectLines("an interrupted download resumes and installs", resumed, ["started 0.0.1", "offered 0.0.2", "downloaded", "installing", "started 0.0.2", "none"]);
  console.log(`${ranges.length > 0 ? "PASS" : "INFO"} the retry asked for a range: ${JSON.stringify(ranges)}`);
  stopLaunched();

  archiveMode = "corrupt";
  const corruptDir = install(v1, "corrupt");
  const corrupt = await launch(corruptDir, path.join(work, "corrupt.log"), settled);
  expectLines("a download that does not match the manifest is refused", corrupt, ["started 0.0.1", "offered 0.0.2", /^error /]);
  stopLaunched();
  archiveMode = "whole";
  const recovered = await launch(corruptDir, path.join(work, "corrupt-again.log"), (lines) => lines.includes("started 0.0.2") && settled(lines));
  expectLines("after a refused download the next one starts over and installs", recovered, ["started 0.0.1", "offered 0.0.2", "downloaded", "installing", "started 0.0.2", "none"]);
  stopLaunched();
} catch (error) {
  if (!(error instanceof DiagnoseDone)) {
    console.error(error);
    process.exitCode = 1;
  }
} finally {
  stopLaunched();
  server.close();
  if (cacheArg) console.log(`packages, keys and the feed port kept in ${cache} for the next run`);
  if (keep) console.log(`kept ${work}`);
  else rmSync(work, { recursive: true, force: true });
}
