import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";

import { changed, differentFiles, listFiles, move, nsh, run, webKey, webSources } from "./packaging.mjs";

const repo = resolve(nsh, "../..");
const out = process.argv[2];
if (!out || out.startsWith("-")) {
  console.error("Usage, in a landing copy: node packages/nsh/tools/desktop/web-dist.mjs <folder>\nTakes the web pages that the build server made for this commit, for the web-dists folder of a machine that packages.");
  process.exit(2);
}
if (changed) throw new Error(`The checkout has uncommitted changes:\n${changed}`);

const loop = join(homedir(), ".openchamber-nsh/loop");
const ask = (command) => {
  const result = spawnSync(loop, ["inspect", command], { cwd: repo, encoding: "utf8", maxBuffer: 1024 * 1024 * 1024, stdio: ["ignore", "pipe", "inherit"] });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`loop inspect ended with ${result.status ?? result.signal}. If it said "No such place", run loop gate first: it makes this copy's folder on the build server.`);
  return result.stdout.trim();
};

const unpack = (text) => gunzipSync(Buffer.from(text, "base64"));
const paths = webSources().map(({ path }) => path);

const wantedKey = webKey();
const tip = /lowerdir=\S*?\/tips\/([0-9a-f]{40})\/files/.exec(ask('grep " $(dirname "$PWD") overlay " /proc/mounts'))?.[1];
if (!tip) throw new Error("The build server's folder names no sealed base");
if (webKey(tip) !== wantedKey) throw new Error(`The build server's folder stands on ${tip.slice(0, 10)}, whose web sources are not this commit's. Run loop update. The newest landing is ready there after some minutes; until then a package runs Vite.`);

const pages = `/home/bohdan/oc-workers/nsh-loop/tips/${tip}/files/repo/packages/web`;
const made = new Map(unpack(ask(`f=$(mktemp) && find ${paths.join(" ")} -name node_modules -prune -o -type f -print > $f; git hash-object --stdin-paths < $f | paste -d" " - $f | gzip | base64 -w 0; rm $f`))
  .toString().trim().split("\n").map((line) => [line.slice(41), line.slice(0, 40)]));
const tracked = run("git", ["ls-tree", "-r", "-z", "HEAD", "--", ...paths], { cwd: repo, capture: true }).split("\0").filter((line) => line.startsWith("100"));
const other = tracked.filter((line) => made.get(line.slice(line.indexOf("\t") + 1)) !== line.split(/\s/)[2]);
if (tracked.length === 0 || other.length > 0) throw new Error(`The build server's folder has other web sources than this commit (${other.length} of ${tracked.length} files)`);

const target = join(resolve(out), wantedKey);
await mkdir(resolve(out), { recursive: true });
const making = await mkdtemp(join(resolve(out), ".making-"));
try {
  const sums = unpack(ask(`cd ${pages}/dist && find . -type f -print0 | xargs -0 sha256sum | gzip | base64 -w 0`)).toString().trim().split("\n");
  const files = Object.fromEntries(sums.map((line) => [line.slice(68), line.slice(0, 64)]));
  const archive = join(making, "dist.tar.gz");
  await writeFile(archive, Buffer.from(ask(`tar -C ${pages} -cz dist | base64 -w 0`), "base64"));
  run("tar", ["-xzf", archive, "-C", making]);
  await rm(archive);
  const different = differentFiles(files, await listFiles(join(making, "dist")));
  if (different.length > 0) throw new Error(`${different.length} files changed on the way, the first is ${different[0]}`);
  await writeFile(join(making, "files.json"), JSON.stringify(files));
  await rm(target, { recursive: true, force: true });
  await move(making, target);
  console.log(`${Object.keys(files).length} web page files, built from ${tracked.length} equal sources of ${tip.slice(0, 10)}: ${target}`);
} catch (error) {
  await rm(making, { recursive: true, force: true });
  throw error;
}
