import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join, relative, resolve } from "node:path";
import assert from "node:assert/strict";

const [runnerArg, appArg, cliArg, zipArg, output, payloadArg, packageLog, stderrLog] = process.argv.slice(2);
if (!runnerArg || !appArg || !cliArg || !zipArg || !output || !payloadArg || !packageLog) {
  throw new Error("Usage: verify-windows.mjs runner app cli zip receipt payload package.log [stderr.log]");
}
const runner = resolve(runnerArg);
const app = resolve(appArg);
const cli = resolve(cliArg);
const zip = resolve(zipArg);
const payload = resolve(payloadArg);
const resources = join(app, "nsh");
const manifest = join(resources, "app.json");
const packaged = join(app, "OpenChamber NSH Test.exe");
const info = JSON.parse(await readFile(manifest, "utf8"));
assert.equal(info.id, "dev.openchamber.nsh.testbuild");
assert.equal(info.name, "OpenChamber NSH Test");
assert.equal(info.application?.backgroundAtLogin, true);
assert.equal(info.singleInstance, true);
assert.ok(Array.isArray(info.chunks) && info.chunks.length, "chunks must be nonempty");
assert.equal(new Set(info.chunks).size, info.chunks.length, "chunks must be unique");
for (const id of info.chunks) assert.match(id, /^[^./\\:?#%\x00-\x1f][^/\\:?#%\x00-\x1f]*\.js$/);
const chunkNames = info.chunks.map((id) => `${id.slice(0, -3)}.nshc`).sort();
assert.deepEqual((await readdir(join(resources, "chunks"))).sort(), chunkNames);
const sourcesDir = join(app, "openchamber-server");

async function hash(path, allowEmpty = false) {
  const file = await lstat(path);
  assert.ok(file.isFile(), `not a regular file: ${path}`);
  if (!allowEmpty) assert.ok(file.size > 0, `empty file: ${path}`);
  const sha256 = createHash("sha256");
  for await (const bytes of createReadStream(path)) sha256.update(bytes);
  return { sha256: sha256.digest("hex"), size: file.size };
}

async function walk(dir, base = dir, out = []) {
  for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) await walk(full, base, out);
    else {
      const file = await lstat(full);
      assert.ok(file.isFile(), `non-regular entry in server payload: ${full}`);
      out.push(relative(base, full).replaceAll("\\", "/"));
    }
  }
  return out;
}

let log = await readFile(packageLog, "utf8");
if (stderrLog) log += `\n${await readFile(stderrLog, "utf8")}`;
const selected = log.split(/\r?\n/).filter((line) => line.includes("selected split-capable Windows runner "));
assert.equal(selected.length, 1, "expected one selected Windows runner receipt");
const selectedRunner = selected[0].slice(selected[0].indexOf("selected split-capable Windows runner ") + "selected split-capable Windows runner ".length).trim();
assert.equal(resolve(selectedRunner).toLowerCase(), runner.toLowerCase(), "selected runner path mismatch");
assert.ok(!/ignored\W+application/i.test(log), "CLI receipt reports ignored application key");

const entries = spawnSync("tar.exe", ["-tf", zip], { encoding: "utf8", windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
assert.equal(entries.status, 0, entries.stderr || entries.error?.message);
const zipEntries = entries.stdout.split(/\r?\n/).filter(Boolean);
assert.ok(zipEntries.length > 0);
const prefix = "OpenChamber NSH Test/";
for (const entry of zipEntries) {
  assert.ok(entry.startsWith(prefix), `ZIP entry outside app folder: ${entry}`);
  assert.ok(!entry.includes("/../") && !entry.endsWith("/..") && !entry.startsWith("/") && !entry.includes("\\"), `unsafe ZIP entry: ${entry}`);
}
assert.equal(new Set(zipEntries).size, zipEntries.length, "duplicate ZIP entries");

for (const path of [runner, packaged]) {
  const file = await stat(path);
  assert.ok(file.isFile() && file.size > 0, path);
  const bytes = await readFile(path);
  assert.equal(bytes.subarray(0, 2).toString(), "MZ", path);
  assert.ok(bytes.includes(Buffer.from("app.json: chunks must be an array")), path);
  assert.ok(bytes.includes(Buffer.from("backgroundAtLogin: expected a boolean")), path);
}
const nodeExe = join(sourcesDir, "node.exe");
assert.equal((await readFile(nodeExe)).subarray(0, 2).toString(), "MZ", "openchamber-server/node.exe");

const payloadFiles = await walk(payload);
const sidecarFiles = await walk(sourcesDir);
assert.deepEqual(sidecarFiles, payloadFiles, "sidecar file set differs from staged payload");
const requiredSidecar = ["node.exe", "service.mjs", "server-build.json", "documents.mjs", "documents.wasm", "web/index.html", "opencode-server/serve.mjs", "opencode-server/assets/manifest.json"];
let payloadHash = createHash("sha256");
const sidecarHashes = [];
for (const rel of payloadFiles) {
  const mustBeNonzero = requiredSidecar.includes(rel);
  const expected = await hash(join(payload, rel), !mustBeNonzero);
  const actual = await hash(join(sourcesDir, rel), !mustBeNonzero);
  assert.deepEqual(actual, expected, `sidecar file differs: ${rel}`);
  payloadHash.update(`${rel}\t${actual.size}\t${actual.sha256}\n`);
  if (mustBeNonzero) sidecarHashes.push({ path: rel, ...actual });
}
for (const required of requiredSidecar) {
  assert.ok(payloadFiles.includes(required), `missing sidecar file: ${required}`);
}
const cliVersionRun = spawnSync(cli, ["--version"], { encoding: "utf8", windowsHide: true, maxBuffer: 1024 * 1024 });
assert.equal(cliVersionRun.status, 0, cliVersionRun.stderr || cliVersionRun.error?.message);
const receipt = {
  result: "PASS",
  verified_at_utc: new Date().toISOString(),
  cli: { path: cli, version: cliVersionRun.stdout.trim(), ...(await hash(cli)) },
  runner: { path: runner, ...(await hash(runner)) },
  executable: { path: packaged, ...(await hash(packaged)) },
  zip: { path: zip, ...(await hash(zip)), entries: zipEntries.length },
  manifest: { path: manifest, ...(await hash(manifest)) },
  application: info.application,
  id: info.id,
  name: info.name,
  singleInstance: info.singleInstance,
  bundle: await hash(join(resources, "bundle.nshc")),
  chunks: await Promise.all(chunkNames.map(async (name) => ({ name, ...(await hash(join(resources, "chunks", name))) }))),
  selectedRunnerReceipt: selected[0].trim(),
  sidecar: { fileCount: payloadFiles.length, aggregateSha256: payloadHash.digest("hex"), required: sidecarHashes },
  loginEntry: `"${packaged}" --background`,
};
await writeFile(output, `${JSON.stringify(receipt, null, 2)}\n`, { flag: "wx" });
console.log(JSON.stringify({ result: "PASS", sidecarFiles: payloadFiles.length, chunks: chunkNames.length, runnerSha256: receipt.runner.sha256, zipSha256: receipt.zip.sha256 }));
