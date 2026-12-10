import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const category = (what) => {
  if (/reaches the hot module/.test(what)) return "blocked";
  if (/ref=|^attribute on|onKeyDown handler|onKeyDown on an input|other than Enter|reads the DOM event|DOM global|^<[a-z][\w-]*> has no NSH|memo;|forwardRef|^spread props|no function component|no exported function component|^the icon reads props|inside an icon/.test(what)) return "structural";
  if (/a React module|not in shared-modules|^imports the package|^imports types from/.test(what)) return "blocked";
  if (/has no NSH mapping yet|does not export|has no prop|takes none|cannot read the props|not a TooltipTrigger|spread props on a mapped|^Icon|useI18n\(\) used beyond|without named imports/.test(what)) return "mapping";
  return "small";
};


const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const dList = option("--modules", null);
const out = option("--out", null);
if (!dList || !out) {
  console.error("usage: node tools/ui-codemod/blockers.mjs --modules <file: one packages/ui/src path per line> --out <ranking.tsv>");
  process.exit(2);
}
const workdir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const classD = new Set(readFileSync(dList, "utf8").split("\n").filter(Boolean));

const run = (modules) => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "ui-blockers-")), "run.json");
  execFileSync("node", ["tools/ui-codemod/codemod.mjs", ...modules, "--report", file], { cwd: workdir, stdio: ["ignore", "ignore", "inherit"], maxBuffer: 1 << 26 });
  return JSON.parse(readFileSync(file, "utf8"));
};

const blockerOf = (what) => {
  let match = /a React module \(([^)]+)\)/.exec(what);
  if (match) return { key: match[1], kind: "component" };
  match = /\(([^)]+)\), which is not in shared-modules/.exec(what);
  if (match) return { key: match[1], kind: "ts" };
  match = /^imports the package (\S+)/.exec(what);
  if (match) return { key: match[1], kind: "package" };
  return null;
};

