import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

type Node = ESTree.Node;

const SCROLLS = new Set(["Scroll", "ScrollableOverlay", "ScrollShadow"]);
const CLASS_ATTRIBUTES = new Set(["class", "className", "outerClass"]);
const FULL_HEIGHT = new Set(["h-full", "h-[100%]"]);
const GROWS = new Set(["grow", "flex-grow", "flex-1"]);

function tagName(element: ESTree.JSXElement): string | null {
  const name = element.openingElement.name;
  return name.type === "JSXIdentifier" ? name.name : null;
}

function attribute(element: ESTree.JSXElement, name: string): ESTree.JSXAttribute | null {
  for (const item of element.openingElement.attributes) {
    if (item.type === "JSXAttribute" && item.name.type === "JSXIdentifier" && item.name.name === name) return item;
  }
  return null;
}

/** The class tokens a value can hold, or null when part of it is not written out. */
function tokens(node: Node | null): string[] | null {
  if (node === null) return [];
  switch (node.type) {
    case "Literal":
      return typeof node.value === "string" ? node.value.split(/\s+/) : [];
    case "JSXExpressionContainer":
      return node.expression.type === "JSXEmptyExpression" ? [] : tokens(node.expression);
    case "TemplateLiteral": {
      const parts = node.quasis.flatMap((quasi) => (quasi.value.cooked ?? "").split(/\s+/));
      for (const expression of node.expressions) {
        const inner = tokens(expression);
        if (inner === null) return null;
        parts.push(...inner);
      }
      return parts;
    }
    case "ConditionalExpression": {
      const consequent = tokens(node.consequent);
      const alternate = tokens(node.alternate);
      return consequent === null || alternate === null ? null : [...consequent, ...alternate];
    }
    case "LogicalExpression": {
      const right = tokens(node.right);
      if (right === null) return null;
      if (node.operator !== "&&") {
        const left = tokens(node.left);
        return left === null ? null : [...left, ...right];
      }
      return right;
    }
    case "CallExpression": {
      const parts: string[] = [];
      for (const argument of node.arguments) {
        const inner = tokens(argument);
        if (inner === null) return null;
        parts.push(...inner);
      }
      return parts;
    }
    case "Identifier":
      return node.name === "undefined" ? [] : null;
    default:
      return null;
  }
}

/** Whether a vertical scroll's content view is given a height to resolve a child's percentage against. */
function contentGrows(scroll: ESTree.JSXElement): boolean {
  if (tagName(scroll) === "Scroll" && attribute(scroll, "contentStyle")) return true;
  const content = attribute(scroll, "contentClass");
  const classes = tokens(content?.value ?? null);
  return classes === null || classes.some((token) => GROWS.has(token));
}

function isVertical(scroll: ESTree.JSXElement): boolean {
  if (tagName(scroll) === "ScrollShadow") {
    const orientation = attribute(scroll, "orientation");
    return orientation === null || (orientation.value?.type === "Literal" && orientation.value.value === "vertical");
  }
  const horizontal = attribute(scroll, "horizontal");
  if (horizontal === null) return true;
  const value = horizontal.value;
  return value?.type === "JSXExpressionContainer" && value.expression.type === "Literal" && value.expression.value === false;
}

/** A context provider, which adds no view of its own. */
function isProvider(element: ESTree.JSXElement): boolean {
  const name = element.openingElement.name;
  return name.type === "JSXMemberExpression" && name.property.name === "Provider";
}

/** The elements a scroll's children put straight into its content view. */
function directElements(children: ESTree.JSXElement["children"]): ESTree.JSXElement[] {
  const found: ESTree.JSXElement[] = [];
  const visit = (node: Node) => {
    if (node.type === "JSXElement" && isProvider(node)) for (const child of node.children) visit(child);
    else if (node.type === "JSXElement") found.push(node);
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

function fillsHeight(element: ESTree.JSXElement): boolean {
  return element.openingElement.attributes.some((item) => item.type === "JSXAttribute"
    && item.name.type === "JSXIdentifier" && CLASS_ATTRIBUTES.has(item.name.name)
    && (tokens(item.value) ?? []).some((token) => FULL_HEIGHT.has(token)));
}

/**
 * A pane hosted in a scroll: an ErrorBoundary around content handed in from
 * outside (`{props.children}`, `{page()}`), whose height the scroll cannot see.
 */
function hostsPane(element: ESTree.JSXElement): boolean {
  if (tagName(element) !== "ErrorBoundary") return false;
  const content = element.children.filter((child) => child.type !== "JSXText" || child.value.trim() !== "");
  return content.length > 0 && content.every((child) => child.type === "JSXExpressionContainer"
    && ["Identifier", "MemberExpression", "CallExpression"].includes(child.expression.type));
}

/**
 * Flag an element sized `h-full` (or a pane behind an ErrorBoundary) placed
 * straight into a vertical NSH scroll whose content view does not grow: the
 * content view has auto height, so the percentage resolves to 0.
 */
export const nshScrollChildFullHeightRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Disallow an h-full child of an NSH scroll whose content view does not grow.",
    },
    messages: {
      collapses:
        "NSH's Scroll wraps children in an auto-height content view, so h-full here resolves to 0 and the content collapses. Give the scroll's content view grow (contentClass=\"grow\") or size the child another way.",
    },
  },
  createOnce(context) {
    return {
      JSXElement(node) {
        const name = tagName(node);
        if (name === null || !SCROLLS.has(name) || !isVertical(node) || contentGrows(node)) return;
        for (const child of directElements(node.children)) {
          if (fillsHeight(child) || hostsPane(child)) context.report({ node: child.openingElement, messageId: "collapses" });
        }
      },
    };
  },
});
