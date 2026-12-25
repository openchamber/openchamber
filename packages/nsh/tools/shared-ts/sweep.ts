import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { type CaseRecord, type Comparison, UNSTABLE } from "./runner";

const args = process.argv.slice(2);
const option = (name: string, fallback?: string) => {
  const index = args.indexOf(`--${name}`);
  return index === -1 ? fallback : args[index + 1];
};
const here = import.meta.dir;
const packageDir = path.resolve(here, "../..");
const uiSource = path.resolve(packageDir, "../ui/src");
const casesDir = path.join(here, "cases");
const nshHome = process.env.OPENCHAMBER_NSH_HOME ?? path.join(homedir(), ".openchamber-nsh");
const out = path.resolve(option("out", path.join(nshHome, "shared-ts"))!);
const jobs = Number(option("jobs", "3"));
const hostInstall = option("install");
const installPath = hostInstall ? path.resolve(hostInstall) : null;
const recordEnv = { ...process.env };
if (installPath) recordEnv.SHARED_TS_HOST_INSTALL = installPath;
const modulesFile = option("modules");
if (!modulesFile) {
  console.error("usage: bun tools/shared-ts/sweep.ts --modules <tsv> [--out <dir>] [--jobs 3] [--write-registry]");
  process.exit(2);
}

interface Recorded {
  file: string;
  status: "graph" | "graph-only" | "load-error" | "ran" | "timeout";
  reason?: string;
  graph: string[];
  packages: string[];
  apis: Record<string, string[]>;
  aliased: boolean;
  cases?: CaseRecord[];
}

interface Exclusion {
  module: string | null;
  reason: string;
}
type Exclusions = Record<string, Record<string, Exclusion>>;
interface AppConfig {
  dependencies?: Record<string, { path: string }>;
  resolve: { alias: Record<string, string> };
}
// SAFETY: nsh.json is the app's config; its resolve.alias maps specifiers to paths relative to it.
const appConfig = JSON.parse(readFileSync(path.join(packageDir, "nsh.json"), "utf8")) as AppConfig;
const appDependencies = Object.fromEntries(Object.entries(appConfig.dependencies ?? {}).map(([name, dependency]) => [name, { ...dependency, path: path.resolve(packageDir, dependency.path) }]));
const nativeTimeoutMs = Number(option("native-timeout", "2700")) * 1000;
const appAliases = Object.fromEntries(Object.entries(appConfig.resolve.alias).map(([key, value]) => [key, path.resolve(packageDir, value)]));
// SAFETY: excluded-cases.json maps a test file to its excluded cases, each with the module it blames and why.
const exclusions = JSON.parse(readFileSync(path.join(here, "excluded-cases.json"), "utf8")) as Exclusions;

