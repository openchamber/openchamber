import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

import { z } from "zod";

import { parse } from "../perf-transcript/trace-parse.mjs";

const packageDir = path.resolve(import.meta.dir, "../..");
const packagesDir = path.dirname(packageDir);
const appDir = path.join(packagesDir, "nsh-hot-idle");
const testFile = path.join(appDir, "tests/perf/hot-idle.test.tsx");
const lcovPath = path.join(appDir, ".nsh/coverage/lcov.info");
const nshHome = process.env.OPENCHAMBER_NSH_HOME ?? path.join(homedir(), ".openchamber-nsh");

export interface HotIdleOptions {
  entry: string;
  hot: readonly string[];
  activeAtMount?: readonly string[];
  activeDuringStream?: readonly string[];
  fixtures?: string;
  scrolls?: number;
  step?: number;
  maxStreamJsMs?: number;
  maxStreamJsRatio?: number;
  maxCommitJsMs?: number;
  timing?: boolean;
  connected?: ConnectedProof;
  out?: string;
}

export type ProofPass = "opened" | "full" | "trace";

export interface StandParams {
  server: string;
  project: string;
  permissionSession: string;
  permissionID: string;
}

export interface ConnectedProof {
  assertions: string;
  around: (pass: ProofPass, run: (params: StandParams, onLine?: (line: string) => void) => Promise<string>) => Promise<string>;
}

const StandParamsSchema = z.object({
  server: z.string().min(1),
  project: z.string().min(1),
  permissionSession: z.string().min(1),
  permissionID: z.string().min(1),
}).strict();

export interface HotModuleRun {
  module: string;
  loaded: boolean;
  linesRunDuringStreamAndScroll: number[];
  functionsRunDuringStreamAndScroll: string[];
}

export interface ProofMachine {
  cpu: string;
  model: string;
  reference: boolean;
}

export interface TimingReport {
  machine: ProofMachine;
  absoluteBoundsEnforced: boolean;
  absoluteOverBudget: string[];
  streamJsInCommitsMs: number;
  baselineStreamJsInCommitsMs: number;
  streamJsPerCommitMaxMs: number;
  baselineStreamJsPerCommitMaxMs: number;
  scrollJsInCommitsMs: number;
}