const uiSource = `${workdir}/../ui/src`;
const shared = JSON.parse(readFileSync(`${workdir}/shared-modules.json`, "utf8"));
const nshAliases = JSON.parse(readFileSync(`${workdir}/nsh.json`, "utf8")).resolve.alias;
const hostPorts = Object.entries(nshAliases).filter(([from, to]) => from.startsWith("@/") && to.startsWith("./src/")).map(([from]) => from.slice(2));
const allowedPackages = new Set([
  ...Object.keys(nshAliases).filter((from) => !from.startsWith("@/")).map((from) => from.replace(/\$$/, "")),
  ...Object.keys(JSON.parse(readFileSync(`${workdir}/tools/shared-ts/packages.json`, "utf8")).packages ?? JSON.parse(readFileSync(`${workdir}/tools/shared-ts/packages.json`, "utf8"))),
]);
const proven = new Set([...Object.keys(shared.modules), ...Object.keys(shared.known), ...hostPorts.flatMap((key) => [`${key}.ts`, `${key}.tsx`])]);
const tsBlockers = (key) => {
  let text;
  try { text = readFileSync(`${uiSource}/${key}`, "utf8"); } catch { return ["(unreadable)"]; }
  const out = new Set();
  for (const match of text.matchAll(/^import\s+(?!type\b)[^'"]*from\s+['"]([^'"]+)['"]/gm)) {
    const specifier = match[1];
    if (specifier.startsWith("@/")) {
      const base = specifier.slice(2);
      const found = [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((candidate) => { try { readFileSync(`${uiSource}/${candidate}`); return true; } catch { return false; } });
      if (found && !proven.has(found)) out.add(found);
    } else if (specifier.startsWith(".")) {
      const dir = key.split("/").slice(0, -1).join("/");
      const parts = `${dir}/${specifier}`.split("/");
      const stack = [];
      for (const part of parts) { if (part === "..") stack.pop(); else if (part !== ".") stack.push(part); }
      const base = stack.join("/");
      const found = [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((candidate) => { try { readFileSync(`${uiSource}/${candidate}`); return true; } catch { return false; } });
      if (found && !proven.has(found)) out.add(found);
    } else if (specifier !== "react" && !allowedPackages.has(specifier) && !allowedPackages.has(specifier.split("/").slice(0, specifier.startsWith("@") ? 2 : 1).join("/"))) out.add(specifier);
  }
  return [...out];
};

const modules = new Map();
let pending = [...classD];
while (pending.length > 0) {
  for (const entry of run(pending)) {
    const errors = entry.issues.filter((issue) => issue.level === "error");
    const blockers = new Map();
    for (const issue of errors) {
      const blocker = blockerOf(issue.what);
      if (blocker) blockers.set(blocker.key, blocker.kind);
    }
    const kinds = new Set(errors.map((issue) => category(issue.what)));
    const own = entry.status === "exists" ? "ported" : kinds.has("structural") ? "structural" : kinds.size === 0 ? "clean" : [...kinds].every((kind) => kind === "small" || kind === "blocked") ? "small-edit" : "mapping";
    modules.set(entry.module, { blockers, own, ported: entry.status === "exists" });
  }
  pending = [];
  for (const { blockers } of modules.values()) for (const [key, kind] of blockers) if (kind === "component" && !modules.has(key) && !pending.includes(key)) pending.push(key);
}

const blockerKinds = new Map();
for (const { blockers } of modules.values()) for (const [key, kind] of blockers) blockerKinds.set(key, kind);

const unlockedBy = (start) => {
  const done = new Set([start]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const [module, info] of modules) {
      if (done.has(module) || info.ported || info.blockers.size === 0) continue;
      if ([...info.blockers.keys()].every((key) => done.has(key) || modules.get(key)?.ported)) {
        done.add(module);
        grew = true;
      }
    }
  }
  done.delete(start);
  return [...done].filter((module) => classD.has(module));
};

const rows = [];
for (const [key, kind] of blockerKinds) {
  const direct = [...modules].filter(([module, info]) => classD.has(module) && info.blockers.has(key)).length;
  const transitive = new Set();
  const stack = [key];
  while (stack.length > 0) {
    const current = stack.pop();
    for (const [module, info] of modules) if (info.blockers.has(current) && !transitive.has(module)) {
      transitive.add(module);
      stack.push(module);
    }
  }
  const unlocked = unlockedBy(key);
  const codemodReady = unlocked.filter((module) => modules.get(module).own === "clean" || modules.get(module).own === "small-edit").length;
  const self = modules.get(key);
  const verdict = kind === "package" ? "npm package: replace or shim" : kind === "ts" ? "shared-ts: prove with tools/shared-ts/sweep.ts" : !self ? "not read" : self.own === "clean" || self.own === "small-edit" ? "codemod, small edits" : self.own === "mapping" ? "codemod once mapped APIs line up" : "hand port";
  const ownBlockers = self ? [...self.blockers.keys()].join(" ") : kind === "ts" ? tsBlockers(key).join(" ") : "";
  rows.push({ key, kind, direct, transitive: [...transitive].filter((module) => classD.has(module)).length, unlocked: unlocked.length, codemodReady, verdict, ownBlockers });
}
rows.sort((a, b) => b.transitive - a.transitive || b.direct - a.direct);
const header = ["blocker", "kind", "blocks_directly", "blocks_transitively", "unlocks_with_cascade", "unlocked_codemod_ready", "how", "own_blockers"];
writeFileSync(out, `${[header.join("\t"), ...rows.map((row) => [row.key, row.kind, row.direct, row.transitive, row.unlocked, row.codemodReady, row.verdict, row.ownBlockers || "-"].join("\t"))].join("\n")}\n`);
const buckets = { clean: 0, "small-edit": 0, mapping: 0, blocked: 0, structural: 0, ported: 0 };
for (const module of classD) {
  const info = modules.get(module);
  if (!info) continue;
  if (info.ported) buckets.ported += 1;
  else if (info.own === "structural") buckets.structural += 1;
  else if (info.blockers.size > 0) buckets.blocked += 1;
  else buckets[info.own] += 1;
}
console.log(`${rows.length} blockers over ${modules.size} modules (${classD.size} listed)`);
console.log(JSON.stringify(buckets));
