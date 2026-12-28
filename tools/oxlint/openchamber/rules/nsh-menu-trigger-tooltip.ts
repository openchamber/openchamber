import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

type Node = ESTree.Node;

const TAKES_FOCUS_ON_TRIGGER = new Set(["DropdownMenu", "Menu", "MenuPopover", "Popover"]);

function wrapper(node: Node | null): Node | null {
  if (node?.type === "JSXExpressionContainer" || node?.type === "ParenthesizedExpression") return wrapper(node.expression);
  if (node?.type !== "JSXElement") return null;
  const { name } = node.openingElement;
  return name.type === "JSXIdentifier" && name.name === "Tooltip" ? node.openingElement : null;
}

export const nshMenuTriggerTooltipRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Disallow a Tooltip around the trigger of an NSH menu or popover.",
    },
    messages: {
      wrappedTrigger:
        "A menu gives the keyboard focus, the press and the expanded state to the outermost view of its trigger, so with Tooltip outside Tab lands on a view with no name and no focus look. Give the button itself `tooltip={rowTooltip(text)}` (Button, TooltipView or DropdownTrigger).",
    },
  },
  createOnce(context) {
    return {
      JSXOpeningElement(node) {
        if (node.name.type !== "JSXIdentifier" || !TAKES_FOCUS_ON_TRIGGER.has(node.name.name)) return;
        for (const item of node.attributes) {
          if (item.type !== "JSXAttribute" || item.name.type !== "JSXIdentifier" || item.name.name !== "trigger") continue;
          const around = wrapper(item.value);
          if (around) context.report({ node: around, messageId: "wrappedTrigger" });
        }
      },
    };
  },
});