export interface HotIdleReport {
  scope: "source attribution and timing" | "source attribution only";
  fixtures: string;
  out: string;
  modules: HotModuleRun[];
  activeAtMount: string[];
  activeDuringStream: HotModuleRun[];
  timing: TimingReport | null;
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

export const coverageKey = (module: string): string =>
  existsSync(path.join(packageDir, module)) ? module : `ui/src/${module}`;

const countsOf = (files: Map<string, FileCounts>, module: string): FileCounts | undefined =>
  files.get(coverageKey(module));

const defaultFixtures = () => {
  const named = process.env.OPENCHAMBER_NSH_FIXTURES;
  if (named) return named;
  const recorded = path.join(nshHome, "fixtures/transcript");
  return existsSync(path.join(recorded, "session.json")) ? recorded : path.join(packageDir, "tests/fixtures/transcript-small");
};

const sysctl = (name: string) => spawnSync("sysctl", ["-n", name], { encoding: "utf8" }).stdout?.trim() ?? "";

export const REFERENCE_MACHINE = { cpu: "Apple M5", model: "Mac17,3" };

export function proofMachine(): ProofMachine {
  const cpu = process.platform === "darwin" ? sysctl("machdep.cpu.brand_string") : process.platform;
  const model = process.platform === "darwin" ? sysctl("hw.model") : "";
  const forced = process.env.OPENCHAMBER_NSH_REFERENCE_MACHINE;
  const reference = forced === "1" ? true : forced === "0" ? false : cpu === REFERENCE_MACHINE.cpu && model === REFERENCE_MACHINE.model;
  return { cpu, model, reference };
}

const keptEnv = () => {
  const keep = ["HOME", "PATH", "USER", "TMPDIR", "OPENCHAMBER_NSH_HOME", "CARGO_HOME", "RUSTUP_HOME", "LANG"];
  return Object.fromEntries(keep.flatMap((name) => (process.env[name] ? [[name, process.env[name]]] : [])));
};

const NshJson = z.object({
  dependencies: z.record(z.string(), z.object({ path: z.string() }).passthrough()),
  resolve: z.object({ alias: z.record(z.string(), z.string()) }).passthrough(),
}).passthrough();

const run = (command: string, args: readonly string[], cwd: string, env: Record<string, string>) => {
  const result = spawnSync(command, args, { cwd, env, encoding: "utf8", maxBuffer: 1 << 30 });
  const output = `${result.stdout}\n${result.stderr}`;
  if (result.status !== 0) throw new Error(`${path.basename(command)} ${args.join(" ")} exited ${result.status}:\n${output.slice(-4000)}`);
  return output;
};

export function prepareHotIdleApp() {
  run("sh", [path.join(packageDir, "scripts/nsh-patches.sh")], packageDir, keptEnv());
  run("sh", [path.join(packageDir, "scripts/nsh-zod.sh")], packageDir, keptEnv());
  run("bun", ["tools/i18n/codegen.mjs", "--if-stale"], packageDir, keptEnv());
  rmSync(appDir, { recursive: true, force: true });
  mkdirSync(appDir, { recursive: true });
  for (const part of ["bundle.tsx", "App.tsx", "src", "theme", "locales", "tools/hot-idle", "tests/support", "nsh-rust.lock", ".cargo"]) {
    cpSync(path.join(packageDir, part), path.join(appDir, part), { recursive: true });
  }
  cpSync(path.join(packagesDir, "ui/src"), path.join(appDir, "ui/src"), { recursive: true });
  copyFileSync(path.join(packagesDir, "ui/package.json"), path.join(appDir, "ui/package.json"));
  symlinkSync(path.join(packagesDir, "ui/node_modules"), path.join(appDir, "ui/node_modules"));
  const config = NshJson.parse(JSON.parse(readFileSync(path.join(packageDir, "nsh.json"), "utf8")));
  for (const [name, dependency] of Object.entries(config.dependencies)) {
    config.dependencies[name] = { ...dependency, path: path.join("../nsh", dependency.path) };
  }
  for (const [from, to] of Object.entries(config.resolve.alias)) {
    if (to === "../ui/src") config.resolve.alias[from] = "./ui/src";
    if (to.startsWith("./.nsh/")) config.resolve.alias[from] = path.join("../nsh", to);
  }
  writeFileSync(path.join(appDir, "nsh.json"), `${JSON.stringify(config, null, 2)}\n`);
  mkdirSync(path.join(appDir, ".nsh/rust"), { recursive: true });
  copyFileSync(path.join(packageDir, "nsh-rust.lock"), path.join(appDir, ".nsh/rust/Cargo.lock"));
}

interface ReplaySettings {
  out: string;
  fixtures: string;
  scrolls: number;
  step: number;
}

function launch(args: readonly string[], env: Record<string, string>, log: string, onLine?: (line: string) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(path.join(nshHome, "nsh-0.9.0/bin/nsh"), args, { cwd: appDir, env });
    let output = "";
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let partial = "";
    const take = (chunk: Buffer) => {
      const text = chunk.toString("utf8");
      output += text;
      if (!onLine) return;
      const lines = (partial + text).split("\n");
      partial = lines.pop() ?? "";
      for (const line of lines) onLine(line);
    };
    child.stdout.on("data", (chunk: Buffer) => { stdout.push(chunk); take(chunk); });
    child.stderr.on("data", (chunk: Buffer) => { stderr.push(chunk); take(chunk); });
    child.on("error", reject);
    child.on("close", (code) => {
      try {
        writeFileSync(`${log}.stdout.log`, Buffer.concat(stdout));
        writeFileSync(`${log}.stderr.log`, Buffer.concat(stderr));
        if (existsSync(lcovPath)) copyFileSync(lcovPath, `${log}.lcov.info`);
      } catch (error) {
        reject(error);
        return;
      }
      if (code === 0) resolve(output);
      else reject(new Error(`nsh ${args.join(" ")} exited ${code}:\n${output.slice(-4000)}`));
    });
  });
}

