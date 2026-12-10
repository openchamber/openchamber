import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
  resolve: { alias: Record<string, string> };
}
// SAFETY: nsh.json is the app's config; its resolve.alias maps specifiers to paths relative to it.
const appConfig = JSON.parse(readFileSync(path.join(packageDir, "nsh.json"), "utf8")) as AppConfig;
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

async function pool<T>(items: T[], work: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: jobs }, async () => {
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
  `${JSON.stringify({ name: "SharedTs", id: "dev.openchamber.sharedts", version: "0.0.0", build: 1, nsh: "=0.9.0", resolve: { alias: { ...appAliases, "bun:test": path.join(here, "bun-test.ts") } } }, null, 2)}\n`,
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
const fileLogs: string[] = [];
await pool(runnable, async (result) => {
  const testFile = `t/${slug(result.file)}.test.tsx`;
  const child = Bun.spawn([nshBinary, "test", testFile], { cwd: path.join(out, "app"), env: nshEnv, stdout: "pipe", stderr: "pipe" });
  const timer = setTimeout(() => child.kill(), 60_000);
  const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  await child.exited;
  clearTimeout(timer);
  fileLogs.push(child.signalCode ? `\n✗ ${testFile} › hung\n    the file did not finish in 60 s (a throw while it loads hangs nsh test's runner)\n` : `${stdout}\n${stderr}`);
});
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
writeFileSync(path.join(probeDir, "probe.ts"), passed.map((v, i) => `export * as m${i} from ${JSON.stringify(`@/${v.module.replace(/\.tsx?$/, "")}`)};\n`).join(""));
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
  files: [...nshTypes, "./probe.ts"],
});
writeFileSync(path.join(probeDir, "tsconfig.json"), probeConfig);
const typeCheck = Bun.spawnSync([tsc, "-p", path.join(probeDir, "tsconfig.json")], { cwd: packageDir, stdout: "pipe", stderr: "pipe" });
const diagnostics = typeCheck.stdout.toString().split("\n").filter((line) => /^(.+?)\(\d+,\d+\): error TS\d+: /.test(line));
if (typeCheck.exitCode !== 0 && diagnostics.length === 0) {
  rmSync(probeDir, { recursive: true, force: true });
  console.error(`the type phase failed without file diagnostics (tsc exit ${typeCheck.exitCode}); no verdicts written:\n${typeCheck.stdout.toString()}${typeCheck.stderr.toString()}`.slice(0, 4000));
  process.exit(1);
}
for (const line of diagnostics) {
  const error = /^(.+?)\(\d+,\d+\): error (TS\d+: .*)$/.exec(line);
  if (!error) continue;
  const file = path.relative(uiSource, path.resolve(packageDir, error[1]));
  if (!typeErrors.has(file) && usedAtRuntime(file, error[2])) typeErrors.set(file, error[2].slice(0, 160));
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
  // SAFETY: shared-modules.json holds the known and hot maps this function writes back.
  const previous = JSON.parse(readFileSync(registryPath, "utf8")) as { known: Record<string, string>; hot: Record<string, string> };
  const modules: Record<string, { tests: string[]; cases: number }> = {};
  for (const v of verdicts.filter((x) => x.verdict === "passed").sort((a, b) => (a.module < b.module ? -1 : 1))) {
    modules[v.module] = { tests: v.tests, cases: v.cases };
  }
  writeFileSync(registryPath, `${JSON.stringify({ known: previous.known, hot: previous.hot, modules }, null, 2)}\n`);
}
