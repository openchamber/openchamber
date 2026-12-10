import { source, SyntaxKind, walk } from "./parse.mjs";

const SVG_TAGS = new Set(["svg", "g", "path", "circle", "rect", "line", "polyline", "polygon", "ellipse", "defs", "clipPath", "mask", "linearGradient", "radialGradient", "stop"]);
const KEEP_CASE = new Set(["viewBox", "gradientUnits", "gradientTransform", "clipPathUnits", "maskUnits", "preserveAspectRatio"]);

const svgAttributeName = (name) => (KEEP_CASE.has(name) ? name : name.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`));
const escapeXml = (value) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

function returnedJsx(fn) {
  if (!fn.body) return null;
  if (fn.body.kind !== SyntaxKind.Block) return unwrap(fn.body);
  const statements = fn.body.statements;
  if (statements.length !== 1 || statements[0].kind !== SyntaxKind.ReturnStatement || !statements[0].expression) return null;
  return unwrap(statements[0].expression);
}

function unwrap(node) {
  return node.kind === SyntaxKind.ParenthesizedExpression ? unwrap(node.expression) : node;
}

function serialize(node, text, issues, root) {
  const opening = node.kind === SyntaxKind.JsxElement ? node.openingElement : node;
  const tag = source(text, opening.tagName);
  if (!SVG_TAGS.has(tag)) {
    issues.push({ level: "error", what: `<${tag}> inside an icon is not static SVG` });
    return "";
  }
  const attributes = [];
  let size = null;
  for (const attribute of opening.attributes.properties) {
    if (attribute.kind === SyntaxKind.JsxSpreadAttribute) {
      if (!root) issues.push({ level: "error", what: `spread props inside an icon (${source(text, attribute)})` });
      continue;
    }
    const name = source(text, attribute.name);
    const initializer = attribute.initializer;
    if (name === "className" || name === "key") continue;
    let value = null;
    if (initializer?.kind === SyntaxKind.StringLiteral) value = initializer.text;
    else if (initializer?.kind === SyntaxKind.JsxExpression && initializer.expression && (initializer.expression.kind === SyntaxKind.NumericLiteral || initializer.expression.kind === SyntaxKind.StringLiteral)) value = initializer.expression.text;
    if (value === null) {
      issues.push({ level: "error", what: `icon attribute ${name}=${source(text, attribute).slice(0, 60)} is computed` });
      continue;
    }
    if (root && (name === "width" || name === "height")) {
      size = value;
      continue;
    }
    attributes.push(`${svgAttributeName(name)}="${escapeXml(value)}"`);
  }
  if (root) attributes.push('width="24" height="24"');
  const children = node.kind === SyntaxKind.JsxElement ? node.children.filter((child) => child.kind !== SyntaxKind.JsxText || source(text, child).trim()) : [];
  const inner = children.map((child) => {
    if (child.kind === SyntaxKind.JsxElement || child.kind === SyntaxKind.JsxSelfClosingElement) return serialize(child, text, issues, false);
    issues.push({ level: "error", what: `icon content ${source(text, child).slice(0, 60)} is not static SVG` });
    return "";
  }).join("");
  const element = inner ? `<${tag} ${attributes.join(" ")}>${inner}</${tag}>` : `<${tag} ${attributes.join(" ")}/>`;
  return root ? { svg: element, size } : element;
}

export function convertIconComponent(component, parsed, unit) {
  const { text } = parsed;
  const jsx = returnedJsx(component.fn);
  if (!jsx || (jsx.kind !== SyntaxKind.JsxElement && jsx.kind !== SyntaxKind.JsxSelfClosingElement)) return null;
  const opening = jsx.kind === SyntaxKind.JsxElement ? jsx.openingElement : jsx;
  if (source(text, opening.tagName) !== "svg") return null;
  let usesProps = false;
  walk(component.fn.body, (node) => {
    if (node.kind === SyntaxKind.JsxExpression && node.expression && node.expression.kind === SyntaxKind.Identifier) usesProps = true;
    return undefined;
  });
  const issues = [];
  const result = serialize(jsx, text, issues, true);
  if (usesProps) issues.push({ level: "error", what: "the icon reads props inside its markup" });
  const size = result.size === "1em" ? "size-4" : result.size && /^\d+$/.test(result.size) ? `size-[${result.size}px]` : "size-4";
  if (result.size === "1em") issues.push({ level: "note", what: "width and height 1em became size-4: 1em of the default 16 px font; a caller's class sets its size as in React" });
  const asset = `<svg xmlns="http://www.w3.org/2000/svg"${result.svg.slice(4).replace(/ xmlns="[^"]*"/, "").replaceAll('"currentColor"', '"#000"')}\n`;
  const code = `import { Image } from "nsh";

import icon from "./svg/${unit}.svg";

export type ${component.name}Props = {
  class?: string;
  testID?: string;
};

export function ${component.name}(props: ${component.name}Props) {
  return () => <Image testID={props.testID} src={icon} accessibilityElementsHidden class={\`${size} tint-current \${props.class ?? ""}\`} />;
}
`;
  return { code, asset, issues };
}
