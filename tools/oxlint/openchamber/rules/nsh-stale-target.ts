import { defineRule } from "@oxlint/plugins";
import type { ESTree, Scope, SourceCode } from "@oxlint/plugins";

type Node = ESTree.Node;
type FunctionNode = ESTree.ArrowFunctionExpression | ESTree.Function;

const COMPARISONS = new Set(["===", "!==", "==", "!="]);
/** Callbacks of these run at once, as part of the function around them. */
const RUN_AT_ONCE = new Set([
  "batch", "untracked", "map", "flatMap", "filter", "find", "findIndex", "findLast", "some", "every", "forEach", "reduce", "sort", "toSorted", "update",
]);
const PROMISE_CALLBACKS = new Set(["then", "catch", "finally"]);

const start = (node: Node) => node.range[0];
const end = (node: Node) => node.range[1];

function isFunction(node: Node | null | undefined): node is FunctionNode {
  return node?.type === "ArrowFunctionExpression" || node?.type === "FunctionExpression" || node?.type === "FunctionDeclaration";
}

function calledName(call: ESTree.CallExpression): string | null {
  if (call.callee.type === "Identifier") return call.callee.name;
  return call.callee.type === "MemberExpression" && !call.callee.computed && call.callee.property.type === "Identifier" ? call.callee.property.name : null;
}

function takesFunction(call: Node | null, fn: Node, names: (name: string) => boolean): boolean {
  if (call?.type !== "CallExpression" || !call.arguments.some((argument) => argument === fn)) return false;
  const name = calledName(call);
  return name !== null && names(name);
}

/** The function whose run performs `node`, looking through callbacks that run at once. */
function runner(node: Node): FunctionNode | null {
  for (let current = node.parent; current; current = current.parent) {
    if (isFunction(current) && (current.async || !takesFunction(current.parent, current, (name) => RUN_AT_ONCE.has(name)))) return current;
  }
  return null;
}

type Exit = "function" | "break" | "continue";

/** How a statement always ends the code after it, or null when it can go on. */
function exitOf(statement: Node | undefined): Exit | null {
  switch (statement?.type) {
    case "BlockStatement":
      return exitOf(statement.body.at(-1));
    case "IfStatement": {
      const exit = exitOf(statement.consequent);
      return exit === exitOf(statement.alternate ?? undefined) ? exit : null;
    }
    case "ReturnStatement":
    case "ThrowStatement":
      return "function";
    case "BreakStatement":
      return "break";
    case "ContinueStatement":
      return "continue";
    default:
      return null;
  }
}

/** Whether `loop` evaluates `read` again on every pass, unlike a list to iterate or a starting value. */
function repeats(loop: Node, read: Node): boolean {
  const holds = (part: Node | null) => part !== null && start(part) <= start(read) && end(read) <= end(part);
  switch (loop.type) {
    case "WhileStatement":
    case "DoWhileStatement":
      return true;
    case "ForOfStatement":
    case "ForInStatement":
      return !holds(loop.right);
    case "ForStatement":
      return !holds(loop.init);
    default:
      return false;
  }
}

function isLoop(node: Node): boolean {
  return ["WhileStatement", "DoWhileStatement", "ForStatement", "ForOfStatement", "ForInStatement"].includes(node.type);
}

/** Whether a run that has waited at `wait` can go on to `read` in the same function. */
function reaches(wait: Node, read: Node): boolean {
  let exit: Exit | null = null;
  let child = wait;
  const readAgain = (from: Node) => {
    for (let loop: Node | null = from; loop && !isFunction(loop); loop = loop.parent) {
      if (repeats(loop, read)) return true;
    }
    return false;
  };
  for (let current: Node | null = wait.parent; current && !isFunction(current); child = current, current = current.parent) {
    const common = start(current) <= start(read) && end(read) <= end(current);
    if (!common) {
      if (current.type === "BlockStatement") exit ??= exitOf(current.body.at(-1));
      else if (current.type === "SwitchCase") exit ??= exitOf(current.consequent.at(-1));
      else if (current.type === "ReturnStatement" || current.type === "ThrowStatement") exit = "function";
      else if (exit === "break" && (current.type === "SwitchStatement" || isLoop(current))) exit = null;
      else if (exit === "continue" && isLoop(current)) exit = null;
      continue;
    }
    if (current.type === "TryStatement" && child === current.block) return true;
    if (exit === "continue") return readAgain(current);
    if (exit) return false;
    if ((current.type === "IfStatement" || current.type === "ConditionalExpression") && child !== current.test) return readAgain(current);
    return end(wait) <= start(read) || readAgain(current);
  }
  return false;
}

function isCompared(node: Node): boolean {
  for (let current: Node | null = node; current; current = current.parent) {
    if (current.type === "BinaryExpression") return COMPARISONS.has(current.operator);
    if (isFunction(current) && !takesFunction(current.parent, current, (name) => name === "untracked")) return false;
    if (current.type.endsWith("Statement") || current.type === "VariableDeclaration") return false;
  }
  return false;
}

