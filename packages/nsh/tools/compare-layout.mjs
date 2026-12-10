import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const files = args.filter((arg, i) => !arg.startsWith("--") && !args[i - 1]?.startsWith("--"));
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? Number(args[at + 1]) : fallback;
};
if (files.length !== 2) {
  console.error("usage: compare-layout.mjs <react.layout.json> <nsh.layout.json> [--tolerance 1] [--width-tolerance 4]");
  process.exit(2);
}
const tolerance = option("tolerance", 1);
const widthTolerance = option("width-tolerance", 4);
const [react, nsh] = files.map((file) => JSON.parse(readFileSync(file, "utf8")));

const fixture = nsh.nodes.find((node) => node.testID === "fixture");
const origin = fixture ? fixture.bounds : { x: 0, y: 0 };
const children = new Map();
for (const node of nsh.nodes) {
  const list = children.get(node.parent) ?? [];
  list.push(node);
  children.set(node.parent, list);
}
const firstText = (node) => {
  if (node.text) return node;
  for (const child of children.get(node.id) ?? []) {
    const found = firstText(child);
    if (found) return found;
  }
  return null;
};

const textCount = (node) =>
  (node.text ? 1 : 0) + (children.get(node.id) ?? []).reduce((sum, child) => sum + textCount(child), 0);

const inside = (inner, outer) =>
  inner.bounds.x >= outer.bounds.x - 0.5 &&
  inner.bounds.y >= outer.bounds.y - 0.5 &&
  inner.bounds.x + inner.bounds.width <= outer.bounds.x + outer.bounds.width + 0.5 &&
  inner.bounds.y + inner.bounds.height <= outer.bounds.y + outer.bounds.height + 0.5;
const textHeldInside = (node) =>
  react.nodes.some((other) => other !== node && other.text && other.text === node.text && inside(other, node));

const rows = [];
let compared = 0;
for (const expected of react.nodes) {
  const actual = nsh.nodes.find((node) => node.testID === expected.testID);
  if (!actual) {
    rows.push([expected.testID, "missing", "in the React dump", "not in the NSH dump"]);
    continue;
  }
  compared++;
  const box = {
    x: actual.bounds.x - origin.x,
    y: actual.bounds.y - origin.y,
    width: actual.bounds.width,
    height: actual.bounds.height,
  };
  for (const key of ["x", "y", "height", "width"]) {
    const limit = key === "width" ? widthTolerance : tolerance;
    const diff = box[key] - expected.bounds[key];
    if (Math.abs(diff) > limit) rows.push([expected.testID, key, round(expected.bounds[key]), round(box[key])]);
  }
  if ((expected.background ?? null) !== (actual.background ?? null)) {
    rows.push([expected.testID, "fill", expected.background, actual.background]);
  }
  if (Math.abs((expected.effectiveOpacity ?? 1) - (actual.effectiveOpacity ?? 1)) > 0.001) {
    rows.push([expected.testID, "opacity", expected.effectiveOpacity, actual.effectiveOpacity]);
  }
  if (actual.hidden) rows.push([expected.testID, "hidden", false, true]);
  if (Math.abs((expected.radius ?? 0) - (actual.radius ?? 0)) > tolerance) {
    rows.push([expected.testID, "radius", expected.radius, actual.radius]);
  }
  if (textCount(actual) > 1 || textHeldInside(expected)) continue;
  const text = firstText(actual);
  if (expected.text && text?.text?.text !== expected.text) {
    rows.push([expected.testID, "text", expected.text, text?.text?.text ?? null]);
  }
  if (expected.text && text?.text?.color !== expected.color) {
    rows.push([expected.testID, "text color", expected.color, text?.text?.color ?? null]);
  }
  if (expected.text && expected.font && Math.abs((text?.text?.fontSize ?? 0) - expected.font.size) > 0.01) {
    rows.push([expected.testID, "font size", expected.font.size, text?.text?.fontSize ?? null]);
  }
  if (expected.text && expected.font?.lineHeight && Math.abs((text?.text?.lineHeight ?? 0) - expected.font.lineHeight) > tolerance) {
    rows.push([expected.testID, "line height", expected.font.lineHeight, text?.text?.lineHeight ?? null]);
  }
  if (expected.text && expected.font && text?.text?.fontWeight !== expected.font.weight) {
    rows.push([expected.testID, "font weight", expected.font.weight, text?.text?.fontWeight ?? null]);
  }
}

function round(value) {
  return Math.round(value * 100) / 100;
}

if (rows.length === 0) {
  console.log(`layout matches: ${compared} nodes (±${tolerance} pt, widths ±${widthTolerance} pt, exact colors)`);
  process.exit(0);
}
console.log(["test id", "what", "react", "nsh"].join("\t"));
for (const row of rows) console.log(row.map((cell) => (cell === null ? "-" : String(cell))).join("\t"));
console.log(`${rows.length} differences over ${compared} nodes`);
process.exit(1);
