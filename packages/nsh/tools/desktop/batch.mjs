import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const SSH = ["-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", "-o", "UpdateHostKeys=no", "-o", "ConnectTimeout=15"];
const BUSY = /requested role conflicts|all build places are taken|a build did not freeze|active held by|empty shared active|HID idle below|insufficient (disk|aggregate)|memory pressure is not normal|counted CPU load|disk below|prompt guard stopped/;
const INTERRUPTED = /deadline reached|No window has the keyboard|ENOTFOUND|ECONNRESET|ETIMEDOUT|ECONNREFUSED .*:443|curl: \(\d+\)|Could not resolve host|Failed to connect to|Recv failure|spurious network error|failed to download|FailedToOpenSocket|ConnectionRefused|failed to resolve host/;
const KEYS = { opencode: "OpenCode Console", "zai-coding-plan": "default" };

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(name);
  return at < 0 ? fallback : args[at + 1];
};
if (args.includes("--help")) {
  console.log("Usage: node batch.mjs [--min-landings <n>] [--commit <ref>] [--build-only | --click-only] [--quick] [--allow-builtin-terminal] [--attended] [--microphone]\n--build-only packages and stops; --click-only clicks through the package a build left on the Mac.\n--commit tries another commit of the landing repository and leaves the history alone.\n--quick, with --commit, compiles only what changed in the engine and skips its link-time optimization: for clicks, never for times.\n--allow-builtin-terminal packages NSH's simpler terminal when the Mac has no Ghostty library. Without it the build stops.\n--attended runs while somebody may be at the Mac.\n--microphone, with --click-only, dictates through the real microphone after somebody at the Mac allows it.");
  process.exit(0);
}
const host = process.env.OPENCHAMBER_NSH_MAC || "iivashko@192.168.1.116";
const root = process.env.OPENCHAMBER_NSH_MAC_ROOT || "oc-workers/nsh-desktop";
const admission = "oc-workers/nsh-proof/mac2-admission.py";
const home = process.env.OPENCHAMBER_NSH_HOME || join(homedir(), ".openchamber-nsh");
const repo = join(home, "land/repo");
const evidence = join(home, "evidence/test-build");
const record = join(evidence, "batch.json");

const git = (...words) => must(spawnSync("git", words, { cwd: repo, encoding: "utf8", maxBuffer: 1 << 26 }), `git ${words[0]}`).trim();
const commit = git("rev-parse", `${option("--commit", "refs/remotes/origin/port/nsh")}^{commit}`);
const short = commit.slice(0, 10);
const quick = args.includes("--quick");
const name = quick ? `${short}-quick` : short;
if (quick && !args.includes("--commit")) throw new Error("--quick needs --commit: the history keeps full packages only");
const trial = args.includes("--commit") || args.includes("--microphone");
const past = existsSync(record) ? JSON.parse(await readFile(record, "utf8")) : { lastGood: null, passes: [] };
const tried = past.passes.at(-1)?.commit;
if (!trial && tried === commit) done(`${short} already had its pass`);
if (!trial && tried) {
  const landed = Number(git("rev-list", "--count", `${tried}..${commit}`));
  if (landed < Number(option("--min-landings", "1"))) done(`${landed} landings since the last pass`);
}

const from = Date.now();
remote(`mkdir -p ${root}/passes ${root}/tmp && chmod 700 ${root} && { [ -d ${root}/repo/.git ] || git init -q ${root}/repo; }`);
must(spawnSync("git", ["push", "-q", "--force", `ssh://${host}/~/${root}/repo`, `${commit}:refs/heads/batch-pass`], {
  cwd: repo, encoding: "utf8", env: { ...process.env, GIT_SSH_COMMAND: `ssh ${SSH.join(" ")}` },
}), "git push to the Mac");

const pass = `${root}/passes/${name}`;
const environment = [
  `R="$HOME/${root}"`,
  `export OPENCHAMBER_NSH_HOME="$R/nsh-home" CARGO_HOME="$R/cargo" RUSTUP_HOME="$HOME/oc-workers/nsh-proof/rustup" BUN_INSTALL_CACHE_DIR="$R/bun-cache" TMPDIR="$R/tmp/"`,
  `export PATH="$(ls -d "$RUSTUP_HOME"/toolchains/1.100*/bin | head -1):$HOME/oc-workers/bin/node24/bin:$HOME/.bun/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"`,
  `unset NSH_RUNTIME`,
].join("; ");
const built = args.includes("--click-only") ? { failed: false, busy: null, output: "Built before" } : admitted("build", [6, 8, 60], `cd "$R/repo" && git checkout -q -f --detach ${commit} && rm -rf "$HOME/${pass}" && node packages/nsh/tools/desktop/package-macos.mjs --out "$HOME/${pass}"${quick ? " --quick" : ""}${args.includes("--allow-builtin-terminal") ? " --allow-builtin-terminal" : ""}`);
if (built.busy) done(`The Mac is not free: ${built.busy}`);
const buildSeconds = Math.round((Date.now() - from) / 1000);