/** Whether the value only names what to call, guards a step or is compared with the value kept from the start. */
function isHarmless(read: Node, sourceCode: SourceCode, followed: ReadonlySet<Node> = new Set()): boolean {
  if (isCompared(read)) return true;
  let current = read;
  for (let parent = read.parent; parent; current = parent, parent = parent.parent) {
    switch (parent.type) {
      case "ParenthesizedExpression":
      case "ChainExpression":
      case "TSNonNullExpression":
      case "TSAsExpression":
      case "LogicalExpression":
        continue;
      case "MemberExpression":
        if (parent.object !== current) return false;
        continue;
      case "CallExpression":
      case "NewExpression":
        return parent.callee === current;
      case "UnaryExpression":
        return parent.operator === "!" || parent.operator === "typeof" || parent.operator === "void";
      case "IfStatement":
      case "ConditionalExpression":
      case "WhileStatement":
        return parent.test === current;
      case "VariableDeclarator": {
        if (followed.has(parent)) return true;
        const seen = new Set(followed).add(parent);
        const uses = sourceCode.getDeclaredVariables(parent).flatMap((variable) => variable.references).filter((reference) => reference.isRead());
        return uses.length > 0 && uses.every((reference) => isHarmless(reference.identifier, sourceCode, seen));
      }
      default:
        return false;
    }
  }
  return false;
}

function definitionOf(name: ESTree.IdentifierReference, sourceCode: SourceCode): { kind: string; node: Node } | null {
  let scope: Scope | null = sourceCode.getScope(name);
  while (scope) {
    const definition = scope.set.get(name.name)?.defs[0];
    if (definition) return { kind: definition.type, node: definition.node };
    scope = scope.upper;
  }
  return null;
}

/** The function a local name runs: `const x = () => …`, `const x = computed(() => …)` or `function x() {}`. */
function localFunction(node: Node): FunctionNode | null {
  if (node.type === "FunctionDeclaration") return node;
  if (node.type !== "VariableDeclarator" || !node.init) return null;
  if (isFunction(node.init)) return node.init;
  if (node.init.type !== "CallExpression" || calledName(node.init) !== "computed") return null;
  const [first] = node.init.arguments;
  return isFunction(first) ? first : null;
}

/** A function that only answers with a value, as opposed to a helper that acts. */
function isAccessor(fn: FunctionNode): boolean {
  if (fn.body?.type !== "BlockStatement" || fn.parent?.type === "CallExpression") return true;
  return fn.body.body.length === 1 && fn.body.body[0].type === "ReturnStatement";
}

/** `cleanup(() => …)`, or the function an effect returns. */
function isCleanup(fn: FunctionNode): boolean {
  if (takesFunction(fn.parent, fn, (name) => name === "cleanup")) return true;
  const returned = fn.parent?.type === "ReturnStatement" || (fn.parent?.type === "ArrowFunctionExpression" && fn.parent.body === fn);
  if (!returned) return false;
  const owner = runner(fn);
  return owner !== null && takesFunction(owner.parent, owner, (name) => name === "effect");
}

/**
 * Flag a component's prop read after an `await`, in a promise callback or in a
 * cleanup, directly or through a local accessor or helper. A read that only
 * calls, guards or compares is fine: it does not choose what the action is for.
 */
export const nshStaleTargetRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Disallow choosing an action's target from live props after it has waited, or in a cleanup, in the native shell." },
    messages: {
      late:
        "`{{read}}` is read after the action has waited or while it is cleaned up. A component body runs once in NSH and its props are always live, so this is the CURRENT selection, not the one the action started with: the write, removal or request lands in another project, machine or session (React's closure kept the old value). Keep the target in a const before the first await, or when the work starts, and use only that.",
    },
  },
  createOnce(context) {
    let waits: Node[] = [];
    let members: ESTree.MemberExpression[] = [];
    let calls: ESTree.CallExpression[] = [];
    return {
      Program() {
        waits = [];
        members = [];
        calls = [];
      },
      AwaitExpression(node) {
        waits.push(node);
      },
      MemberExpression(node) {
        if (node.object.type === "Identifier" && node.object.name === "props") members.push(node);
      },
      CallExpression(node) {
        if (node.callee.type === "Identifier") calls.push(node);
      },
      "Program:exit"() {
        const waitsIn = Map.groupBy(waits, runner);
        const reads = members.filter((node) => {
          if (node.object.type !== "Identifier") return false;
          const definition = definitionOf(node.object, context.sourceCode);
          const name = !node.computed && node.property.type === "Identifier" ? node.property.name : "";
          return definition?.kind === "Parameter" && isFunction(definition.node) && runner(node) !== definition.node
            && name !== "testID" && !/^on[A-Z]/.test(name) && !isHarmless(node, context.sourceCode);
        });
        const targets = new Map<ESTree.CallExpression, FunctionNode>();
        for (const call of calls) {
          if (call.callee.type !== "Identifier") continue;
          const definition = definitionOf(call.callee, context.sourceCode);
          const fn = definition && localFunction(definition.node);
          if (!fn) continue;
          if (!isAccessor(fn) || !isHarmless(call, context.sourceCode)) targets.set(call, fn);
        }
        const readers = new Set<FunctionNode>();
        for (const read of reads) {
          const fn = runner(read);
          if (fn) readers.add(fn);
        }
        for (let size = -1; size !== readers.size;) {
          size = readers.size;
          for (const [call, fn] of targets) {
            const owner = runner(call);
            if (owner && readers.has(fn)) readers.add(owner);
          }
        }
        const late = (node: Node): boolean => {
          const fn = runner(node);
          if (!fn) return false;
          if (isCleanup(fn) || takesFunction(fn.parent, fn, (name) => PROMISE_CALLBACKS.has(name))) return true;
          return (waitsIn.get(fn) ?? []).some((wait) => reaches(wait, node));
        };
        const report = (node: Node) => context.report({ node, messageId: "late", data: { read: context.sourceCode.getText(node).split("(")[0].slice(0, 60) } });
        for (const read of reads) if (late(read)) report(read);
        for (const [call, fn] of targets) if (readers.has(fn) && late(call)) report(call);
      },
    };
  },
});
