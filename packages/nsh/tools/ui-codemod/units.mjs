import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseFiles, source, SyntaxKind } from "./parse.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
export const packageDir = path.resolve(here, "../..");
export const uiSource = path.resolve(packageDir, "../ui/src");
export const registryFile = path.join(packageDir, "ui-units.json");

export const unitOf = (module) => path.basename(module).replace(/\.tsx?$/, "").replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/([A-Z])([A-Z][a-z])/g, "$1-$2").toLowerCase();

const isExported = (statement) => (statement.modifiers ?? []).some((modifier) => modifier.kind === SyntaxKind.ExportKeyword);

function listFiles(dir, pattern, out = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name !== "node_modules" && name !== "__tests__") listFiles(full, pattern, out);
    } else if (pattern.test(name) && !/\.(test|spec|stories)\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}

export function exportedComponents(entry) {
  const names = new Set();
  for (const statement of entry.sourceFile.statements) {
    if (statement.kind === SyntaxKind.FunctionDeclaration && statement.name && isExported(statement)) names.add(statement.name.text);
    if (statement.kind === SyntaxKind.VariableStatement && isExported(statement)) for (const declaration of statement.declarationList.declarations) if (declaration.name?.text) names.add(declaration.name.text);
    if (statement.kind === SyntaxKind.ExportDeclaration && !statement.moduleSpecifier && statement.exportClause?.elements) for (const element of statement.exportClause.elements) names.add(element.name.text);
  }
  return [...names].filter((name) => /^[A-Z]/.test(name));
}

function nshCandidates(unit) {
  return [`src/ui/${unit}.tsx`, `src/ui/${unit}/${unit}.tsx`, `src/ui/${unit}/index.tsx`].filter((candidate) => existsSync(path.join(packageDir, candidate)));
}

function readRegistry() {
  return existsSync(registryFile) ? JSON.parse(readFileSync(registryFile, "utf8")) : { units: {} };
}

export function writeRegistry(registry) {
  const units = Object.fromEntries(Object.entries(registry.units).sort(([a], [b]) => a.localeCompare(b)));
  const props = readRegistry().props ?? {};
  writeFileSync(registryFile, `${JSON.stringify({ units, props }, null, 2)}\n`);
}

export function registerUnit(reactModule, nshModule, exports) {
  const registry = readRegistry();
  registry.units[reactModule] = { module: nshModule, exports: Object.fromEntries(exports.map((name) => [name, name])) };
  writeRegistry(registry);
}

export function deriveRegistry() {
  const reactFiles = listFiles(uiSource, /\.tsx$/);
  const byFlatName = new Map();
  for (const file of listFiles(path.join(packageDir, "src/ui"), /\.tsx$/)) {
    if (/\.states\.tsx?$/.test(file)) continue;
    const flat = path.basename(file, ".tsx").replace(/-/g, "").toLowerCase();
    byFlatName.set(flat, [...(byFlatName.get(flat) ?? []), path.relative(packageDir, file)]);
  }
  const pairs = [];
  for (const file of reactFiles) {
    const flat = path.basename(file, ".tsx").replace(/[-_]/g, "").toLowerCase();
    const candidates = [...new Set([...nshCandidates(unitOf(file)), ...(byFlatName.get(flat) ?? [])])];
    if (candidates.length > 0) pairs.push({ file, candidates });
  }
  const parsed = parseFiles([...pairs.map((pair) => pair.file), ...pairs.flatMap((pair) => pair.candidates.map((candidate) => path.join(packageDir, candidate)))]);
  const previous = readRegistry().units;
  const units = {};
  for (const [key, value] of Object.entries(previous)) {
    if (value.hand && (value.module === null || existsSync(path.join(packageDir, value.module)))) units[key] = value;
  }
  for (const { file, candidates } of pairs) {
    const key = path.relative(uiSource, file);
    if (units[key]?.hand) continue;
    const react = parsed.get(path.resolve(file));
    if (!react) continue;
    const reactNames = exportedComponents(react);
    for (const candidate of candidates) {
      const nsh = parsed.get(path.resolve(packageDir, candidate));
      if (!nsh) continue;
      const nshNames = new Set(exportedComponents(nsh));
      const shared = reactNames.filter((name) => nshNames.has(name));
      if (shared.length === 0) continue;
      units[key] = { module: candidate, exports: Object.fromEntries(shared.map((name) => [name, name])) };
      break;
    }
  }
  return { units };
}

function typeMembers(text, typeNode, entry, files, seen = new Set()) {
  if (!typeNode) return null;
  if (typeNode.kind === SyntaxKind.TypeLiteral) {
    const members = new Map();
    for (const member of typeNode.members) {
      if (!member.name) continue;
      members.set(member.name.text ?? source(text, member.name), { optional: Boolean(member.questionToken), type: member.type ? source(text, member.type) : "unknown", node: member.type, entry });
    }
    return members;
  }
  if (typeNode.kind === SyntaxKind.IntersectionType) {
    const members = new Map();
    for (const part of typeNode.types) {
      const partMembers = typeMembers(text, part, entry, files, seen);
      if (!partMembers) return null;
      for (const [name, member] of partMembers) members.set(name, member);
    }
    return members;
  }
  if (typeNode.kind === SyntaxKind.TypeReference && typeNode.typeName.kind === SyntaxKind.Identifier) {
    const declaration = findType(entry, typeNode.typeName.text, files);
    if (!declaration || seen.has(declaration.node)) return null;
    seen.add(declaration.node);
    if (declaration.node.kind === SyntaxKind.InterfaceDeclaration) {
      const members = new Map();
      for (const member of declaration.node.members) if (member.name) members.set(member.name.text, { optional: Boolean(member.questionToken), type: member.type ? source(declaration.entry.text, member.type) : "unknown", node: member.type, entry: declaration.entry });
      return members;
    }
    return typeMembers(declaration.entry.text, declaration.node.type, declaration.entry, files, seen);
  }
  return null;
}