let verdict = { passed: false, paths: [{ name: "build", error: built.failed ? lastLines(built.output) : null }] };
const folder = join(evidence, "passes", name);
await rm(folder, { recursive: true, force: true });
await mkdir(folder, { recursive: true });
await writeFile(join(folder, "build.log"), built.output);
if (built.failed && INTERRUPTED.test(built.output)) done(`The build of ${name} was interrupted: ${INTERRUPTED.exec(built.output)[0]}. Log: ${folder}`);
if (!built.failed && args.includes("--build-only")) done(`Packaged ${name} in ${Math.round(buildSeconds / 60)} min on the Mac: ${pass}. Not clicked through yet`);
if (!built.failed) {
  const app = `"$HOME/${pass}/OpenChamber NSH Test.app"`;
  const smoke = admitted("screen", [4, 6, 20], [
    `T="$HOME/${pass}/smoke"; rm -rf "$T"; mkdir -p "$T"; trap 'node "$R/repo/packages/nsh/tools/desktop/stop.mjs" ${app}; rm -rf "$T/profile" "$T/home" "$T/drive"' EXIT`,
    `cd "$R/repo/packages/nsh/tools/desktop"`,
    `node seed-profile.mjs --app ${app} --profile "$T/profile" --keys-stdin && caffeinate -dis node smoke.mjs --app ${app} --profile "$T/profile" --out "$T" --speech-models "$R/speech-models"${args.includes("--microphone") ? " --microphone" : ""}`,
  ].join("; "), JSON.stringify(modelKeys()));
  if (smoke.busy) done(`Built ${name}, but the Mac is no longer free: ${smoke.busy}`);
  await writeFile(join(folder, "smoke.log"), smoke.output);
  must(spawnSync("scp", ["-q", "-r", ...SSH, `${host}:${pass}/smoke/.`, `${host}:${pass}/build.json`, folder], { encoding: "utf8" }), "scp of the results");
  verdict = existsSync(join(folder, "verdict.json"))
    ? JSON.parse(await readFile(join(folder, "verdict.json"), "utf8"))
    : { passed: false, paths: [{ name: "seed", error: lastLines(smoke.output) }] };
  if (smoke.failed && verdict.passed) verdict = { passed: false, paths: [...verdict.paths, { name: "end", error: lastLines(smoke.output) }] };
  const interrupted = INTERRUPTED.exec(`${smoke.output}${verdict.paths.map((path) => path.error ?? "").join("\n")}`);
  if (!verdict.passed && interrupted) done(`The click-through of ${name} was interrupted: ${interrupted[0]}. Results: ${folder}`);
}

const entry = {
  commit, passed: verdict.passed, at: new Date().toISOString(),
  buildSeconds, seconds: Math.round((Date.now() - from) / 1000),
  failures: verdict.paths.filter((path) => path.error).map(({ name, error }) => ({ name, error })),
};
const since = past.lastGood;
if (trial) {
  console.log("A pass of a chosen commit stays out of the history.");
} else if (entry.passed) {
  past.lastGood = commit;
  remote(`cd ${root}/passes && for old in *; do [ "$old" = ${short} ] || rm -rf "$old"; done`);
} else if (since) {
  entry.range = git("log", "--format=%h %s", `${since}..${commit}`).split("\n").filter(Boolean);
}
if (!trial) {
  past.passes = [...past.passes.slice(-49), entry];
  await writeFile(`${record}.new`, `${JSON.stringify(past, null, 2)}\n`);
  await rename(`${record}.new`, record);
}

console.log(`${entry.passed ? "PASSED" : "FAILED"} ${name} in ${Math.round(entry.seconds / 60)} min (build ${Math.round(buildSeconds / 60)} min). Pictures: ${folder}`);
for (const failure of entry.failures) console.log(`FAIL ${failure.name}: ${failure.error}`);
if (entry.range) console.log(`Landed since the last good pass ${since.slice(0, 10)}:\n${entry.range.join("\n")}`);
process.exitCode = entry.passed ? 0 : 1;

function admitted(role, [disk, ram, minutes], script, input = "") {
  const job = `"$HOME/${root}"`;
  const result = ssh(
    `${args.includes("--attended") ? "export OC_MAC2_SKIP_HID_GATE=1; " : ""}exec /usr/bin/python3 "$HOME/${admission}" ${role} ${disk} ${ram} ${minutes} ${job} -- /bin/bash -c ${quoted(`set -e; ${environment}; ${script}`)}`,
    input,
  );
  const output = `${result.stdout}${result.stderr}`;
  if (result.status === 255) throw new Error(`The Mac cannot be reached: ${result.stderr.trim()}`);
  return { failed: result.status !== 0, busy: result.status === 0 ? null : BUSY.exec(output)?.[0] ?? null, output };
}

function modelKeys() {
  const database = join(homedir(), ".local/share/opencode/opencode.db");
  const keys = {};
  for (const [integration, label] of Object.entries(KEYS)) {
    const found = spawnSync("sqlite3", ["-readonly", database, `select json_extract(value,'$.key') from credential where integration_id='${integration}' and label='${label}' and json_extract(value,'$.type')='key'`], { encoding: "utf8" });
    const key = found.stdout?.trim();
    if (key) keys[integration] = key;
  }
  if (!keys.opencode) throw new Error("No key of an allowed model provider was found");
  return keys;
}

function lastLines(text) {
  return text.trimEnd().split("\n").slice(-12).join("\n");
}

function quoted(text) {
  return `'${text.replaceAll("'", "'\\''")}'`;
}

function ssh(command, input = "") {
  return spawnSync("ssh", [...SSH, host, command], { encoding: "utf8", input, maxBuffer: 1 << 28 });
}

function remote(command) {
  return must(ssh(command), "ssh");
}

function must(result, what) {
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${what} failed: ${result.stderr.trim()}`);
  return result.stdout;
}

function done(reason) {
  console.log(`No pass: ${reason}`);
  process.exit(0);
}
