import { SyntaxKind, walk } from "./parse.mjs";

const METHODS = new Map([["focus", "focus"], ["blur", "blur"], ["scrollIntoView", "reveal"], ["select", "selectAll"], ["setSelectionRange", "setSelection"]]);
const SIZES = new Map([["clientWidth", "width"], ["offsetWidth", "width"], ["clientHeight", "height"], ["offsetHeight", "height"]]);
const RECT_SIZES = new Set(["width", "height"]);

const callee = (node) => (node.kind === SyntaxKind.Identifier ? node.text : node.kind === SyntaxKind.PropertyAccessExpression ? `${callee(node.expression)}.${node.name.text}` : "");

const isNullCheck = (node) => {
  const parent = node.parent;
  if (!parent) return false;
  if (parent.kind === SyntaxKind.IfStatement && parent.expression === node) return true;
  if (parent.kind === SyntaxKind.PrefixUnaryExpression) return true;
  if (parent.kind === SyntaxKind.ConditionalExpression && parent.condition === node) return true;
  if (parent.kind === SyntaxKind.BinaryExpression) {
    const operator = parent.operatorToken.kind;
    if (operator === SyntaxKind.AmpersandAmpersandToken && parent.left === node) return true;
    if (operator === SyntaxKind.BarBarToken && parent.left === node) return true;
    if ((operator === SyntaxKind.EqualsEqualsEqualsToken || operator === SyntaxKind.ExclamationEqualsEqualsToken || operator === SyntaxKind.EqualsEqualsToken || operator === SyntaxKind.ExclamationEqualsToken) && (parent.right.kind === SyntaxKind.NullKeyword || parent.left.kind === SyntaxKind.NullKeyword)) return true;
  }
  return false;
};

function classifyUse(node) {
  if (isNullCheck(node)) return { kind: "check" };
  const parent = node.parent;
  if (parent?.kind !== SyntaxKind.PropertyAccessExpression || parent.expression !== node) return null;
  const member = parent.name.text;
  if (METHODS.has(member) && parent.parent?.kind === SyntaxKind.CallExpression && parent.parent.expression === parent) return { kind: "method", member };
  if (SIZES.has(member)) return { kind: "size", member };
  if (member === "getBoundingClientRect" && parent.parent?.kind === SyntaxKind.CallExpression) {
    const rect = parent.parent.parent;
    if (rect?.kind === SyntaxKind.PropertyAccessExpression && rect.expression === parent.parent && RECT_SIZES.has(rect.name.text)) return { kind: "size", member: `getBoundingClientRect().${rect.name.text}` };
  }
  return null;
}

export function analyzeRefs(sourceFile, refNames, refConsumers = new Set()) {
  const result = new Map();
  const refObjects = new Set();
  walk(sourceFile, (node) => {
    if (node.kind === SyntaxKind.VariableDeclaration && node.name.kind === SyntaxKind.Identifier && node.initializer?.kind === SyntaxKind.CallExpression && /^(React\.)?(useRef|createRef)$/.test(callee(node.initializer.expression))) refObjects.add(node.name.text);
    return undefined;
  });
  for (const name of refNames) result.set(name, refObjects.has(name) ? { ok: true, size: false, aliases: new Set(), reasons: new Set() } : { ok: false, size: false, aliases: new Set(), reasons: new Set(["a callback or a ref from elsewhere"]) });
  walk(sourceFile, (node) => {
    if (node.kind !== SyntaxKind.Identifier || !result.has(node.text)) return undefined;
    const parent = node.parent;
    const info = result.get(node.text);
    if (parent?.kind === SyntaxKind.VariableDeclaration && parent.name === node) return undefined;
    if (parent?.kind === SyntaxKind.JsxExpression && parent.parent?.kind === SyntaxKind.JsxAttribute) return undefined;
    if (parent?.kind === SyntaxKind.CallExpression && parent.arguments.includes(node) && refConsumers.has(callee(parent.expression))) return undefined;
    if (parent?.kind !== SyntaxKind.PropertyAccessExpression || parent.expression !== node || parent.name.text !== "current") {
      info.ok = false;
      info.reasons.add(parent?.kind === SyntaxKind.CallExpression ? "passed to a function" : `used as ${SyntaxKind[parent?.kind]}`);
      return undefined;
    }
    const holder = parent.parent;
    if (holder?.kind === SyntaxKind.VariableDeclaration && holder.initializer === parent && holder.name.kind === SyntaxKind.Identifier) {
      info.aliases.add(holder.name.text);
      return undefined;
    }
    if (holder?.kind === SyntaxKind.BinaryExpression && holder.operatorToken.kind === SyntaxKind.EqualsToken && holder.left === parent) return undefined;
    const use = classifyUse(parent);
    if (!use) {
      info.ok = false;
      info.reasons.add(holder?.kind === SyntaxKind.PropertyAccessExpression ? `.${holder.name.text}` : SyntaxKind[holder?.kind]);
    } else if (use.kind === "size") info.size = true;
    return undefined;
  });
  for (const [, info] of result) {
    if (info.aliases.size === 0) continue;
    walk(sourceFile, (node) => {
      if (node.kind !== SyntaxKind.Identifier || !info.aliases.has(node.text)) return undefined;
      if (node.parent?.kind === SyntaxKind.VariableDeclaration && node.parent.name === node) return undefined;
      const use = classifyUse(node);
      if (!use) {
        info.ok = false;
        info.reasons.add(node.parent?.kind === SyntaxKind.PropertyAccessExpression ? `.${node.parent.name.text}` : SyntaxKind[node.parent?.kind]);
      } else if (use.kind === "size") info.size = true;
      return undefined;
    });
  }
  return result;
}

export function rewriteRefUses(code, name, info) {
  const layout = `${name}Layout`;
  const targets = [`${name}\\.current`, ...[...info.aliases].map((alias) => `\\b${alias}`)];
  let out = code;
  for (const target of targets) {
    out = out.replace(new RegExp(`(${target})(\\??)\\.scrollIntoView\\([^)]*\\)`, "g"), '$1$2.reveal({ vertical: "nearest" })');
    for (const [member, method] of METHODS) if (method !== "reveal") out = out.replace(new RegExp(`(${target})(\\??)\\.${member}\\(`, "g"), `$1$2.${method}(`);
    for (const [member, axis] of SIZES) out = out.replace(new RegExp(`${target}\\??\\.${member}\\b`, "g"), `(${layout}.current?.${axis} ?? 0)`);
    for (const axis of RECT_SIZES) out = out.replace(new RegExp(`${target}\\??\\.getBoundingClientRect\\(\\)\\.${axis}\\b`, "g"), `(${layout}.current?.${axis} ?? 0)`);
  }
  return out;
}

export function addLayoutRefs(code, names) {
  let out = code;
  for (const name of names) {
    out = out.replace(new RegExp(`(const ${name} = ((?:React\\.)?useRef)<[^;]*;)`), `$1\nconst ${name}Layout = $2<{ width: number; height: number } | null>(null);`);
  }
  return out;
}
