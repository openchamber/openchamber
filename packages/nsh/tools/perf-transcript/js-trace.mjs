import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

import { parse } from "./trace-parse.mjs";

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : fallback;
};


if (args[0] === "--parse") {
  console.log(JSON.stringify(parse(readFileSync(args[1], "utf8")), null, 2));
  process.exit(0);
}

const packageDir = path.resolve(import.meta.dirname, "../..");
const fixtures = path.resolve(option("--fixtures", path.join(homedir(), ".openchamber-nsh/fixtures/transcript")));
const scrolls = option("--scrolls", "60");
const step = option("--step", "400");
const out = path.resolve(option("--out", path.join(packageDir, ".nsh/js-trace.txt")));
const testFile = path.join(packageDir, "tests/perf/.js-trace.test.tsx");

const steps = readFileSync(path.join(import.meta.dirname, "js-trace.steps.tsx"), "utf8")
  .replace("__FIXTURES__", fixtures)
  .replace("__SCROLLS__", scrolls)
  .replace("__STEP__", step);
writeFileSync(testFile, steps);
const keep = ["HOME", "PATH", "USER", "TMPDIR", "OPENCHAMBER_NSH_HOME", "CARGO_HOME", "RUSTUP_HOME", "LANG"];
const env = Object.fromEntries(keep.filter((name) => process.env[name]).map((name) => [name, process.env[name]]));
let run;
try {
  run = spawnSync(path.join(packageDir, "scripts/nsh"), ["test", "--trace", testFile], { cwd: packageDir, env, encoding: "utf8", maxBuffer: 1 << 30 });
} finally {
  rmSync(testFile, { force: true });
}
const text = `${run.stdout}\n${run.stderr}`;
writeFileSync(out, text);
console.log(`trace: ${out} (exit ${run.status})`);
console.log(JSON.stringify(parse(text), null, 2));
process.exit(run.status ?? 1);
