import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { archiveServerModules, compareWithFiles } from "./server-archive.mjs";

const FILES = {
  "service.mjs": `import { esm } from "esm"; import plain from "plain"; import { unmarked } from "unmarked"; console.log([esm, plain.value, plain.where, unmarked].join(" "));`,
  "opencode-server/serve.mjs": `const { chunk } = await import("./chunks/chunk.mjs"); console.log(chunk, process.argv[2]);`,
  "opencode-server/chunks/chunk.mjs": `export const chunk = new URL("../assets/", import.meta.url).pathname.split("/").slice(-3, -1).join("/");`,
  "node_modules/esm/package.json": `{"type":"module","exports":"./index.js"}`,
  "node_modules/esm/index.js": `import { deep } from "./lib/deep.js"; export const esm = "esm-" + deep;`,
  "node_modules/esm/lib/deep.js": `export const deep = "ґ";`,
  "node_modules/plain/package.json": `{"main":"index.js"}`,
  "node_modules/plain/index.js": `exports.value = require("./part").part; exports.where = require("node:path").basename(__dirname);`,
  "node_modules/plain/part.js": `module.exports = { part: "part" };`,
  "node_modules/unmarked/package.json": `{"main":"index.js"}`,
  "node_modules/unmarked/index.js": `export const unmarked = "unmarked";`,
};
const made: string[] = [];
afterEach(() => { for (const folder of made.splice(0)) rmSync(folder, { recursive: true, force: true }); });

function server(service = FILES["service.mjs"]) {
  const folder = join(realpathSync(mkdtempSync(join(tmpdir(), "server archive "))), "app #1");
  made.push(dirname(folder));
  for (const [name, text] of Object.entries({ ...FILES, "service.mjs": service })) {
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), text);
  }
  return folder;
}
const archiveOf = (folder: string) => join(folder, readdirSync(folder).find((name) => /^server-modules-.*\.bin$/.test(name))!);
const start = (folder: string, entry = "service.mjs") => spawnSync("node", [join(folder, entry), "serve"], { encoding: "utf8" });

test("the server reads its modules from the archive, not from the loose files", async () => {
  const folder = server();
  expect(await archiveServerModules(folder)).toMatchObject({ modules: 5, loose: 1 });
  for (const name of ["node_modules/esm/index.js", "node_modules/esm/lib/deep.js", "node_modules/plain/index.js", "node_modules/plain/part.js", "opencode-server/chunks/chunk.mjs"]) writeFileSync(join(folder, name), "throw new Error('loose');");
  const run = start(folder);
  expect(run.stderr).toBe("");
  expect(run.stdout.trim()).toBe("esm-ґ part plain unmarked");
  expect(start(folder, "opencode-server/serve.mjs").stdout.trim()).toBe("opencode-server/assets serve");
});

test("a server without its archive starts from the loose files", async () => {
  const folder = server();
  await archiveServerModules(folder);
  rmSync(archiveOf(folder));
  const run = start(folder);
  expect(run.stdout.trim()).toBe("esm-ґ part plain unmarked");
  expect(run.stderr).toContain("one by one");
});

test("the archive of another build is never read", async () => {
  const [older, newer] = [server(), server()];
  writeFileSync(join(older, "node_modules/esm/lib/deep.js"), `export const deep = "o";`);
  await archiveServerModules(older);
  await archiveServerModules(newer);
  rmSync(archiveOf(newer));
  renameSync(archiveOf(older), join(newer, archiveOf(older).slice(older.length)));
  for (const entry of ["service.mjs", "opencode-server/serve.mjs"]) expect(start(newer, entry).stderr).toContain("one by one");
  expect(start(newer).stdout.trim()).toBe("esm-ґ part plain unmarked");
});

test("an archive cut short is not read", async () => {
  const folder = server();
  await archiveServerModules(folder);
  truncateSync(archiveOf(folder), readFileSync(archiveOf(folder)).length - 1);
  const run = start(folder);
  expect(run.stdout.trim()).toBe("esm-ґ part plain unmarked");
  expect(run.stderr).toContain("bytes instead of");
});

test("packaging stops when the archive differs from the files", async () => {
  const folder = server();
  await archiveServerModules(folder);
  await compareWithFiles(folder, archiveOf(folder));
  writeFileSync(join(folder, "node_modules/plain/part.js"), `module.exports = { part: "tarp" };`);
  await expect(compareWithFiles(folder, archiveOf(folder))).rejects.toThrow("node_modules/plain/part.js");
});

test("a changed service changes service.mjs, which the app tells servers apart by", async () => {
  const [one, two] = [server(), server("console.log('other');")];
  await archiveServerModules(one);
  await archiveServerModules(two);
  expect(readFileSync(join(one, "service.mjs"), "utf8")).not.toBe(readFileSync(join(two, "service.mjs"), "utf8"));
  expect(readdirSync(two).filter((name) => /^service-/.test(name))).toHaveLength(1);
});