async function runReplay(entry: string, settings: ReplaySettings, mode: "opened" | "full", flag: "--coverage" | "--trace", connected?: ConnectedProof) {
  const env = {
    ...keptEnv(),
    NSH_HOME: path.join(nshHome, "home"),
    CARGO_BUILD_BUILD_DIR: process.env.CARGO_BUILD_BUILD_DIR ?? path.join(nshHome, "target"),
    CARGO_TARGET_DIR: path.join(appDir, ".nsh/target"),
  };
  const args = ["test", flag, testFile];
  const launchWith = (params: StandParams | null, onLine?: (line: string) => void) => {
    const specifier = path.relative(path.dirname(testFile), path.join(appDir, entry)).split(path.sep).join("/");
    const assertions = connected ? path.relative(path.dirname(testFile), path.join(appDir, connected.assertions)).split(path.sep).join("/").replace(/\.tsx?$/, "") : "";
    const steps = readFileSync(path.join(import.meta.dir, "replay.steps.tsx"), "utf8")
      .replace("__CONNECTED_IMPORT__", () => connected ? `import { assertConnectedTransitions, waitForConnectedSeeds } from "${assertions}";` : "")
      .replace("__ENTRY__", () => specifier)
      .replace("__FIXTURES__", () => settings.fixtures)
      .replace("__MODE__", () => mode)
      .replace("__SCROLLS__", () => String(settings.scrolls))
      .replace("__STEP__", () => String(settings.step))
      .replace("__PARAMS__", () => JSON.stringify(params ?? {}).replaceAll("\\", "\\\\").replaceAll("'", "\\'"))
      .replace("__WAIT_SEEDS__", () => connected ? "await waitForConnectedSeeds(app);" : "")
      .replace("__ASSERT_TRANSITIONS__", () => connected ? "await assertConnectedTransitions(app);" : "");
    mkdirSync(path.dirname(testFile), { recursive: true });
    writeFileSync(testFile, steps);
    rmSync(lcovPath, { force: true });
    const label = flag === "--coverage" ? mode : connected ? "trace" : "baseline-trace";
    return launch(args, env, path.join(settings.out, label), onLine).finally(() => rmSync(testFile, { force: true }));
  };
  if (!connected) return launchWith(null);
  const pass: ProofPass = flag === "--trace" ? "trace" : mode;
  let runs = 0;
  const output = await connected.around(pass, (params, onLine) => {
    runs += 1;
    if (runs > 1) return Promise.reject(new Error(`the ${pass} pass ran the replay twice; each pass runs once on its own seed`));
    const parsed = StandParamsSchema.safeParse(params);
    if (!parsed.success) return Promise.reject(new Error(`the ${pass} pass got stand parameters that are not { server, project, permissionSession, permissionID }: ${parsed.error.message}`));
    return launchWith(parsed.data, onLine);
  });
  if (runs !== 1) throw new Error(`the ${pass} pass ran the replay ${runs} times; each pass runs once on its own seed`);
  return output;
}

