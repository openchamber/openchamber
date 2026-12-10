#!/usr/bin/env node
// What the replay chat runs in QuickJS while the recorded reply streams and
// while the transcript scrolls, from NSH's headless `--trace`.
//
//   node tools/perf-transcript/js-trace.mjs [--fixtures <dir>] [--scrolls N] [--step PT] [--out <file>]
//   node tools/perf-transcript/js-trace.mjs --parse <trace file>
//
// Runs from packages/nsh. The steps file is copied to a hidden test file for
// the run only, so plain `nsh test` never picks it up. The child gets a
// minimal environment: HOME, PATH and the NSH and Cargo locations.
import { spawnSync } from "node:child_process";
import { copyFileSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : fallback;
};

const COMMIT = /perf commit: (\d+) ops, (\d+)µs \(list js (\d+)µs\), (\d+) mount items/;
const TURN = /perf turn: (\d+)µs \(timers and tasks (\d+)µs\)/;
const PHASE = /PHASE (\S+)/;

export function parse(text) {
  const phases = new Map();
  let phase = "mount";
  const bucket = () => {
    if (!phases.has(phase)) phases.set(phase, { commits: 0, jsCommits: 0, ops: 0, commitUs: 0, listJsUs: 0, turns: 0, turnUs: 0, tasksUs: 0, jsUsList: [] });
    return phases.get(phase);
  };
  for (const line of text.split("\n")) {
    const p = PHASE.exec(line);
    if (p) {
      phase = p[1];
      continue;
    }
    const c = COMMIT.exec(line);
    if (c) {
      const b = bucket();
      b.commits += 1;
      const ops = Number(c[1]);
      if (ops > 0) b.jsCommits += 1;
      b.ops += ops;
      b.commitUs += Number(c[2]);
      b.listJsUs += Number(c[3]);
      b.jsUsList.push(Number(c[3]));
      continue;
    }
    const t = TURN.exec(line);
    if (t) {
      const b = bucket();
      b.turns += 1;
      b.turnUs += Number(t[1]);
      b.tasksUs += Number(t[2]);
    }
  }
  const quantile = (values, q) => {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  };
  const summary = {};
  for (const [name, b] of phases) {
    summary[name] = {
      commits: b.commits,
      commitsWithJsOps: b.jsCommits,
      ops: b.ops,
      commitMs: +(b.commitUs / 1000).toFixed(1),
      jsInCommitMs: +(b.listJsUs / 1000).toFixed(1),
      jsPerCommitP50Us: quantile(b.jsUsList, 0.5),
      jsPerCommitP95Us: quantile(b.jsUsList, 0.95),
      jsPerCommitMaxUs: quantile(b.jsUsList, 1),
      turns: b.turns,
      timersAndTasksMs: +(b.tasksUs / 1000).toFixed(1),
    };
  }
  return summary;
}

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
