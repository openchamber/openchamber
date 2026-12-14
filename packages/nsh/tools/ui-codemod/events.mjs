import { source, SyntaxKind, walk } from "./parse.mjs";
import { convertJsx, isJsx, rewrite } from "./jsx.mjs";

const MODIFIER_KEYS = new Map([["shiftKey", "modifiers.shift"], ["metaKey", "modifiers.platform"], ["ctrlKey", "modifiers.control"], ["altKey", "modifiers.alt"]]);
const EVENT_MEMBERS = {
  onClick: new Map([...MODIFIER_KEYS, ["detail", "clickCount"], ["stopPropagation", null], ["preventDefault", null]]),
  onKeyDown: new Map([...MODIFIER_KEYS, ["key", "key"], ["code", "code"], ["repeat", "repeat"], ["preventDefault", null]]),
};

function eventUses(fn, parameter) {
  const uses = [];
  let other = false;
  walk(fn.body, (node) => {
    if (node.kind !== SyntaxKind.Identifier || node.text !== parameter) return undefined;
    const parent = node.parent;
    if (parent?.kind === SyntaxKind.PropertyAccessExpression && parent.expression === node) uses.push(parent);
    else other = true;
    return undefined;
  });
  return { uses, other };
}

export function rewriteHandler(name, expression, context, nshKind) {
  const allowed = EVENT_MEMBERS[name] ?? new Map();
  const fn = expression.kind === SyntaxKind.ArrowFunction || expression.kind === SyntaxKind.FunctionExpression ? expression : null;
  if (!fn) {
    if (expression.kind === SyntaxKind.Identifier) {
      const declared = context.handlers?.get(expression.text);
      if (declared) {
        const { uses, other } = eventUses(declared.fn, declared.parameter);
        const bad = uses.map((use) => use.name.text).filter((member) => !allowed.has(member) || allowed.get(member) === null || allowed.get(member) !== member);
        if (other || bad.length > 0) context.issues.push({ level: "error", what: `${name}={${expression.text}}: the handler reads the DOM event (${[...new Set(bad)].join(", ") || "passes it on"}); NSH events differ` });
      }
    }
    return null;
  }
  const parameter = fn.parameters[0];
  if (!parameter) return null;
  if (parameter.name.kind !== SyntaxKind.Identifier) {
    context.issues.push({ level: "error", what: `${name} handler destructures the DOM event; NSH events differ` });
    return null;
  }
  const { uses, other } = eventUses(fn, parameter.name.text);
  const bad = [...new Set(uses.map((use) => use.name.text).filter((member) => !allowed.has(member)))];
  if (other || bad.length > 0) {
    context.issues.push({ level: "error", what: `${name} handler reads the DOM event (${bad.join(", ") || "passes it on"}); NSH events differ` });
    return null;
  }
  if (nshKind === "input" && name === "onKeyDown") {
    context.issues.push({ level: "error", what: "onKeyDown on an input: a focused NSH input reports no key events; use onSubmit or keymap.bind" });
    return null;
  }
  const replace = (child) => {
    if (child.kind === SyntaxKind.ExpressionStatement && droppedCall(child.expression, parameter.name.text, allowed)) return "";
    if (droppedCall(child, parameter.name.text, allowed)) return "undefined";
    if (child.kind === SyntaxKind.PropertyAccessExpression && child.expression.kind === SyntaxKind.Identifier && child.expression.text === parameter.name.text) {
      const mapped = allowed.get(child.name.text);
      return mapped ? `${parameter.name.text}.${mapped}` : null;
    }
    if (isJsx(child)) return convertJsx(child, context, false);
    return null;
  };
  if (fn.kind === SyntaxKind.FunctionExpression) return `{${rewrite(fn, context, replace)}}`;
  const body = droppedCall(fn.body, parameter.name.text, allowed) ? "undefined" : rewrite(fn.body, context, replace);
  const stillUsed = uses.some((use) => allowed.get(use.name.text) !== null);
  const isAsync = (fn.modifiers ?? []).some((modifier) => modifier.kind === SyntaxKind.AsyncKeyword) ? "async " : "";
  return `{${isAsync}(${stillUsed ? parameter.name.text : ""}) => ${body}}`;
}

