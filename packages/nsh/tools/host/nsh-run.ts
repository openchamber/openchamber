import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";

const nsh = resolve(import.meta.dir, "../..");
const repo = resolve(nsh, "../..");
const ui = resolve(repo, "packages/ui");
const genDir = resolve(nsh, "tests/host/ui-gen");
const STALL_MS = Number(process.env.STALL_MS ?? 90_000);
const JOBS = process.env.JOBS ?? "6";

const [listPath, outPath] = process.argv.slice(2);
if (!listPath || !outPath) throw new Error("usage: nsh-run.ts <list> <out.jsonl>");
if (existsSync(outPath + ".skip")) {
  console.log(`skipped: ${outPath}.skip exists`);
  process.exit(0);
}
const files = readFileSync(listPath, "utf8").split("\n").map((line) => line.trim()).filter(Boolean);
export const slug = (file: string) => file.replace(/^packages\/ui\/src\//, "").replace(/\.(test|spec)\.(ts|tsx|js)$/, "").replace(/[^A-Za-z0-9]+/g, "-");
const bySlug = new Map(files.map((file) => [slug(file), file]));
writeFileSync(outPath, "");

const record = (entry: Record<string, string>) => appendFileSync(outPath, JSON.stringify(entry) + "\n");

function writeWrappers(slugs: string[]) {
  rmSync(genDir, { recursive: true, force: true });
  mkdirSync(genDir, { recursive: true });
  writeFileSync(resolve(genDir, "App.tsx"), 'import "../../../App";\n');
  for (const name of slugs) {
    const file = bySlug.get(name)!;
    const specifier = "@/" + relative(resolve(ui, "src"), resolve(repo, file)).replace(/\.(ts|tsx|js)$/, "");
    writeFileSync(resolve(genDir, name + ".test.tsx"), `import "../../../src/host/install";\nimport "${specifier}";\n`);
  }
}

const RESULT = /^(✓|✗|×|○) tests\/host\/ui-gen\/([^ ]+)\.test\.tsx(?: › (.*?))?(?: \(\d+(?:\.\d+)?m?s\))?$/;
const LOAD = /^error tests\/host\/ui-gen\/([^ :]+)\.test\.tsx: (.*)$/;

function run(slugs: string[]): Promise<{ reported: Set<string>; stalled: boolean; afterLoadError: boolean; exitCode: number | null }> {
  writeWrappers(slugs);
  return new Promise((done, reject) => {
    const child = spawn("./scripts/nsh", ["test", "-j", JOBS, "tests/host/ui-gen"], { cwd: nsh, detached: true, env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" } });
    const reported = new Set<string>();
    let buffer = "";
    let last: { slug: string; name: string } | null = null;
    let stalled = false;
    let lastFile: string | null = null;
    let timer = setTimeout(stall, STALL_MS);
    function stall() {
      stalled = true;
      if (lastFile) record({ file: bySlug.get(lastFile)!, status: "maybe-incomplete", name: "", message: `may be cut short: the run stalled after its last result` });
      try {
        process.kill(-child.pid!, "SIGKILL");
      } catch {}
    }
    let quietMs = STALL_MS;
    const feed = (chunk: Buffer) => {
      clearTimeout(timer);
      timer = setTimeout(stall, quietMs);
      buffer += chunk.toString();
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const raw of lines) {
        const line = raw.replace(/\x1b\[[0-9;]*m/g, "");
        appendFileSync(outPath + ".log", line + "\n");
        const result = RESULT.exec(line);
        if (result) {
          const [, mark, name, test] = result;
          if (!bySlug.has(name)) continue;
          reported.add(name);
          lastFile = name;
          const status = mark === "✓" ? "pass" : mark === "○" ? "skip" : "fail";
          record({ file: bySlug.get(name)!, status, name: test ?? "", message: "" });
          last = status === "fail" ? { slug: name, name: test ?? "" } : null;
          continue;
        }
        const load = LOAD.exec(line);
        if (load && bySlug.has(load[1])) {
          reported.add(load[1]);
          record({ file: bySlug.get(load[1])!, status: "load-error", name: "", message: load[2].slice(0, 400) });
          quietMs = Math.min(STALL_MS, 15_000);
          last = null;
          continue;
        }
        if (last && /^\s+\S/.test(line)) {
          record({ file: bySlug.get(last.slug)!, status: "fail-detail", name: last.name, message: line.trim().slice(0, 300) });
          last = null;
        }
      }
    };
    child.stdout.on("data", feed);
    child.stderr.on("data", feed);
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("close", (exitCode) => {
      clearTimeout(timer);
      done({ reported, stalled, afterLoadError: quietMs < STALL_MS, exitCode });
    });
  });
}

let pending = [...bySlug.keys()].sort();
const started = Date.now();
try {
  while (pending.length > 0) {
    const { reported, stalled, afterLoadError, exitCode } = await run(pending);
    const left = pending.filter((name) => !reported.has(name));
    console.log(`${reported.size} reported, ${left.length} left${stalled ? ", stalled" : ""} after ${Math.round((Date.now() - started) / 1000)} s`);
    if (!stalled) {
      if (exitCode !== 0 && reported.size === 0) {
        throw new Error(`NSH exited (${exitCode}) before reporting any host tests; see ${outPath}.log`);
      }
      for (const name of left) record({ file: bySlug.get(name)!, status: "no-result", name: "", message: "" });
      break;
    }
    if (left.length === 0) break;
    if (afterLoadError && reported.size > 0) {
      pending = left;
      continue;
    }
    record({ file: bySlug.get(left[0])!, status: "hang", name: "", message: `no output for ${STALL_MS} ms` });
    pending = left.slice(1);
  }
} finally {
  rmSync(genDir, { recursive: true, force: true });
}
