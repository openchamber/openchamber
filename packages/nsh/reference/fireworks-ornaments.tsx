import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const here = path.dirname(new URL(import.meta.url).pathname);
const fromUi = createRequire(path.join(here, "..", "..", "ui", "package.json"));
const React = (await import(fromUi.resolve("react"))) as typeof import("react");
const { renderToStaticMarkup } = (await import(fromUi.resolve("react-dom/server"))) as typeof import("react-dom/server");
const { HolidayOrnamentIcon } = await import("../../ui/src/components/ui/holidayOrnaments");

const ORNAMENTS = [
  "heart", "clover", "lantern", "envelope", "crescent", "fanous", "goldStar", "tree", "bauble", "gift", "dreidel", "uaFlag",
  "sunflower", "uaStar", "usFlag", "usStar", "turkey", "pie", "mapleLeaf", "flower", "sunglasses", "beachUmbrella", "cocktail",
  "book", "rainUmbrella", "snowflake",
] as const;
const MAX_PERIOD = 60;

type Style = Record<string, string>;
type Shape = { d: string; style: Style; rotate: [number, number, number][] };

const num = (value: string | undefined, fallback = 0) => (value === undefined ? fallback : Number(value));
const attributes = (source: string): Style =>
  Object.fromEntries([...source.matchAll(/([a-zA-Z-]+)="([^"]*)"/g)].map((match) => [match[1], match[2]]));

const ellipsePath = (cx: number, cy: number, rx: number, ry: number) =>
  `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`;

const rectPath = (x: number, y: number, w: number, h: number, rx: number) => {
  if (rx <= 0) return `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
  const r = Math.min(rx, w / 2, h / 2);
  return `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
};

const STYLE_KEYS = ["fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "opacity", "stroke-opacity"];

const rotations = (transform: string | undefined): [number, number, number][] => {
  if (!transform) return [];
  return [...transform.matchAll(/rotate\(([-\d.]+)(?:[ ,]+([-\d.]+)[ ,]+([-\d.]+))?\)/g)].map((match) => [num(match[1]), num(match[2]), num(match[3])]);
};

const shapesOf = (markup: string): Shape[] => {
  const shapes: Shape[] = [];
  const groups: { style: Style; rotate: [number, number, number][] }[] = [];
  for (const match of markup.matchAll(/<(\/?)(path|rect|circle|ellipse|g)\b([^>]*?)(\/?)>/g)) {
    const [, closing, tag, raw, selfClosing] = match;
    if (tag === "g") {
      if (closing) groups.pop();
      else if (!selfClosing) {
        const a = attributes(raw);
        groups.push({ style: Object.fromEntries(STYLE_KEYS.filter((k) => a[k] !== undefined).map((k) => [k, a[k]])), rotate: rotations(a.transform) });
      }
      continue;
    }
    if (closing) continue;
    const a = attributes(raw);
    const d =
      tag === "path" ? a.d
      : tag === "rect" ? rectPath(num(a.x), num(a.y), num(a.width), num(a.height), num(a.rx ?? a.ry))
      : tag === "circle" ? ellipsePath(num(a.cx), num(a.cy), num(a.r), num(a.r))
      : ellipsePath(num(a.cx), num(a.cy), num(a.rx), num(a.ry));
    const style: Style = {};
    for (const group of groups) Object.assign(style, group.style);
    for (const key of STYLE_KEYS) if (a[key] !== undefined) style[key] = a[key];
    shapes.push({ d, style, rotate: [...groups.flatMap((group) => group.rotate), ...rotations(a.transform)] });
  }
  return shapes;
};

const toDrawing = (shapes: Shape[]) =>
  shapes.map((shape) => {
    const s = shape.style;
    return {
      d: shape.d,
      ...(s.fill !== undefined ? { fill: s.fill } : {}),
      ...(s.stroke !== undefined ? { stroke: s.stroke } : {}),
      ...(s["stroke-width"] !== undefined ? { strokeWidth: Number(s["stroke-width"]) } : {}),
      ...(s["stroke-linecap"] !== undefined ? { cap: s["stroke-linecap"] } : {}),
      ...(s["stroke-linejoin"] !== undefined ? { join: s["stroke-linejoin"] } : {}),
      ...(s.opacity !== undefined ? { opacity: Number(s.opacity) } : {}),
      ...(s["stroke-opacity"] !== undefined ? { strokeOpacity: Number(s["stroke-opacity"]) } : {}),
      ...(shape.rotate.length ? { rotate: shape.rotate } : {}),
    };
  });

const render = (ornament: string, variant: number) =>
  renderToStaticMarkup(React.createElement(HolidayOrnamentIcon, { ornament: ornament as never, variant }));

const drawings: Record<string, unknown[]> = {};
for (const ornament of ORNAMENTS) {
  const markups = Array.from({ length: MAX_PERIOD }, (_, variant) => render(ornament, variant));
  let period = 1;
  while (period < MAX_PERIOD && !markups.every((markup, variant) => markup === markups[variant % period])) period++;
  drawings[ornament] = markups.slice(0, period).map((markup) => toDrawing(shapesOf(markup)));
}

const out = path.join(here, "..", "src", "ui", "fireworks", "ornaments.generated.ts");
writeFileSync(
  out,
  [
    'import type { OrnamentDrawing } from "./ornament-drawing";',
    "",
    `export const ORNAMENT_DRAWINGS = ${JSON.stringify(drawings, null, 1)} satisfies Record<string, OrnamentDrawing[]>;`,
    "",
  ].join("\n"),
);
console.log(`ornaments: ${ORNAMENTS.length}, variants ${Object.values(drawings).map((list) => list.length).join(",")}`);
process.exit(0);
