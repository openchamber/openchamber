import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

const ui = resolve(import.meta.dir, "../../../ui");
const repo = resolve(ui, "../..");
const [classesPath, outPath, ...rest] = process.argv.slice(2);
if (!classesPath || !outPath) throw new Error("usage: bun tools/hooks/differential.ts <classes.tsv> <out.tsv> [--verdicts hand,judgement] [--parallel 4]");
const flag = (name: string, fallback: string) => {
  const at = rest.indexOf(name);
  return at === -1 ? fallback : rest[at + 1];
};
const verdicts = new Set(flag("--verdicts", "hand,judgement").split(","));
const parallel = Number(flag("--parallel", "4"));

const modules = readFileSync(classesPath, "utf8")
  .trim()
  .split("\n")
  .slice(1)
  .map((line) => line.split("\t"))
  .filter((row) => verdicts.has(row[1]));

const testsOf = (source: string): string[] => {
  const file = resolve(repo, source);
  const dir = dirname(file);
  const stem = basename(file).replace(/\.(ts|tsx)$/, "");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.startsWith(`${stem}.`) && /\.test\.(ts|tsx)$/.test(name))
    .map((name) => join(dir, name));
};

type Run = { code: number; pass: number; fail: number; ms: number; tail: string };

async function runOnce(file: string, layer: boolean): Promise<Run> {
  const args = ["test", "--preload", "./src/test/preload.ts", ...(layer ? ["--preload", "../nsh/tools/hooks/bun-preload.ts"] : []), file];
  const started = performance.now();
  const child = Bun.spawn(["bun", ...args], { cwd: ui, stdout: "pipe", stderr: "pipe", env: { ...process.env, NO_COLOR: "1" } });
  const timer = setTimeout(() => child.kill(), 120_000);
  const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  const code = await child.exited;
  clearTimeout(timer);
  const text = `${out}\n${err}`;
  const count = (word: string) => Number(new RegExp(`(\\d+) ${word}`).exec(text)?.[1] ?? 0);
  const failures = text
    .split("\n")
    .filter((line) => /^\(fail\)|error:|Error:/.test(line.trim()))
    .slice(0, 3)
    .join(" | ")
    .replace(/\t/g, " ")
    .slice(0, 400);
  return { code, pass: count("pass"), fail: count("fail"), ms: Math.round(performance.now() - started), tail: failures };
}

const jobs = modules.flatMap((row) => testsOf(row[0]).map((test) => ({ module: row[0], verdict: row[1], why: row[2], test })));
const results: string[] = [];
let next = 0;
async function worker() {
  while (next < jobs.length) {
    const job = jobs[next++];
    const react = await runOnce(job.test, false);
    const layer = await runOnce(job.test, true);
    results.push(
      [job.module, job.verdict, job.why, job.test.slice(repo.length + 1), react.code, react.pass, react.fail, layer.code, layer.pass, layer.fail, react.ms, layer.ms, layer.code === 0 ? "" : layer.tail].join("\t"),
    );
    process.stdout.write(`${results.length}/${jobs.length} ${react.code === 0 ? "react ok" : "react FAIL"} ${layer.code === 0 ? "layer ok" : "layer FAIL"} ${job.test.slice(ui.length + 1)}\n`);
  }
}
await Promise.all(Array.from({ length: parallel }, worker));
results.sort();
writeFileSync(outPath, ["module\tverdict\twhy\ttest\treact_exit\treact_pass\treact_fail\tlayer_exit\tlayer_pass\tlayer_fail\treact_ms\tlayer_ms\tlayer_failure", ...results].join("\n") + "\n");
const both = results.map((line) => line.split("\t"));
const reactOk = both.filter((row) => row[4] === "0");
const layerOk = reactOk.filter((row) => row[7] === "0");
console.log(JSON.stringify({ files: both.length, reactPasses: reactOk.length, layerPassesOfThose: layerOk.length }));
