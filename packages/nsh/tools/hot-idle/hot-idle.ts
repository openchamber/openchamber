import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

import { parse } from "../perf-transcript/trace-parse.mjs";

const packageDir = path.resolve(import.meta.dir, "../..");
const testFile = path.join(packageDir, "tests/perf/.hot-idle.test.tsx");
const lcovPath = path.join(packageDir, ".nsh/coverage/lcov.info");

export interface HotIdleOptions {
  entry: string;
  hot: readonly string[];
  activeAtMount?: readonly string[];
  activeDuringStream?: readonly string[];
  fixtures?: string;
  scrolls?: number;
  step?: number;
  maxStreamJsMs?: number;
  maxCommitJsMs?: number;
  out?: string;
}

export interface HotModuleRun {
  module: string;
  loaded: boolean;
  linesRunDuringStreamAndScroll: number[];
  functionsRunDuringStreamAndScroll: string[];
}

export interface HotIdleReport {
  fixtures: string;
  out: string;
  modules: HotModuleRun[];
  activeAtMount: string[];
  activeDuringStream: HotModuleRun[];
  streamJsInCommitsMs: number;
  streamJsPerCommitMaxMs: number;
  scrollJsInCommitsMs: number;
}

interface FileCounts {
  lines: Map<number, number>;
  functions: Map<string, number>;
}

export function parseLcov(text: string): Map<string, FileCounts> {
  const files = new Map<string, FileCounts>();
  let current: FileCounts | null = null;
  for (const line of text.split("\n")) {
    if (line.startsWith("SF:")) {
      current = { lines: new Map(), functions: new Map() };
      files.set(line.slice(3), current);
    } else if (current && line.startsWith("DA:")) {
      const [at, count] = line.slice(3).split(",");
      current.lines.set(Number(at), Number(count));
    } else if (current && line.startsWith("FNDA:")) {
      const comma = line.indexOf(",");
      current.functions.set(line.slice(comma + 1), Number(line.slice(5, comma)));
    } else if (line === "end_of_record") {
      current = null;
    }
  }
  return files;
}

const isPackageFile = (module: string) => existsSync(path.join(packageDir, module));

const countsOf = (files: Map<string, FileCounts>, module: string): FileCounts | undefined => {
  const own = isPackageFile(module);
  const suffix = own ? `/nsh/${module}` : `/ui/src/${module}`;
  for (const [file, counts] of files) {
    const normalized = `/${file.split(path.sep).join("/")}`;
    if (normalized.endsWith(suffix) || (own && normalized === `/${module}`)) return counts;
  }
  return undefined;
};

const defaultFixtures = () => {
  const named = process.env.OPENCHAMBER_NSH_FIXTURES;
  if (named) return named;
  const recorded = path.join(homedir(), ".openchamber-nsh/fixtures/transcript");
  return existsSync(path.join(recorded, "session.json")) ? recorded : path.join(packageDir, "tests/fixtures/transcript-small");
};

const minimalEnv = () => {
  const keep = ["HOME", "PATH", "USER", "TMPDIR", "OPENCHAMBER_NSH_HOME", "CARGO_HOME", "RUSTUP_HOME", "LANG"];
  return Object.fromEntries(keep.flatMap((name) => (process.env[name] ? [[name, process.env[name]]] : [])));
};

function runReplay(options: Required<Omit<HotIdleOptions, "out" | "hot" | "activeAtMount" | "activeDuringStream" | "maxStreamJsMs" | "maxCommitJsMs">>, mode: "opened" | "full", flag: "--coverage" | "--trace") {
  const entry = path.relative(path.dirname(testFile), path.join(packageDir, options.entry)).split(path.sep).join("/");
  const steps = readFileSync(path.join(import.meta.dir, "replay.steps.tsx"), "utf8")
    .replace("__ENTRY__", entry)
    .replace("__FIXTURES__", options.fixtures)
    .replace("__MODE__", mode)
    .replace("__SCROLLS__", String(options.scrolls))
    .replace("__STEP__", String(options.step));
  writeFileSync(testFile, steps);
  rmSync(lcovPath, { force: true });
  try {
    const run = spawnSync(path.join(packageDir, "scripts/nsh"), ["test", flag, testFile], { cwd: packageDir, env: minimalEnv(), encoding: "utf8", maxBuffer: 1 << 30 });
    const output = `${run.stdout}\n${run.stderr}`;
    if (run.status !== 0) throw new Error(`nsh test ${flag} (${mode}) exited ${run.status}:\n${output.slice(-4000)}`);
    return output;
  } finally {
    rmSync(testFile, { force: true });
  }
}