export async function assertHotModulesIdle(options: HotIdleOptions): Promise<HotIdleReport> {
  const out = path.resolve(options.out ?? path.join(packageDir, ".nsh/hot-idle", path.basename(options.entry).replace(/\.\w+$/, "")));
  const settings: ReplaySettings = {
    out,
    fixtures: path.resolve(options.fixtures ?? defaultFixtures()),
    scrolls: options.scrolls ?? 60,
    step: options.step ?? 400,
  };
  const connected = options.connected;
  if (connected) {
    if (!existsSync(path.join(packageDir, connected.assertions))) throw new Error(`the connected assertions ${connected.assertions} do not exist`);
  }
  const maxStreamJsMs = options.maxStreamJsMs ?? 75;
  const maxStreamJsRatio = options.maxStreamJsRatio ?? 1.25;
  const maxCommitJsMs = options.maxCommitJsMs ?? 3;
  mkdirSync(out, { recursive: true });

  prepareHotIdleApp();
  try {
    const coverage = async (mode: "opened" | "full") => {
      await runReplay(options.entry, settings, mode, "--coverage", connected);
      if (!existsSync(lcovPath)) throw new Error(`nsh test --coverage (${mode}) wrote no ${lcovPath}`);
      return parseLcov(readFileSync(lcovPath, "utf8"));
    };
    const opened = await coverage("opened");
    const full = await coverage("full");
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
      const result = runOf(module);
      if (!result) {
        failures.push(`${module}: no coverage record (${coverageKey(module)}) in the full run; the proof cannot tell whether it ran`);
        return missing(module);
      }
      if (result.linesRunDuringStreamAndScroll.length > 0 || result.functionsRunDuringStreamAndScroll.length > 0) {
        failures.push(`${module}: ran while the reply streamed or the transcript scrolled (lines ${result.linesRunDuringStreamAndScroll.join(", ")}; functions ${result.functionsRunDuringStreamAndScroll.join(", ") || "none named"})`);
      }
      return result;
    });
    const activeDuringStream = (options.activeDuringStream ?? []).map((module) => {
      const result = runOf(module);
      if (!result) {
        failures.push(`${module}: no coverage record (${coverageKey(module)}) in the full run, so it never ran`);
        return missing(module);
      }
      if (result.linesRunDuringStreamAndScroll.length === 0) failures.push(`${module}: did not run while the reply streamed or the transcript scrolled`);
      return result;
    });
    const activeAtMount = (options.activeAtMount ?? []).filter((module) => {
      const counts = countsOf(opened, module);
      const ran = counts !== undefined && [...counts.lines.values()].some((count) => count > 0);
      if (!ran) failures.push(`${module}: did not run by the time the transcript was open`);
      return ran;
    });

    const timing = options.timing === false ? null : await (async () => {
      const trace = await runReplay(options.entry, settings, "full", "--trace", connected);
      writeFileSync(path.join(out, "full.trace.txt"), trace);
      const baselineTrace = options.entry === "App.tsx" && !connected ? trace : await runReplay("App.tsx", settings, "full", "--trace");
      writeFileSync(path.join(out, "baseline.trace.txt"), baselineTrace);
      const phases = parse(trace);
      const baseline = parse(baselineTrace);
      if (!phases.stream || !baseline.stream) throw new Error(`a trace has no stream phase; see ${out}`);
      const machine = proofMachine();
      const measured: TimingReport = {
        machine,
        absoluteBoundsEnforced: machine.reference,
        absoluteOverBudget: [],
        streamJsInCommitsMs: phases.stream.jsInCommitMs,
        baselineStreamJsInCommitsMs: baseline.stream.jsInCommitMs,
        streamJsPerCommitMaxMs: phases.stream.jsPerCommitMaxUs / 1000,
        baselineStreamJsPerCommitMaxMs: baseline.stream.jsPerCommitMaxUs / 1000,
        scrollJsInCommitsMs: +((phases["scroll-up"]?.jsInCommitMs ?? 0) + (phases["scroll-down"]?.jsInCommitMs ?? 0)).toFixed(1),
      };
      if (measured.streamJsInCommitsMs > maxStreamJsMs) measured.absoluteOverBudget.push(`stream JS in commits ${measured.streamJsInCommitsMs} ms per reply, over ${maxStreamJsMs} ms`);
      if (measured.streamJsPerCommitMaxMs > maxCommitJsMs) measured.absoluteOverBudget.push(`stream JS in one commit up to ${measured.streamJsPerCommitMaxMs} ms, over ${maxCommitJsMs} ms`);
      if (measured.absoluteBoundsEnforced) failures.push(...measured.absoluteOverBudget);
      const streamBound = +(measured.baselineStreamJsInCommitsMs * maxStreamJsRatio).toFixed(1);
      if (measured.streamJsInCommitsMs > streamBound) failures.push(`stream JS in commits ${measured.streamJsInCommitsMs} ms per reply, over ${streamBound} ms (${maxStreamJsRatio} x the plain App.tsx replay's ${measured.baselineStreamJsInCommitsMs} ms in this job)`);
      return measured;
    })();
    const report: HotIdleReport = {
      scope: timing ? "source attribution and timing" : "source attribution only",
      fixtures: settings.fixtures,
      out,
      modules,
      activeAtMount,
      activeDuringStream,
      timing,
    };
    writeFileSync(path.join(out, "report.json"), `${JSON.stringify({ ...report, failures }, null, 2)}\n`);
    if (failures.length > 0) throw new Error(`hot modules are not idle (${path.join(out, "report.json")}):\n${failures.join("\n")}`);
    return report;
  } finally {
    rmSync(appDir, { recursive: true, force: true });
  }
}