function findType(entry, name, files) {
  for (const statement of entry.sourceFile.statements) {
    if ((statement.kind === SyntaxKind.TypeAliasDeclaration || statement.kind === SyntaxKind.InterfaceDeclaration) && statement.name.text === name) return { node: statement, entry };
  }
  for (const statement of entry.sourceFile.statements) {
    if (statement.kind !== SyntaxKind.ImportDeclaration || !statement.moduleSpecifier.text.startsWith(".")) continue;
    const bindings = statement.importClause?.namedBindings?.elements ?? [];
    if (!bindings.some((element) => element.name.text === name)) continue;
    const base = path.resolve(path.dirname(entry.file), statement.moduleSpecifier.text);
    const target = [`${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")].map((file) => files.get(file)).find(Boolean);
    if (target) return findType(target, name, files);
  }
  return null;
}

export function literalValues(member, files) {
  if (!member?.node) return null;
  const collect = (node, entry, seen) => {
    if (node.kind === SyntaxKind.LiteralType && node.literal.kind === SyntaxKind.StringLiteral) return [node.literal.text];
    if (node.kind === SyntaxKind.LiteralType || node.kind === SyntaxKind.UndefinedKeyword) return [];
    if (node.kind === SyntaxKind.UnionType) {
      const out = [];
      for (const part of node.types) {
        const values = collect(part, entry, seen);
        if (values === null) return null;
        out.push(...values);
      }
      return out;
    }
    if (node.kind === SyntaxKind.TypeReference && node.typeName.kind === SyntaxKind.Identifier) {
      const declaration = findType(entry, node.typeName.text, files);
      if (!declaration || declaration.node.kind !== SyntaxKind.TypeAliasDeclaration || seen.has(declaration.node)) return null;
      seen.add(declaration.node);
      return collect(declaration.node.type, declaration.entry, seen);
    }
    return null;
  };
  const values = collect(member.node, member.entry, new Set());
  return values && values.length > 0 ? new Set(values) : null;
}

function componentProps(entry, name, files) {
  for (const statement of entry.sourceFile.statements) {
    let fn = null;
    if (statement.kind === SyntaxKind.FunctionDeclaration && statement.name?.text === name) fn = statement;
    if (statement.kind === SyntaxKind.VariableStatement) {
      for (const declaration of statement.declarationList.declarations) {
        if (declaration.name?.text === name && declaration.initializer && (declaration.initializer.kind === SyntaxKind.ArrowFunction || declaration.initializer.kind === SyntaxKind.FunctionExpression)) fn = declaration.initializer;
      }
    }
    if (!fn) continue;
    const parameter = fn.parameters[0];
    if (!parameter) return new Map();
    return typeMembers(entry.text, parameter.type, entry, files);
  }
  return null;
}

export function loadUnits() {
  const registry = deriveRegistry();
  const nshFiles = [...listFiles(path.join(packageDir, "src/ui"), /\.tsx?$/), ...listFiles(path.join(packageDir, "src/lib"), /\.tsx?$/)];
  const files = parseFiles(nshFiles);
  const units = new Map();
  for (const [reactModule, value] of Object.entries(registry.units)) {
    const entry = value.module ? files.get(path.resolve(packageDir, value.module)) : { sourceFile: { statements: [] } };
    if (!entry) continue;
    const exports = new Map();
    for (const [reactName, target] of Object.entries(value.exports)) {
      if (target instanceof Object && target.part) exports.set(reactName, { part: target.part, rename: target.rename ?? {} });
      else if (target === null) exports.set(reactName, { name: null, props: new Map(), reason: value.reason ?? "NSH draws nothing for it" });
      else if (target instanceof Object) {
        const own = target.module ? files.get(path.resolve(packageDir, target.module)) : entry;
        exports.set(reactName, { name: target.name, module: target.module ?? value.module, props: own ? componentProps(own, target.name, files) : null, rename: target.rename ?? {} });
      }
      else exports.set(reactName, { name: target, props: componentProps(entry, target, files) });
    }
    units.set(reactModule, { module: value.module, exports, values: new Map(Object.entries(value.values ?? {})) });
  }
  const propAdapters = new Map(Object.entries(readRegistry().props ?? {}));
  return { units, files, propAdapters };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const derived = deriveRegistry();
  if (process.argv.includes("--check")) {
    const current = JSON.stringify(readRegistry());
    const next = JSON.stringify({ units: Object.fromEntries(Object.entries(derived.units).sort(([a], [b]) => a.localeCompare(b))), props: readRegistry().props ?? {} });
    if (current !== next) {
      console.error("ui-units.json is stale: run node tools/ui-codemod/units.mjs");
      process.exit(1);
    }
    console.log(`${Object.keys(derived.units).length} React modules map to NSH units`);
  } else {
    writeRegistry(derived);
    console.log(`${Object.keys(derived.units).length} React modules map to NSH units (ui-units.json)`);
  }
}
