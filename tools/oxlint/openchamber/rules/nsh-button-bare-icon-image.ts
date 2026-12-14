import { dirname, resolve } from "node:path";

import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import { toPosix } from "../shared/scope.ts";

const APP_BUTTON = "/packages/nsh/src/ui/button";

type Node = ESTree.Node;

function tagName(element: ESTree.JSXElement): string | null {
  const name = element.openingElement.name;
  return name.type === "JSXIdentifier" ? name.name : null;
}

/** The elements a Button's children put straight into it, through fragments and conditionals. */
function directElements(children: ESTree.JSXElement["children"]): ESTree.JSXElement[] {
  const found: ESTree.JSXElement[] = [];
  const visit = (node: Node) => {
    if (node.type === "JSXElement") found.push(node);
    else if (node.type === "JSXFragment") for (const child of node.children) visit(child);
    else if (node.type === "JSXExpressionContainer") visit(node.expression);
    else if (node.type === "ConditionalExpression") {
      visit(node.consequent);
      visit(node.alternate);
    } else if (node.type === "LogicalExpression") visit(node.right);
    else if (node.type === "ParenthesizedExpression") visit(node.expression);
  };
  for (const child of children) visit(child);
  return found;
}

/** An Image whose source is an entry of the icon set: `src={icons[...]}` or `src={icons.name}`. */
function isIconImage(element: ESTree.JSXElement): boolean {
  if (tagName(element) !== "Image") return false;
  return element.openingElement.attributes.some((item) => item.type === "JSXAttribute"
    && item.name.type === "JSXIdentifier" && item.name.name === "src"
    && item.value?.type === "JSXExpressionContainer"
    && item.value.expression.type === "MemberExpression"
    && item.value.expression.object.type === "Identifier"
    && item.value.expression.object.name === "icons");
}

/** Whether an import specifier names the app's Button module, the one with the icon slot. */
function isAppButtonModule(filename: string, specifier: string): boolean {
  if (!specifier.startsWith(".")) return false;
  return toPosix(resolve(dirname(filename), specifier)).replace(/\.tsx?$/, "").endsWith(APP_BUTTON);
}

/**
 * Flag an icon drawn as a bare Image straight inside the app's Button
 * (packages/nsh/src/ui/button, under any local name). That Button
 * narrows its padding only for children that register in its icon slot
 * (Icon, Spinner), the way React's `has-[>svg]:px-*` does for an svg child.
 */
export const nshButtonBareIconImageRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Disallow a bare icon Image as a direct child of an NSH Button.",
    },
    messages: {
      bareIcon:
        "A bare <Image src={icons[...]}> inside a Button does not register in the Button's icon slot, so the Button keeps its full text padding where React narrows it for an svg icon. Draw it with <Icon name=... />.",
    },
  },
  createOnce(context) {
    const buttons = new Set<string>();
    return {
      Program() {
        buttons.clear();
      },
      ImportDeclaration(node) {
        if (typeof node.source.value !== "string" || !isAppButtonModule(context.filename, node.source.value)) return;
        for (const specifier of node.specifiers) {
          if (specifier.type !== "ImportSpecifier") continue;
          const imported = specifier.imported.type === "Identifier" ? specifier.imported.name : specifier.imported.value;
          if (imported === "Button") buttons.add(specifier.local.name);
        }
      },
      JSXElement(node) {
        const name = tagName(node);
        if (name === null || !buttons.has(name)) return;
        for (const child of directElements(node.children)) {
          if (isIconImage(child)) context.report({ node: child.openingElement, messageId: "bareIcon" });
        }
      },
    };
  },
});