export async function assertHotModulesIdle(options: HotIdleOptions): Promise<HotIdleReport> {
  const settings = {
    entry: options.entry,
    fixtures: path.resolve(options.fixtures ?? defaultFixtures()),
    scrolls: options.scrolls ?? 60,
    step: options.step ?? 400,
  };
  const maxStreamJsMs = options.maxStreamJsMs ?? 75;
  const maxCommitJsMs = options.maxCommitJsMs ?? 3;
  const out = path.resolve(options.out ?? path.join(packageDir, ".nsh/hot-idle", path.basename(options.entry).replace(/\.\w+$/, "")));
  mkdirSync(out, { recursive: true });

  const coverage = (mode: "opened" | "full") => {
    runReplay(settings, mode, "--coverage");
    if (!existsSync(lcovPath)) throw new Error(`nsh test --coverage (${mode}) wrote no ${lcovPath}`);
    copyFileSync(lcovPath, path.join(out, `${mode}.lcov.info`));
    return parseLcov(readFileSync(lcovPath, "utf8"));
  };
  const opened = coverage("opened");
  const full = coverage("full");
  const trace = runReplay(settings, "full", "--trace");
  writeFileSync(path.join(out, "full.trace.txt"), trace);

  const failures: string[] = [];
  const runOf = (module: string): HotModuleRun | null => {
    const before = countsOf(opened, module);
    const after = countsOf(full, module);
    if (!after) return null;
    const lines = [...after.lines].filter(([at, count]) => count > (before?.lines.get(at) ?? 0)).map(([at]) => at);
    const functions = [...after.functions].filter(([name, count]) => count > (before?.functions.get(name) ?? 0)).map(([name]) => name);
    return { module, loaded: true, linesRunDuringStreamAndScroll: lines, functionsRunDuringStreamAndScroll: functions };
  };
  const missing = (module: string): HotModuleRun => ({ module, loaded: false, linesRunDuringStreamAndScroll: [], functionsRunDuringStreamAndScroll: [] });
  const modules = options.hot.map((module) => {
    const run = runOf(module);
    if (!run) {
      failures.push(`${module}: no coverage record in the full run; the proof cannot tell whether it ran`);
      return missing(module);
    }
    if (run.linesRunDuringStreamAndScroll.length > 0 || run.functionsRunDuringStreamAndScroll.length > 0) {
      failures.push(`${module}: ran while the reply streamed or the transcript scrolled (lines ${run.linesRunDuringStreamAndScroll.join(", ")}; functions ${run.functionsRunDuringStreamAndScroll.join(", ") || "none named"})`);
    }
    return run;
  });
  const activeDuringStream = (options.activeDuringStream ?? []).map((module) => {
    const run = runOf(module);
    if (!run) {
      failures.push(`${module}: no coverage record in the full run, so it never ran`);
      return missing(module);
    }
    if (run.linesRunDuringStreamAndScroll.length === 0) failures.push(`${module}: did not run while the reply streamed or the transcript scrolled`);
    return run;
  });
  const activeAtMount = (options.activeAtMount ?? []).filter((module) => {
    const counts = countsOf(opened, module);
    const ran = counts !== undefined && [...counts.lines.values()].some((count) => count > 0);
    if (!ran) failures.push(`${module}: did not run by the time the transcript was open`);
    return ran;
  });

  const phases = parse(trace);
  const stream = phases.stream;
  if (!stream) throw new Error(`the trace has no stream phase; see ${path.join(out, "full.trace.txt")}`);
  const scrollMs = (phases["scroll-up"]?.jsInCommitMs ?? 0) + (phases["scroll-down"]?.jsInCommitMs ?? 0);
  const report: HotIdleReport = {
    fixtures: settings.fixtures,
    out,
    modules,
    activeAtMount,
    activeDuringStream,
    streamJsInCommitsMs: stream.jsInCommitMs,
    streamJsPerCommitMaxMs: stream.jsPerCommitMaxUs / 1000,
    scrollJsInCommitsMs: +scrollMs.toFixed(1),
  };
  if (report.streamJsInCommitsMs > maxStreamJsMs) failures.push(`stream JS in commits ${report.streamJsInCommitsMs} ms per reply, over ${maxStreamJsMs} ms`);
  if (report.streamJsPerCommitMaxMs > maxCommitJsMs) failures.push(`stream JS in one commit up to ${report.streamJsPerCommitMaxMs} ms, over ${maxCommitJsMs} ms`);
  writeFileSync(path.join(out, "report.json"), `${JSON.stringify({ ...report, failures }, null, 2)}\n`);
  if (failures.length > 0) throw new Error(`hot modules are not idle (${path.join(out, "report.json")}):\n${failures.join("\n")}`);
  return report;
}
