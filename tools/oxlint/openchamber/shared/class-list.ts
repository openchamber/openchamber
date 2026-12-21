import type { ESTree } from "@oxlint/plugins";

const CLASS_ATTRIBUTE = /[Cc]lass[Nn]ame$/;
const CLASS_FUNCTION = /^(cn|clsx|cva)$/;
const CLASS_VARIABLE = /[Cc]lass|CLASS/;
const CLASS_KEY = /[Cc]lass/;

/** Where class lists live: className props, cn()/clsx()/cva() calls, and variables or object keys named after classes. */
function isClassContext(node: ESTree.Node): boolean {
  switch (node.type) {
    case "JSXAttribute":
      return node.name.type === "JSXIdentifier" && CLASS_ATTRIBUTE.test(node.name.name);
    case "CallExpression":
      return node.callee.type === "Identifier" && CLASS_FUNCTION.test(node.callee.name);
    case "VariableDeclarator":
      return node.id.type === "Identifier" && CLASS_VARIABLE.test(node.id.name);
    case "Property":
      return node.key.type === "Identifier" && CLASS_KEY.test(node.key.name);
    default:
      return false;
  }
}

export function insideClassList(node: ESTree.Node): boolean {
  for (let current = node.parent; current; current = current.parent) {
    if (isClassContext(current)) return true;
  }
  return false;
}
