import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

type Node = ESTree.Node;

const PASSES_IT_ON = new Set(["Button", "TooltipPressable", "TooltipView"]);

function givesText(node: Node): boolean {
  if (node.type === "Literal") return typeof node.value === "string";
  if (node.type === "TemplateLiteral") return true;
  if (node.type === "CallExpression") return node.callee.type === "Identifier" && node.callee.name === "t";
  if (node.type === "ConditionalExpression") return givesText(node.consequent) || givesText(node.alternate);
  if (node.type === "LogicalExpression") return givesText(node.left) || givesText(node.right);
  if (node.type === "ParenthesizedExpression") return givesText(node.expression);
  if (node.type === "JSXExpressionContainer") return givesText(node.expression);
  return false;
}

export const nshTextTooltipRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Disallow a plain text as the tooltip of an NSH element.",
    },
    messages: {
      textTooltip:
        "The engine draws no hint for a plain text in `tooltip`. Pass rowTooltip(text) from packages/nsh/src/ui/row-tooltip.",
    },
  },
  createOnce(context) {
    const elements = new Set<string>();
    return {
      Program() {
        elements.clear();
      },
      ImportDeclaration(node) {
        const engine = node.source.value === "nsh";
        for (const { local } of node.specifiers) if (engine || PASSES_IT_ON.has(local.name)) elements.add(local.name);
      },
      JSXOpeningElement(node) {
        if (node.name.type !== "JSXIdentifier" || !elements.has(node.name.name)) return;
        for (const item of node.attributes) {
          if (item.type !== "JSXAttribute" || item.name.type !== "JSXIdentifier" || item.name.name !== "tooltip") continue;
          if (item.value && givesText(item.value)) context.report({ node: item, messageId: "textTooltip" });
        }
      },
    };
  },
});
