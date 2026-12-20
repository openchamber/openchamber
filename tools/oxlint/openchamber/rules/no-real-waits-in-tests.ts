import { defineRule } from "@oxlint/plugins";

import type { ESTree, Scope, SourceCode } from "@oxlint/plugins";

import { globalCallName } from "../shared/global-call.ts";
import { isTestFile } from "../shared/scope.ts";

const WAITS = new Set(["setTimeout", "setInterval"]);
const TIMER_MODULES = new Set(["node:timers/promises", "timers/promises", "node:timers", "timers"]);

function resolveBinding(sourceCode: SourceCode, identifier: ESTree.IdentifierReference) {
  let scope: Scope | null = sourceCode.getScope(identifier);
  while (scope) {
    const variable = scope.set.get(identifier.name);
    if (variable) return variable.defs[0];
    scope = scope.upper;
  }
  return undefined;
}

function isWait(sourceCode: SourceCode, node: ESTree.CallExpression): boolean {
  const { callee } = node;
  const receiver = callee.type === "MemberExpression" && !callee.computed ? callee.object : callee;
  if (receiver.type !== "Identifier") return false;
  const binding = resolveBinding(sourceCode, receiver);
  if (!binding) {
    const name = globalCallName(node);
    return name !== null && WAITS.has(name);
  }
  if (binding.type !== "ImportBinding" || binding.parent?.type !== "ImportDeclaration" ||
      !TIMER_MODULES.has(String(binding.parent.source.value))) return false;
  const specifier = binding.node;
  if (callee.type === "Identifier" && specifier.type === "ImportSpecifier") {
    const imported = specifier.imported;
    return WAITS.has(imported.type === "Identifier" ? imported.name : String(imported.value));
  }
  return callee.type === "MemberExpression" && specifier.type !== "ImportSpecifier" &&
    callee.property.type === "Identifier" && WAITS.has(callee.property.name);
}

export const noRealWaitsInTestsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Disallow real timers in tests.",
    },
    messages: {
      realWait:
        "A test that waits on a real timer guesses how long the code takes, and fails on a busy machine. Await the promise or event the code produces, or inject the clock and advance it. A wait of 0 to let things settle is the same guess.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (!isTestFile(context.filename) || !isWait(context.sourceCode, node)) return;
        context.report({ node: node.callee, messageId: "realWait" });
      },
    };
  },
});
