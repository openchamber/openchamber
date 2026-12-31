// Collects request values from the old backend: the settings registry, literals
// beside a key in its source, and bodies its tests send.
import { Glob } from 'bun';
import path from 'node:path';
import ts from 'typescript';
import type { Json } from './model.ts';

export type Harvest = { keys: string[]; values: Record<string, Json[]>; files: number; literals: number };

export async function harvest(old: string, sources: string[], registry?: string): Promise<Harvest> {
  const found = new Map<string, Map<string, Json>>();
  let files = 0;
  let literals = 0;
  const add = (key: string, value: Json) => {
    if (!found.has(key)) found.set(key, new Map());
    found.get(key)?.set(JSON.stringify(value), value);
    literals += 1;
  };
  const consts = new Map<string, ts.Expression>();
  // A literal as plain data, or undefined when it depends on running code.
  const read = (node: ts.Node, depth = 0): Json | undefined => {
    if (depth > 8) return undefined;
    if (ts.isStringLiteralLike(node)) return node.text;
    if (ts.isNumericLiteral(node)) return Number(node.text);
    if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (node.kind === ts.SyntaxKind.NullKeyword) return null;
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken) { const v = read(node.operand, depth + 1); return typeof v === 'number' ? -v : undefined; }
    if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node)) return read(node.expression, depth + 1);
    if (ts.isArrayLiteralExpression(node)) { const items = node.elements.map((e) => read(e, depth + 1)); return items.some((v) => v === undefined) ? undefined : items as Json[]; }
    if (ts.isIdentifier(node)) { const target = consts.get(node.text); return target ? read(target, depth + 1) : undefined; }
    if (ts.isObjectLiteralExpression(node)) {
      const out: Record<string, Json> = {};
      for (const p of node.properties) {
        if (!ts.isPropertyAssignment(p) || ts.isComputedPropertyName(p.name)) return undefined;
        const v = read(p.initializer, depth + 1);
        if (v === undefined) return undefined;
        out[p.name.text] = v;
      }
      return out;
    }
    return undefined;
  };
  const inside = (node: ts.Node, out: Json[], names: string[]) => {
    if (ts.isStringLiteralLike(node) || ts.isNumericLiteral(node)) out.push(read(node) as Json);
    if (ts.isIdentifier(node)) {
      names.push(node.text);
      const target = consts.get(node.text);
      const list = target && ts.isNewExpression(target) ? target.arguments?.[0] : target;
      const v = list ? read(list) : undefined;
      if (Array.isArray(v)) out.push(...v);
      else if (typeof v === 'number' || typeof v === 'string') out.push(v);
    }
    ts.forEachChild(node, (child) => inside(child, out, names));
  };
  const keys = new Set<string>(registry ? Object.keys((await Bun.file(path.join(old, registry)).json()).fields) : []);
  for (const source of sources) for await (const file of new Glob('**/*.{ts,js}').scan({ cwd: path.join(old, source), absolute: true })) {
    if (file.endsWith('.d.ts')) continue;
    files += 1;
    const tree = ts.createSourceFile(file, await Bun.file(file).text(), ts.ScriptTarget.Latest, true);
    consts.clear();
    const collect = (node: ts.Node) => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) consts.set(node.name.text, node.initializer);
      ts.forEachChild(node, collect);
    };
    collect(tree);
    const visit = (node: ts.Node) => {
      if (ts.isPropertyAssignment(node) && !ts.isComputedPropertyName(node.name)) {
        const v = read(node.initializer);
        if (v !== undefined) add(node.name.text, v);
      }
      if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'candidate' && source === sources[0]) keys.add(node.name.text);
      // The whole statement: its condition names the accepted values.
      if (ts.isIfStatement(node) || ts.isVariableStatement(node) || ts.isExpressionStatement(node)) {
        // A whole test is one statement too, and names nothing.
        if (node.getWidth(tree) > 800) { ts.forEachChild(node, visit); return; }
        const values: Json[] = [];
        const names: string[] = [];
        inside(ts.isIfStatement(node) ? node.expression : node, values, names);
        const about = [...new Set([...names, ...values.filter((v): v is string => typeof v === 'string')])].filter((name) => keys.has(name));
        if (about.length > 0 && about.length <= 4) for (const key of about) for (const v of values) if (v !== key) add(key, v);
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
  }
  const values: Record<string, Json[]> = {};
  for (const [key, set] of found) values[key] = [...set.values()].filter((v) => JSON.stringify(v).length < 2000);
  return { keys: [...keys].sort(), values, files, literals };
}
