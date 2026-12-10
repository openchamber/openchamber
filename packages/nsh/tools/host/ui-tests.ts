import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";

const nsh = resolve(import.meta.dir, "../..");
const repo = resolve(nsh, "../..");
const ui = resolve(repo, "packages/ui");
const genDir = resolve(nsh, "tests/host/ui-gen");

const [mode, listPath, outDir, tsvPath] = process.argv.slice(2);
if (!mode || !listPath) throw new Error("usage: ui-tests.ts bun|gen|nsh|diff <list> [out-dir] [out.tsv]");
const files = readFileSync(listPath, "utf8").split("\n").map((line) => line.trim()).filter(Boolean);
const slug = (file: string) => file.replace(/^packages\/ui\/src\//, "").replace(/\.(test|spec)\.(ts|tsx)$/, "").replace(/[^A-Za-z0-9]+/g, "-");

type Case = { name: string; status: "pass" | "fail" | "skip"; message: string; file: string };

function parseJunit(path: string): Case[] | null {
  if (!existsSync(path)) return null;
  return parseJunitText(readFileSync(path, "utf8"));
}

function parseJunitText(xml: string): Case[] {
  const cases: Case[] = [];
  const decode = (text: string) => text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#10;/g, "\n").replace(/&amp;/g, "&");
  for (const match of xml.matchAll(/<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g)) {
    const attrs = match[1];
    const name = decode(/\bname="([^"]*)"/.exec(attrs)?.[1] ?? "");
    const classname = decode(/\bclassname="([^"]*)"/.exec(attrs)?.[1] ?? "");
    const body = match[3] ?? "";
    const failure = /<(failure|error)\b([^>]*)>([\s\S]*?)<\/\1>|<(failure|error)\b([^>]*)\/>/.exec(body);
    const skipped = /<skipped\b/.test(body);
    const message = failure ? decode(/message="([^"]*)"/.exec(failure[2] ?? failure[5] ?? "")?.[1] ?? failure[3] ?? "") : "";
    cases.push({ name: normalizeName(classname, name), status: failure ? "fail" : skipped ? "skip" : "pass", message: message.replace(/\s+/g, " ").slice(0, 300), file: classname });
  }
  return cases;
}

function normalizeName(classname: string, name: string): string {
  const parts = [classname, name].join(" › ").split(/\s+›\s+/).map((part) => part.trim()).filter(Boolean);
  return parts.filter((part) => !/\.(test|spec)\.(ts|tsx|js)$/.test(part)).slice(-2).join(" › ");
}