function droppedCall(node, parameter, allowed) {
  return node.kind === SyntaxKind.CallExpression && node.expression.kind === SyntaxKind.PropertyAccessExpression && node.expression.expression.kind === SyntaxKind.Identifier && node.expression.expression.text === parameter && allowed.has(node.expression.name.text) && allowed.get(node.expression.name.text) === null;
}

export function adaptHandler(kind, name, expression, context) {
  const fn = expression.kind === SyntaxKind.ArrowFunction || expression.kind === SyntaxKind.FunctionExpression ? expression : null;
  const parameter = fn?.parameters[0]?.name;
  if (!fn || !parameter || parameter.kind !== SyntaxKind.Identifier) {
    context.issues.push({ level: "error", what: `${name}={${source(context.text, expression).slice(0, 60)}}: adapt the handler to NSH's ${kind === "value" ? "onChange(value)" : "onSubmit"} by hand` });
    return null;
  }
  const event = parameter.text;
  const reads = [];
  let loose = false;
  walk(fn.body, (node) => {
    if (node.kind !== SyntaxKind.Identifier || node.text !== event) return undefined;
    const chain = [];
    let at = node;
    while (at.parent?.kind === SyntaxKind.PropertyAccessExpression && at.parent.expression === at) {
      chain.push(at.parent.name.text);
      at = at.parent;
      if (kind === "value" && chain.length === 2 && chain[1] === "value") break;
    }
    if (chain.length === 0) loose = true;
    reads.push({ chain: chain.join("."), node: at });
    return undefined;
  });
  if (kind === "value") {
    if (loose || reads.some((read) => read.chain !== "target.value" && read.chain !== "currentTarget.value")) {
      context.issues.push({ level: "error", what: `${name} handler reads more of the DOM event than its value; NSH's onChange gives the value only` });
      return null;
    }
    const taken = new Set();
    walk(fn.body, (node) => {
      if (node.kind === SyntaxKind.Identifier) taken.add(node.text);
      return undefined;
    });
    const argument = ["value", "nextValue", "inputValue", "typedValue"].find((candidate) => !taken.has(candidate)) ?? "nshInputValue";
    const body = rewrite(fn.body, context, (child) => (reads.some((read) => read.node === child) ? argument : isJsx(child) ? convertJsx(child, context, false) : null));
    return `{(${argument}) => ${body}}`;
  }
  const allowed = new Set(["key", "preventDefault", "shiftKey", "nativeEvent.isComposing"]);
  const keys = [];
  walk(fn.body, (node) => {
    if (node.kind === SyntaxKind.StringLiteral && node.parent?.kind === SyntaxKind.BinaryExpression) keys.push(node.text);
    return undefined;
  });
  if (loose || reads.some((read) => !allowed.has(read.chain)) || keys.some((key) => key !== "Enter") || !keys.includes("Enter")) {
    context.issues.push({ level: "error", what: `${name} handler handles keys other than Enter (${[...new Set(keys)].join(", ") || "none"}); a focused NSH input reports Enter only, as onSubmit` });
    return null;
  }
  const body = rewrite(fn.body, context, (child) => {
    if (child.kind === SyntaxKind.ExpressionStatement && child.expression.kind === SyntaxKind.CallExpression && reads.some((read) => read.node === child.expression.expression && read.chain === "preventDefault")) return "";
    const read = reads.find((candidate) => candidate.node === child);
    if (read?.chain === "key") return '"Enter"';
    if (read?.chain === "shiftKey" || read?.chain === "nativeEvent.isComposing") return "false";
    return isJsx(child) ? convertJsx(child, context, false) : null;
  });
  return `{() => ${body}}`;
}
