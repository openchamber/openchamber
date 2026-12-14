import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

type Node = ESTree.Node;

/** The expression without parentheses, `!` and `as`/`satisfies` wrappers. */
function bare(node: Node): Node {
  let current = node;
  while (current.type === "ParenthesizedExpression" || current.type === "TSAsExpression" || current.type === "TSSatisfiesExpression") {
    current = current.expression;
  }
  return current;
}

function isComponentTag(name: Node): boolean {
  if (name.type === "JSXMemberExpression") return true;
  return name.type === "JSXIdentifier" && /^[A-Z]/.test(name.name);
}

function hasChildren(element: ESTree.JSXElement): boolean {
  return element.children.some((child) => child.type !== "JSXText" || child.value.trim() !== "");
}

function lastName(node: Node): string | null {
  if (node.type === "Identifier") return node.name;
  if (node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier") return node.property.name;
  return null;
}

/** Whether a read in `node` can be `undefined` by its syntax alone: an optional chain anywhere in it. */
function hasOptionalChain(node: Node): boolean {
  let current: Node = bare(node);
  if (current.type === "ChainExpression") return true;
  while (current.type === "MemberExpression" || current.type === "CallExpression") {
    if (current.optional) return true;
    current = bare(current.type === "MemberExpression" ? current.object : current.callee);
    if (current.type === "ChainExpression") return true;
  }
  return false;
}

function normalize(text: string): string {
  return text.replace(/\s+/g, "").replace(/\?\./g, ".").replace(/^\((.*)\)$/, "$1").replace(/!$/, "");
}

function operands(test: Node): Node[] {
  const node = bare(test);
  if (node.type === "LogicalExpression" && node.operator === "&&") return [...operands(node.left), ...operands(node.right)];
  return [node];
}

/**
 * Flag a component element whose only attribute is a spread of a value that
 * can be `undefined`, with no children: NSH compiles it to
 * `component(Comp, value)` and calls the component with that value as is.
 */
export const nshLoneSpreadPropsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Disallow a component element whose only attribute is a spread of a possibly-undefined value in the native shell.",
    },
    messages: {
      undefinedProps:
        "NSH's JSX runtime passes undefined props when the only attribute is a spread of an undefined value; the component crashes. Mount it only when the props exist, or spread a defined object.",
    },
  },
  createOnce(context) {
    let optional = new Set<string>();
    let candidates: { element: ESTree.JSXElement; argument: Node }[] = [];
    const text = (node: Node) => normalize(context.sourceCode.getText(node));
    const guarded = (element: ESTree.JSXElement, argument: Node): boolean => {
      const read = text(argument);
      const covers = (test: Node) => operands(test).some((operand) => {
        const tested = text(operand);
        return tested === read || tested.startsWith(`${read}.`);
      });
      let child: Node = element;
      for (let current: Node | null = element.parent; current; child = current, current = current.parent) {
        if (current.type === "ConditionalExpression" && current.consequent === child && covers(current.test)) return true;
        if (current.type === "LogicalExpression" && current.operator === "&&" && current.right === child && covers(current.left)) return true;
        if (current.type === "IfStatement" && current.consequent === child && covers(current.test)) return true;
      }
      return false;
    };
    const mayBeUndefined = (argument: Node): boolean => {
      if (hasOptionalChain(argument)) return true;
      const name = lastName(argument);
      return name !== null && optional.has(name);
    };
    return {
      Program() {
        optional = new Set();
        candidates = [];
      },
      TSPropertySignature(node) {
        if (node.optional && !node.computed && node.key.type === "Identifier") optional.add(node.key.name);
      },
      JSXElement(node) {
        const opening = node.openingElement;
        if (!isComponentTag(opening.name) || opening.attributes.length !== 1 || hasChildren(node)) return;
        const [attribute] = opening.attributes;
        if (attribute.type !== "JSXSpreadAttribute") return;
        const argument = bare(attribute.argument);
        if (argument.type === "ObjectExpression" || argument.type === "TSNonNullExpression") return;
        if (argument.type === "LogicalExpression" && (argument.operator === "??" || argument.operator === "||") && bare(argument.right).type === "ObjectExpression") return;
        candidates.push({ element: node, argument });
      },
      "Program:exit"() {
        for (const { element, argument } of candidates) {
          if (mayBeUndefined(argument) && !guarded(element, argument)) {
            context.report({ node: element.openingElement, messageId: "undefinedProps" });
          }
        }
      },
    };
  },
});
