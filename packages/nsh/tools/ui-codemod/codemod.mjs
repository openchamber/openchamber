import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ClassTranslator } from "./classes.mjs";
import { convertModule, findComponents } from "./component.mjs";
import { convertIconComponent } from "./svg.mjs";
import { deriveRegistry, loadUnits, writeRegistry } from "./units.mjs";
import { parseFiles, SyntaxKind } from "./parse.mjs";
import { behaviorTest, harnessFixture, planStates, referenceFixture, register, snapshotTest, stateParts, statesFile } from "./scaffold.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const packageDir = path.resolve(here, "../..");
const uiSource = path.resolve(packageDir, "../ui/src");

const args = process.argv.slice(2);
const write = args.includes("--write");
const reportAt = args.indexOf("--report");
const reportFile = reportAt === -1 ? null : args[reportAt + 1];
const modules = args.filter((arg, index) => !arg.startsWith("--") && (reportAt === -1 || index !== reportAt + 1)).map((arg) => arg.replace(/^packages\/ui\/src\//, ""));
if (modules.length === 0) {
  console.error("usage: node tools/ui-codemod/codemod.mjs <module under packages/ui/src>... [--write] [--report <file.json>]");
  process.exit(2);
}

const unitOf = (module) => path.basename(module).replace(/\.tsx?$/, "").replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/([A-Z])([A-Z][a-z])/g, "$1-$2").toLowerCase();
const registryFile = JSON.parse(readFileSync(path.join(packageDir, "shared-modules.json"), "utf8"));
const iconNamesFile = path.join(packageDir, "src/ui/icons/names.json");
const iconNames = new Set(JSON.parse(readFileSync(iconNamesFile, "utf8")));
const hotReached = new Map();
const TYPE_ONLY = /^\s*(?:import|export)\s+type\s+(?:\{[^}]*\}|\*(?:\s+as\s+[\w$]+)?|[\w$]+)\s*from\s*["'][^"']+["'];?/gm;
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*)["']([^"']+)["']/g;
const hotAllowancesFile = path.join(packageDir, "hot-allowances.json");
const viaStores = new Set(existsSync(hotAllowancesFile) ? JSON.parse(readFileSync(hotAllowancesFile, "utf8")).allowances.filter((allowance) => allowance.via).map((allowance) => allowance.via) : []);
function firstHot(key, trail = new Set()) {
  if (key in registryFile.hot) return key;
  if (viaStores.has(key)) return null;
  if (hotReached.has(key)) return hotReached.get(key);
  if (trail.has(key)) return null;
  trail.add(key);
  let found = null;
  const file = path.join(uiSource, key);
  const text = existsSync(file) ? readFileSync(file, "utf8").replace(TYPE_ONLY, "") : "";
  for (const [, specifier] of text.matchAll(SPECIFIER)) {
    const base = specifier.startsWith("@/") ? path.join(uiSource, specifier.slice(2)) : specifier.startsWith(".") ? path.resolve(path.dirname(file), specifier) : null;
    const next = base ? [`${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")].find((candidate) => existsSync(candidate)) : null;
    if (!next) continue;
    found = firstHot(path.relative(uiSource, next), trail);
    if (found) break;
  }
  if (found || trail.size === 1) hotReached.set(key, found);
  return found;
}
const { units, files: unitFiles, propAdapters } = loadUnits();
const nshAliases = JSON.parse(readFileSync(path.join(packageDir, "nsh.json"), "utf8")).resolve.alias;
const hostPorts = new Map(Object.entries(nshAliases).filter(([from, to]) => from.startsWith("@/") && to.startsWith("./src/")).map(([from, to]) => [from.slice(2), to.slice(2)]));
const aliasedPackages = new Set(Object.entries(nshAliases).filter(([from, to]) => !from.startsWith("@") && to.startsWith("./src/")).map(([from]) => from.replace(/\$$/, "")));
const refConsumers = new Set((process.env.UI_CODEMOD_REF_CONSUMERS ?? "").split(",").filter(Boolean));
for (const unit of units.values()) for (const [name, value] of unit.values) if (value instanceof Object && value.refConsumer) refConsumers.add(name);
const options = {
  refConsumers,
  aliasedPackages,
  propAdapters,
  hostPorts,
  hot: (key) => firstHot(key),
  units,
  unitFiles,
  uiSource,
  classes: new ClassTranslator(packageDir),
  registry: new Set(Object.keys(registryFile.modules)),
  known: new Set(Object.keys(registryFile.known)),
  iconNames,
};

const parsed = parseFiles(modules.map((module) => path.join(uiSource, module)));
const results = [];
for (const module of modules) {
  const file = path.join(uiSource, module);
  const unit = unitOf(module);
  const entry = parsed.get(path.resolve(file));
  if (!entry) {
    results.push({ module, unit, status: "cannot", issues: [{ level: "error", what: "the file did not parse" }] });
    continue;
  }
  const registered = options.units.get(module);
  if (registered && registered.exports.size > 0 && registered.module !== `src/ui/${unit}.tsx`) {
    results.push({ module, unit, status: "exists", issues: [{ level: "note", what: `ported as ${registered.module} (ui-units.json)` }] });
    continue;
  }
  const elsewhere = [`src/ui/${unit}.ts`, `src/ui/${unit}/${unit}.tsx`, `src/ui/${unit}/${unit}.ts`, `src/ui/${unit}/index.tsx`, `src/ui/${unit}/index.ts`].find((candidate) => existsSync(path.join(packageDir, candidate)));
  if (elsewhere) {
    results.push({ module, unit, status: "exists", issues: [{ level: "note", what: `${elsewhere} exists already; --force never overwrites a unit the codemod did not write as src/ui/${unit}.tsx` }] });
    continue;
  }
  if (!args.includes("--force") && existsSync(path.join(packageDir, "src/ui", `${unit}.tsx`))) {
    results.push({ module, unit, status: "exists", issues: [{ level: "note", what: `src/ui/${unit}.tsx exists already` }] });
    continue;
  }
  const found = findComponents(entry.sourceFile, entry.text, []);
  const icon = found.length === 1 ? convertIconComponent(found[0], entry, unit) : null;
  if (icon) {
    const status = icon.issues.some((issue) => issue.level === "error") ? "partial" : "translated";
    results.push({ module, unit, component: found[0].name, kind: "icon", status, issues: icon.issues });
    if (!write) continue;
    const parts = stateParts(unit, [{ name: found[0].name, plan: { base: {}, variants: [], handlers: [], dataTypes: [] } }]);
    const files = new Map([
      [`src/ui/${unit}.tsx`, icon.code],
      [`src/ui/svg/${unit}.svg`, icon.asset],
      [`src/ui/${unit}.states.ts`, statesFile(parts)],
      [`harness/fixtures/${unit}.tsx`, harnessFixture(unit, parts)],
      [`reference/react/fixtures/${unit}.tsx`, referenceFixture(unit, parts, module.replace(/\.tsx?$/, ""))],
      [`tests/ui/${unit}.test.tsx`, behaviorTest(unit, parts)],
      [`snapshots/ui/${unit}.snapshot.test.tsx`, snapshotTest(unit)],
    ]);
    for (const [relative, content] of files) {
      const target = path.join(packageDir, relative);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
    register(packageDir, unit, found[0].name);
    continue;
  }
  const converted = convertModule(entry, options);
  const issues = [...converted.issues];
  const component = converted.exportedComponents[0];
  if (!component) {
    results.push({ module, unit, status: "cannot", issues: [...issues, { level: "error", what: "no exported function component" }] });
    continue;
  }
  const aliases = new Map();
  for (const statement of entry.sourceFile.statements) {
    if (statement.kind !== SyntaxKind.TypeAliasDeclaration) continue;
    const value = entry.text.slice(statement.type.pos, statement.type.end).trim();
    if (/^('[^']*'|"[^"]*")(\s*\|\s*('[^']*'|"[^"]*"))*$/.test(value)) aliases.set(statement.name.text, value);
  }
  const parts = stateParts(unit, converted.exportedComponents.map((exported) => ({ name: exported.name, plan: planStates(exported.members ?? [], issues, aliases) })));
  const errors = issues.filter((issue) => issue.level === "error");
  const status = errors.length === 0 ? "translated" : "partial";
  results.push({ module, unit, component: component.name, hookMode: component.hookMode, status, issues });
  if (!write) continue;
  const modulePath = module.replace(/\.tsx?$/, "");
  const files = new Map([
    [`src/ui/${unit}.tsx`, converted.code],
    [`src/ui/${unit}.states.ts`, statesFile(parts)],
    [`harness/fixtures/${unit}.tsx`, harnessFixture(unit, parts, converted.fragmentRoot)],
    [`reference/react/fixtures/${unit}.tsx`, referenceFixture(unit, parts, modulePath, converted.fragmentRoot)],
    [`tests/ui/${unit}.test.tsx`, behaviorTest(unit, parts)],
    [`snapshots/ui/${unit}.snapshot.test.tsx`, snapshotTest(unit)],
  ]);
  for (const [relative, content] of files) {
    const target = path.join(packageDir, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  register(packageDir, unit, component.name);
  for (const name of converted.needs.icons) iconNames.add(name);
}

if (write) writeRegistry(deriveRegistry());
if (write) {
  writeFileSync(iconNamesFile, `${JSON.stringify([...iconNames].sort(), null, 2)}\n`);
  execFileSync(process.execPath, [path.join(packageDir, "tools/icons.mjs")], { cwd: packageDir, stdio: "ignore" });
}
if (reportFile) writeFileSync(reportFile, `${JSON.stringify(results, null, 1)}\n`);
for (const result of results) {
  const errors = result.issues.filter((issue) => issue.level === "error");
  console.log(`${result.status.padEnd(10)} ${result.unit}${result.hookMode ? " (hooks)" : ""}`);
  for (const issue of result.issues) console.log(`    ${issue.level === "error" ? "✗" : "·"} ${issue.what}`);
  if (errors.length === 0 && result.status === "translated") continue;
}
const count = (status) => results.filter((result) => result.status === status).length;
console.log(`\n${results.length} modules: ${count("translated")} translated, ${count("partial")} partial (see ✗), ${count("cannot")} cannot, ${count("exists")} already ported`);