const walk = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)])) : []);
const written = new Map<string, string>();
for (const file of walk(casesDir).filter((f) => f.endsWith(".cases.js"))) {
  written.set(path.relative(casesDir, file).replace(/\.cases\.js$/, ".ts"), path.relative(uiSource, file));
}
const candidates = readFileSync(modulesFile, "utf8")
  .split("\n")
  .filter((line) => line.trim() && !line.startsWith("#"))
  .map((line) => {
    const [modulePath, tests = "none linked"] = line.split("\t");
    const module = modulePath.replace(/^packages\/ui\/src\//, "");
    const linked = tests === "none linked" ? [] : tests.split(";").map((t) => t.trim().replace(/^packages\/ui\/src\//, "")).filter((t) => t && existsSync(path.join(uiSource, t)));
    const own = written.get(module) ?? written.get(module.replace(/\.tsx?$/, ".ts"));
    return { module, linked: own ? [...linked, own] : linked, written: own };
  });

const testFiles = [...new Set(candidates.flatMap((c) => c.linked))].sort();
const slug = (file: string) => file.replace(/[^A-Za-z0-9]+/g, "_");
rmSync(out, { recursive: true, force: true });
mkdirSync(path.join(out, "bun"), { recursive: true });
mkdirSync(path.join(out, "app/t"), { recursive: true });

async function record(file: string, run: string, graph = false): Promise<Recorded> {
  const target = path.join(out, "bun", `${slug(file)}.${run}.json`);
  const child = Bun.spawn(["bun", path.join(here, "record.ts"), path.join(uiSource, file), target, ...(graph ? ["--graph"] : [])], { cwd: path.join(uiSource, ".."), stdout: "ignore", stderr: "pipe", env: recordEnv });
  const timer = setTimeout(() => child.kill(), 60_000);
  await child.exited;
  clearTimeout(timer);
  if (existsSync(target)) {
    // SAFETY: record.ts writes target as a Recorded before it exits.
    return JSON.parse(readFileSync(target, "utf8")) as Recorded;
  }
  return { file, status: "timeout", reason: `no record (exit ${child.exitCode}): ${(await new Response(child.stderr).text()).trim().split("\n").pop() ?? ""}`.slice(0, 300), graph: [], packages: [], apis: {}, aliased: false };
}

async function pool<T>(items: T[], work: (item: T) => Promise<void>, width = jobs) {
  let next = 0;
  await Promise.all(Array.from({ length: width }, async () => {
    while (next < items.length) await work(items[next++]);
  }));
}

const started = Date.now();
const moduleGraphs = new Map<string, Recorded>();
await pool(candidates, async ({ module }) => {
  moduleGraphs.set(module, await record(module, "graph", true));
});
const results = new Map<string, Recorded>();
await pool(testFiles, async (file) => {
  const first = await record(file, "a");
  if (first.status === "ran") {
    const second = await record(file, "b");
    for (const [i, c] of (first.cases ?? []).entries()) {
      const again = second.cases?.[i];
      if (!again || again.name !== c.name || again.status !== c.status) continue;
      c.values = c.values.map((value, j) => (value === again.values[j] ? value : UNSTABLE));
    }
    for (const c of first.cases ?? []) {
      const excluded = exclusions[file]?.[c.name];
      if (excluded) Object.assign(c, { status: "skip", error: `excluded: ${excluded.reason}` });
    }
  }
  results.set(file, { ...first, file });
});
const bunSeconds = (Date.now() - started) / 1000;

writeFileSync(
  path.join(out, "app/nsh.json"),
  `${JSON.stringify({ name: "SharedTs", id: "dev.openchamber.sharedts", version: "0.0.0", build: 1, nsh: "=0.9.0", dependencies: appDependencies, resolve: { alias: { ...appAliases, "bun:test": path.join(here, "bun-test.ts") } } }, null, 2)}\n`,
);
writeFileSync(path.join(out, "app/App.tsx"), 'import { View } from "nsh";\nexport default function App() {\n  return <View />;\n}\n');
const runnable = [...results.values()].filter((r) => r.status === "ran" && (r.cases ?? []).some((c) => c.status === "pass"));
for (const result of runnable) {
  const name = slug(result.file);
  writeFileSync(path.join(out, "app/t", `${name}.expected.json`), JSON.stringify(result.cases));
  writeFileSync(
    path.join(out, "app/t", `${name}.test.tsx`),
    [
      'import { test } from "nsh/test";',
      `import { compareRecords, run, type CaseRecord } from ${JSON.stringify(path.join(here, "runner.ts"))};`,
      `import expected from "./${name}.expected.json";`,
      ...(installPath ? [`import ${JSON.stringify(installPath)};`] : []),
      `import ${JSON.stringify(path.join(uiSource, result.file))};`,
      "",
      `test(${JSON.stringify(result.file)}, async () => {`,
      "  const comparison = compareRecords(expected as CaseRecord[], await run());",
      `  console.log("SHARED-TS " + JSON.stringify({ file: ${JSON.stringify(result.file)}, comparison }));`,
      '  if (comparison.mismatches.length > 0) throw new Error(`${comparison.mismatches.length} of ${comparison.compared} cases differ from Bun: ${comparison.mismatches[0].name}: ${comparison.mismatches[0].reason}`);',
      "});",
      "",
    ].join("\n"),
  );
}

const nshStarted = Date.now();
const nshBinary = path.join(nshHome, "nsh-0.9.0/bin", process.platform === "win32" ? "nsh.exe" : "nsh");
const nshEnv = { ...process.env, NSH_HOME: path.join(nshHome, "home") };

if (Object.keys(appDependencies).length > 0) {
  const patched = Bun.spawnSync(["sh", path.join(packageDir, "scripts/nsh-patches.sh")], { stdout: "pipe", stderr: "pipe" });
  if (patched.exitCode !== 0) {
    console.error(`scripts/nsh-patches.sh failed:\n${patched.stderr.toString()}`);
    process.exit(3);
  }
  mkdirSync(path.join(out, "app/.cargo"), { recursive: true });
  copyFileSync(path.join(packageDir, ".cargo/config.toml"), path.join(out, "app/.cargo/config.toml"));
  mkdirSync(path.join(out, "app/.nsh/rust"), { recursive: true });
  copyFileSync(path.join(packageDir, "nsh-rust.lock"), path.join(out, "app/.nsh/rust/Cargo.lock"));
}

const zodCopy = Bun.spawnSync(["sh", path.join(packageDir, "scripts/nsh-zod.sh")], { stdout: "pipe", stderr: "pipe" });
if (zodCopy.exitCode !== 0) {
  console.error(`scripts/nsh-zod.sh failed:\n${zodCopy.stderr.toString()}`);
  process.exit(3);
}

const localeCompareHooked = readFileSync(path.join(packageDir, "patches/nsh/series"), "utf8").split("\n").some((line) => ["../nsh-js-locale-compare-hook.patch", "nsh-js-locale-compare-hook.patch"].includes(line.trim()))
  && /^default\s*=\s*\[[^\]]*"locale-compare-hook"/m.test(readFileSync(path.join(packageDir, "ext/openchamber-native/Cargo.toml"), "utf8"));
if (installPath && "openchamber-native" in appDependencies) {
  const control = "t/native-control.test.tsx";
  writeFileSync(
    path.join(out, "app", control),
    [
      'import { test } from "nsh/test";',
      `import ${JSON.stringify(installPath)};`,
      'import { Data, Routes } from "openchamber-native";',
      "",
      'test("the host adapters reach the real openchamber-native", async () => {',
      '  const missing = [["Routes.request", typeof Routes.request], ["Routes.connectedBase", typeof Routes.connectedBase], ["Data.connect", typeof Data.connect]].filter(([, kind]) => kind !== "function").map(([name]) => name);',
      '  if (missing.length > 0) throw new Error(`openchamber-native lacks ${missing.join(", ")}`);',
      "  const base = await Routes.connectedBase();",
      ...(localeCompareHooked
        ? [
            '  const collation = ["a".localeCompare("B"), "file10".localeCompare("file2", undefined, { numeric: true }), "_x".localeCompare("Z"), "a".localeCompare("A", undefined, { sensitivity: "base" })];',
            '  console.log("SHARED-TS-COLLATION " + JSON.stringify(collation));',
            '  if (!(collation[0] < 0 && collation[1] > 0 && collation[2] < 0 && collation[3] === 0)) throw new Error(`localeCompare is not on the platform collator: ${JSON.stringify(collation)}`);',
          ]
        : []),
      '  console.log("SHARED-TS-NATIVE " + JSON.stringify({ base: base ?? null }));',
      "});",
      "",
    ].join("\n"),
  );
  const child = Bun.spawn([nshBinary, "test", control], { cwd: path.join(out, "app"), env: nshEnv, stdout: "pipe", stderr: "pipe" });
  const timer = setTimeout(() => child.kill(), nativeTimeoutMs);
  const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  await child.exited;
  clearTimeout(timer);
  writeFileSync(path.join(out, "native-control.log"), `${stdout}\n${stderr}`);
  if (child.exitCode !== 0 || !`${stdout}\n${stderr}`.includes("SHARED-TS-NATIVE ")) {
    const why = child.signalCode ? `did not finish in ${nativeTimeoutMs / 1000} s` : `exited ${child.exitCode}`;
    writeFileSync(path.join(out, "report.md"), `Native control failed (${why}): the generated app could not load the host adapters with the real openchamber-native, so no module verdicts were taken. See native-control.log.\n`);
    console.error(`native control failed (${why}); see ${path.join(out, "native-control.log")}`);
    process.exit(3);
  }
  console.log(`native control passed in ${((Date.now() - nshStarted) / 1000).toFixed(1)} s`);
}
const fileLogs: string[] = [];
await pool(runnable, async (result) => {
  const testFile = `t/${slug(result.file)}.test.tsx`;
  const child = Bun.spawn([nshBinary, "test", testFile], { cwd: path.join(out, "app"), env: nshEnv, stdout: "pipe", stderr: "pipe" });
  const timer = setTimeout(() => child.kill(), 60_000);
  const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  await child.exited;
  clearTimeout(timer);
  fileLogs.push(child.signalCode ? `\n✗ ${testFile} › hung\n    the file did not finish in 60 s (a throw while it loads hangs nsh test's runner)\n` : `${stdout}\n${stderr}`);
}, 1);
const nshSeconds = (Date.now() - nshStarted) / 1000;
const log = fileLogs.join("\n");
writeFileSync(path.join(out, "nsh.log"), log);

const quickjs = new Map<string, { comparison?: Comparison; error?: string }>();
const lines = log.split("\n");
for (const line of lines) {
  const at = line.indexOf("SHARED-TS ");
  if (at === -1) continue;
  // SAFETY: each generated test file logs its file and comparison as JSON after SHARED-TS.
  const parsed = JSON.parse(line.slice(at + "SHARED-TS ".length)) as { file: string; comparison: Comparison };
  quickjs.set(parsed.file, { comparison: parsed.comparison });
}
for (const [i, line] of lines.entries()) {
  const failed = /(?:✗|error) t\/(\S+?)\.test\.tsx/.exec(line);
  if (!failed) continue;
  const result = runnable.find((r) => slug(r.file) === failed[1]);
  if (result && !quickjs.has(result.file)) quickjs.set(result.file, { error: (lines[i + 1] ?? line).trim().slice(0, 300) });
}
for (const result of runnable) if (!quickjs.has(result.file)) quickjs.set(result.file, { error: "no result from nsh test (see nsh.log)" });

type Outcome = { ok: boolean; quickjs?: boolean; matched?: number; excluded?: number; reason: string };
const fileOutcome = (file: string): Outcome => {
  const bun = results.get(file)!;
  if (bun.status !== "ran") return { ok: false, reason: `${bun.status}: ${bun.reason}` };
  const cases = bun.cases ?? [];
  const bunFailed = cases.filter((c) => c.status === "fail");
  const excluded = cases.filter((c) => c.error?.startsWith("excluded: ")).length;
  const q = quickjs.get(file);
  if (!q) return { ok: false, reason: bunFailed.length ? `the runner cannot run it under Bun: ${bunFailed[0].error}` : "no passing case under Bun" };
  if (q.error) return { ok: false, quickjs: true, reason: `QuickJS: ${q.error}` };
  const c = q.comparison!;
  if (c.mismatches.length > 0) {
    const m = c.mismatches[0];
    return { ok: false, quickjs: true, reason: `QuickJS: ${c.mismatches.length} of ${c.compared} cases differ; ${m.name}: ${m.reason}${m.expected !== undefined ? ` (Bun ${m.expected.slice(0, 80)}, QuickJS ${m.actual?.slice(0, 80)})` : ""}` };
  }
  if (bunFailed.length > 0) return { ok: false, matched: c.matched, reason: `${bunFailed.length} of ${cases.length} cases cannot run under the runner: ${bunFailed[0].error}` };
  return { ok: true, matched: c.matched, excluded, reason: "" };
};

type Verdict = { module: string; verdict: "passed" | "failed" | "reclassified"; reason: string; tests: string[]; cases: number; excluded: number; aliased: boolean; written: boolean };
const blamed = new Map<string, string>();
for (const [file, cases] of Object.entries(exclusions)) {
  for (const [name, { module, reason }] of Object.entries(cases)) if (module) blamed.set(module, `${file} › ${name}: ${reason}`);
}
const MISSING_FEATURES: Array<[RegExp, RegExp]> = [
  [/ReferenceError: (\w+) is not defined/, /./],
  [/"base64url" encoding/, /base64url/],
  [/Invalid URL/, /\bURL\b|fetch\s*\(/],
  [/Function constructor is disabled/, /\bnew\s+Function\b|\bFunction\s*\(/],
];
const usesMissingFeature = (module: string, reason: string): boolean => {
  const feature = MISSING_FEATURES.find(([failure]) => failure.test(reason));
  if (!feature) return true;
  const source = existsSync(path.join(uiSource, module)) ? readFileSync(path.join(uiSource, module), "utf8") : "";
  const name = /ReferenceError: (\w+) is not defined/.exec(reason)?.[1];
  return name ? new RegExp(`\\b${name}\\b`).test(source) : feature[1].test(source);
};
const verdicts: Verdict[] = candidates.map(({ module, linked, written: own }) => {
  const graph = moduleGraphs.get(module)!;
  const base: Omit<Verdict, "verdict" | "reason"> = { module, tests: [], cases: 0, excluded: 0, aliased: graph.aliased, written: Boolean(own) };
  if (graph.status !== "graph-only") return { ...base, verdict: "reclassified", reason: `its own graph: ${graph.reason}` };
  if (graph.packages.length > 0) return { ...base, verdict: "reclassified", reason: `b: its graph imports ${graph.packages.join(", ")}` };
  const divergent = Object.entries(graph.apis);
  if (divergent.length > 0) {
    const [file, names] = divergent[0];
    return { ...base, verdict: "reclassified", reason: `b: ${file === module ? "it" : file} calls ${names.join(", ")}, which QuickJS answers differently or NSH's React shim does not run${blamed.has(module) ? ` (${blamed.get(module)})` : ""}` };
  }
  if (blamed.has(module)) return { ...base, verdict: "failed", reason: blamed.get(module)! };
  if (linked.length === 0) return { ...base, verdict: "reclassified", reason: "no test: needs cases from the source" };
  const covering = linked.filter((t) => t === own || (results.get(t)?.graph ?? []).includes(module));
  const evaluated = covering.map((t) => ({ t, ...fileOutcome(t) }));
  const ownTest = (t: string) => t === own || t.replace(/\.test\.[jt]sx?$/, "") === module.replace(/\.tsx?$/, "");
  const ownPasses = evaluated.some((e) => e.ok && ownTest(e.t));
  const quickjsFails = evaluated.filter((e) => !e.ok && e.quickjs);
  const blaming = quickjsFails.find((e) => ownTest(e.t) || !ownPasses || usesMissingFeature(module, e.reason));
  if (blaming) return { ...base, tests: covering, verdict: "failed", reason: `${blaming.t}: ${blaming.reason}` };
  const passing = evaluated.filter((e) => e.ok);
  if (passing.length > 0) {
    return { ...base, verdict: "passed", reason: "", tests: passing.map((e) => e.t), cases: passing.reduce((n, e) => n + (e.matched ?? 0), 0), excluded: passing.reduce((n, e) => n + (e.excluded ?? 0), 0) };
  }
  if (evaluated.length > 0) return { ...base, tests: covering, verdict: "reclassified", reason: `no runnable test: ${evaluated[0].t}: ${evaluated[0].reason}` };
  const first = linked.map((t) => results.get(t)).find(Boolean);
  return { ...base, verdict: "reclassified", reason: `no runnable test: the linked tests never load it${first ? ` (${first.file}: ${first.reason ?? first.status})` : ""}` };
});

const typesStarted = Date.now();
const probeDir = path.join(packageDir, `.nsh/shared-ts-probe-${process.pid}-${Date.now()}`);
const nshConfig = path.join(packageDir, ".nsh/tsconfig.json");
const nshTypeDir = path.join(packageDir, ".nsh/types");
const tsc = path.resolve(packageDir, "../../node_modules/.bin/tsc");
const passed = verdicts.filter((v) => v.verdict === "passed");
const typeErrors = new Map<string, string>();
const runtimeText = new Map<string, string>();
const stripTypes = new Map([
  ["ts", new Bun.Transpiler({ loader: "ts", trimUnusedImports: true })],
  ["tsx", new Bun.Transpiler({ loader: "tsx", trimUnusedImports: true })],
]);
const javascriptOf = (file: string): string => {
  const known = runtimeText.get(file);
  if (known !== undefined) return known;
  const source = existsSync(path.join(uiSource, file)) ? readFileSync(path.join(uiSource, file), "utf8") : "";
  let text = source;
  try {
    text = stripTypes.get(file.endsWith(".tsx") ? "tsx" : "ts")!.transformSync(source);
  } catch {
    text = source;
  }
  runtimeText.set(file, text);
  return text;
};
const RUNTIME_ERRORS = new Set(["TS2305", "TS2693", "TS2812", "TS7017"]);
const HOST_PROPERTY_ERRORS = new Set(["TS2339", "TS2551", "TS7017"]);
const HOST_RECEIVER = /(?:^|[^.\w$])(?:globalThis|window|self|document|location|navigator|history)(?:\??\.(?:window|self|document|location|navigator|history))*\??\.\s*$/;
const sourceLines = new Map<string, string[]>();
const hostPropertyMissing = (absolute: string, line: number, column: number, error: string): boolean => {
  if (!installPath || !HOST_PROPERTY_ERRORS.has(error.slice(0, error.indexOf(":")))) return false;
  if (!sourceLines.has(absolute)) sourceLines.set(absolute, existsSync(absolute) ? readFileSync(absolute, "utf8").split("\n") : []);
  const text = sourceLines.get(absolute)![line - 1] ?? "";
  const property = /Property '([\w$]+)' does not exist/.exec(error)?.[1] ?? /^[\w$]+/.exec(text.slice(column - 1))?.[0];
  if (!property) return false;
  if (text.slice(column - 1, column - 1 + property.length) !== property || !HOST_RECEIVER.test(text.slice(0, column - 1))) return false;
  const runtime = absolute.startsWith(uiSource) ? javascriptOf(path.relative(uiSource, absolute)) : readFileSync(absolute, "utf8");
  return new RegExp(`\\.\\s*${property.replace(/\$/g, "\\$")}(?![\\w$])`).test(runtime);
};
const usedAtRuntime = (file: string, error: string): boolean => {
  const code = error.slice(0, error.indexOf(":"));
  if (RUNTIME_ERRORS.has(code)) return true;
  const missing = /^TS(?:2304|2552|2584): Cannot find name '([\w$]+)'/.exec(error);
  return missing !== null && new RegExp(`(?<![.\\w$])${missing[1]}(?![\\w$])`).test(javascriptOf(file));
};
if (!existsSync(nshConfig) || !existsSync(tsc)) {
  console.error("the type phase needs .nsh/tsconfig.json (run ./scripts/nsh check once) and the repository's node_modules (bun install)");
  process.exit(1);
}
rmSync(probeDir, { recursive: true, force: true });
mkdirSync(probeDir, { recursive: true });
const hostPropertyControl = path.join(here, "controls/host-property.ts");
const APP_GLOBALS = ["types/desktop.d.ts", "types/runtime-surface.d.ts"];
writeFileSync(path.join(probeDir, "probe.ts"), passed.map((v, i) => `export * as m${i} from ${JSON.stringify(`@/${v.module.replace(/\.tsx?$/, "")}`)};\n`).join("") + (installPath ? `export * as hostPropertyControl from ${JSON.stringify(hostPropertyControl)};\n` : ""));
const nshTypes = ["globals", "assets", "tokens", "translations"].map((name) => path.join(nshTypeDir, "nsh", `${name}.d.ts`));
const probeConfig = JSON.stringify({
  extends: nshConfig,
  compilerOptions: {
    allowImportingTsExtensions: true,
    paths: {
      "nsh": [path.join(nshTypeDir, "nsh/index.d.ts")],
      "nsh/*": [path.join(nshTypeDir, "nsh/*.d.ts")],
      ...Object.fromEntries(Object.entries(appAliases).filter(([key]) => key.startsWith("@/")).map(([key, target]) => [key, [target]])),
      "@/*": [path.join(uiSource, "*")],
      "@ui/*": [path.join(uiSource, "*")],
      "*": [path.join(nshTypeDir, "*.d.ts")],
    },
  },
  include: [],
  files: [...nshTypes, ...(installPath ? [installPath, ...APP_GLOBALS.map((file) => path.join(uiSource, file))] : []), "./probe.ts"],
});
writeFileSync(path.join(probeDir, "tsconfig.json"), probeConfig);
const typeCheck = Bun.spawnSync([tsc, "-p", path.join(probeDir, "tsconfig.json")], { cwd: packageDir, stdout: "pipe", stderr: "pipe" });
const diagnostics = typeCheck.stdout.toString().split("\n").filter((line) => /^(.+?)\(\d+,\d+\): error TS\d+: /.test(line));
if (typeCheck.exitCode !== 0 && diagnostics.length === 0) {
  rmSync(probeDir, { recursive: true, force: true });
  console.error(`the type phase failed without file diagnostics (tsc exit ${typeCheck.exitCode}); no verdicts written:\n${typeCheck.stdout.toString()}${typeCheck.stderr.toString()}`.slice(0, 4000));
  process.exit(1);
}
const controlFindings = new Set<string>();
for (const line of diagnostics) {
  const error = /^(.+?)\((\d+),(\d+)\): error (TS\d+: .*)$/.exec(line);
  if (!error) continue;
  const absolute = path.resolve(packageDir, error[1]);
  const message = error[4];
  const hostProperty = hostPropertyMissing(absolute, Number(error[2]), Number(error[3]), message);
  if (absolute === hostPropertyControl) {
    if (hostProperty) controlFindings.add(/^[\w$]+/.exec((sourceLines.get(absolute)![Number(error[2]) - 1] ?? "").slice(Number(error[3]) - 1))?.[0] ?? "");
    continue;
  }
  const file = path.relative(uiSource, absolute);
  if (!typeErrors.has(file) && (hostProperty || usedAtRuntime(file, message))) typeErrors.set(file, message.slice(0, 160));
}
if (installPath && !(controlFindings.has("AudioContext") && controlFindings.has("noSuchMethod"))) {
  rmSync(probeDir, { recursive: true, force: true });
  writeFileSync(path.join(out, "report.md"), `Type-pass negative control failed: with the host install's declarations, window.AudioContext and window.noSuchMethod in ${path.relative(packageDir, hostPropertyControl)} must block, and ${controlFindings.size === 0 ? "neither did" : `only ${[...controlFindings].join(", ")} did`}. No verdicts taken.\n`);
  console.error("type-pass negative control failed; no verdicts written");
  process.exit(3);
}
rmSync(probeDir, { recursive: true, force: true });
const hostReplaced = new Set(Object.keys(appConfig.resolve.alias).filter((key) => key.startsWith("@/")).map((key) => key.slice(2)));
const replacedByHost = (file: string) => hostReplaced.has(file.replace(/\.tsx?$/, ""));
for (const v of passed) {
  const runtimeFiles = [v.module, ...moduleGraphs.get(v.module)!.graph].filter((file) => !replacedByHost(file));
  const blocking = runtimeFiles.find((file) => typeErrors.has(file));
  if (!blocking) continue;
  const where = blocking === v.module ? "it uses" : `its runtime graph reaches ${blocking}, which uses`;
  Object.assign(v, { verdict: "reclassified", reason: `runs the same in QuickJS (${v.cases} cases), but ${where} what only a browser has (no-DOM type check: ${typeErrors.get(blocking)})` });
}
rmSync(probeDir, { recursive: true, force: true });
const typesSeconds = (Date.now() - typesStarted) / 1000;

const report = {
  bunSeconds,
  nshSeconds,
  typesSeconds,
  typeErrorFiles: Object.fromEntries(typeErrors),
  testFiles: testFiles.length,
  runnable: runnable.length,
  files: [...results.values()].map((r) => ({ file: r.file, status: r.status, cases: r.cases?.length ?? 0, ...fileOutcome(r.file) })),
  modules: verdicts,
};
writeFileSync(path.join(out, "report.json"), `${JSON.stringify(report, null, 1)}\n`);
const count = (v: Verdict["verdict"]) => verdicts.filter((x) => x.verdict === v).length;
const summary = `${verdicts.length} modules: ${count("passed")} passed, ${count("failed")} failed, ${count("reclassified")} reclassified. ${testFiles.length} test files, ${runnable.length} ran in QuickJS. Bun ${bunSeconds.toFixed(1)} s, nsh test ${nshSeconds.toFixed(1)} s, types ${typesSeconds.toFixed(1)} s.`;
writeFileSync(
  path.join(out, "report.md"),
  [
    summary,
    "",
    "| Module | Verdict | Cases | `@/` | Reason |",
    "|---|---|---:|---|---|",
    ...verdicts.map((v) => `| \`${v.module}\` | ${v.verdict} | ${v.cases}${v.excluded ? ` (+${v.excluded} excluded)` : ""} | ${v.aliased ? "yes" : ""} | ${v.reason.replace(/\|/g, "\\|").replace(/\n/g, " ")} |`),
    "",
  ].join("\n"),
);
console.log(`${summary}\n${out}/report.md`);

if (args.includes("--write-registry")) {
  const registryPath = path.join(packageDir, "shared-modules.json");
  // SAFETY: shared-modules.json holds the known, hot and modules maps this block writes back.
  const previous = JSON.parse(readFileSync(registryPath, "utf8")) as { known: Record<string, string>; hot: Record<string, string>; modules: Record<string, { tests: string[]; cases: number }> };
  const modules = { ...previous.modules };
  for (const v of verdicts) {
    if (v.verdict === "passed") modules[v.module] = { tests: v.tests, cases: v.cases };
    else delete modules[v.module];
  }
  const sorted = Object.fromEntries(Object.entries(modules).sort(([a], [b]) => (a < b ? -1 : 1)));
  writeFileSync(registryPath, `${JSON.stringify({ known: previous.known, hot: previous.hot, modules: sorted }, null, 2)}\n`);
}