async function runEach(commands: Array<{ file: string; cmd: string[]; cwd: string; junit: string; log: string }>, jobs: number) {
  let next = 0;
  const worker = async () => {
    while (next < commands.length) {
      const job = commands[next++];
      const started = performance.now();
      const proc = Bun.spawn(job.cmd, { cwd: job.cwd, stdout: "pipe", stderr: "pipe", env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" } });
      const timer = setTimeout(() => proc.kill(), 120_000);
      const [stdout, stderr] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
      await proc.exited;
      clearTimeout(timer);
      writeFileSync(job.log, `exit ${proc.exitCode} in ${Math.round(performance.now() - started)} ms\n${stdout}\n${stderr}`);
      console.log(`${proc.exitCode === 0 ? "ok  " : "FAIL"} ${Math.round(performance.now() - started)} ms ${job.file}`);
    }
  };
  await Promise.all(Array.from({ length: jobs }, worker));
}

if (mode === "bun") {
  if (!outDir) throw new Error("out-dir");
  mkdirSync(resolve(outDir, "bun"), { recursive: true });
  await runEach(
    files.map((file) => ({
      file,
      cwd: ui,
      cmd: ["bun", "test", "--conditions=openchamber-source", "--reporter=junit", `--reporter-outfile=${resolve(outDir, "bun", slug(file) + ".xml")}`, resolve(repo, file)],
      junit: resolve(outDir, "bun", slug(file) + ".xml"),
      log: resolve(outDir, "bun", slug(file) + ".log"),
    })),
    Number(process.env.JOBS ?? 1),
  );
} else if (mode === "gen") {
  rmSync(genDir, { recursive: true, force: true });
  mkdirSync(genDir, { recursive: true });
  for (const file of files) {
    const specifier = "@/" + relative(resolve(ui, "src"), resolve(repo, file)).replace(/\.(ts|tsx|js)$/, "");
    writeFileSync(resolve(genDir, slug(file) + ".test.tsx"), `import "../../../src/host/install";\nimport "${specifier}";\n`);
  }
  console.log(`${files.length} wrappers in ${relative(nsh, genDir)}`);
} else if (mode === "nsh") {
  if (!outDir) throw new Error("out-dir");
  mkdirSync(resolve(outDir, "nsh"), { recursive: true });
  await runEach(
    files.map((file) => ({
      file,
      cwd: nsh,
      cmd: ["./scripts/nsh", "test", "--junit", resolve(outDir, "nsh", slug(file) + ".xml"), "-j", "1", `tests/host/ui-gen/${slug(file)}.test.tsx`],
      junit: resolve(outDir, "nsh", slug(file) + ".xml"),
      log: resolve(outDir, "nsh", slug(file) + ".log"),
    })),
    Number(process.env.JOBS ?? 1),
  );
} else if (mode === "diff") {
  if (!outDir || !tsvPath) throw new Error("out-dir and out.tsv");
  const rows = ["test_file\tverdict\tbun_pass\tbun_fail\tnsh_pass\tnsh_fail\tnsh_missing\tfirst_difference"];
  const totals: Record<string, number> = {};
  const whole = new Map<string, Case[]>();
  const wholePath = resolve(outDir, "all.xml");
  if (existsSync(wholePath)) {
    for (const c of parseJunitText(readFileSync(wholePath, "utf8"))) {
      const match = /^tests\/host\/ui-gen\/(.+)\.test\.tsx$/.exec(c.file);
      if (!match) continue;
      whole.set(match[1], [...(whole.get(match[1]) ?? []), c]);
    }
  }
  for (const file of files) {
    const bun = parseJunit(resolve(outDir, "bun", slug(file) + ".xml"));
    const quick = whole.size > 0 ? (whole.get(slug(file)) ?? null) : parseJunit(resolve(outDir, "nsh", slug(file) + ".xml"));
    const log = existsSync(resolve(outDir, "nsh", slug(file) + ".log")) ? readFileSync(resolve(outDir, "nsh", slug(file) + ".log"), "utf8") : "";
    let verdict: string;
    let first = "";
    const count = (cases: Case[] | null, status: Case["status"]) => cases?.filter((c) => c.status === status).length ?? 0;
    if (!bun || bun.length === 0) verdict = "bun-no-result";
    else if (!quick || quick.length === 0) {
      verdict = "nsh-load-error";
      first = (log.match(/(Error|error)[^\n]*/)?.[0] ?? log.split("\n").slice(1, 4).join(" ")).slice(0, 300);
    } else {
      const byName = new Map(quick.map((c) => [c.name, c]));
      const differences: string[] = [];
      let missing = 0;
      for (const c of bun) {
        const other = byName.get(c.name);
        if (!other) {
          missing += 1;
          if (differences.length === 0) differences.push(`missing: ${c.name}`);
        } else if (other.status !== c.status) differences.push(`${c.name}: bun ${c.status}, nsh ${other.status} ${other.message || c.message}`);
      }
      verdict = differences.length === 0 ? (count(bun, "fail") > 0 ? "same-with-bun-failures" : "same") : "differs";
      first = differences[0] ?? "";
      rows.push([file, verdict, count(bun, "pass"), count(bun, "fail"), count(quick, "pass"), count(quick, "fail"), missing, first.replace(/\t/g, " ")].join("\t"));
      totals[verdict] = (totals[verdict] ?? 0) + 1;
      continue;
    }
    rows.push([file, verdict, count(bun, "pass"), count(bun, "fail"), count(quick, "pass"), count(quick, "fail"), "", first.replace(/[\t\n]/g, " ")].join("\t"));
    totals[verdict] = (totals[verdict] ?? 0) + 1;
  }
  writeFileSync(tsvPath, rows.join("\n") + "\n");
  console.log(JSON.stringify(totals));
}
