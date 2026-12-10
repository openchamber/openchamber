import { writeFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { HolidayOrnamentIcon } from "../../ui/src/components/ui/holidayOrnaments";
import type { HolidayOrnament } from "../../ui/src/components/ui/holidayOrnaments";
import type { OrnamentDrawing, OrnamentPath } from "../src/ui/fireworks/ornament-drawing";

const here = path.dirname(new URL(import.meta.url).pathname);

const ORNAMENTS = [
  "heart", "clover", "lantern", "envelope", "crescent", "fanous", "goldStar", "tree", "bauble", "gift", "dreidel", "uaFlag",
  "sunflower", "uaStar", "usFlag", "usStar", "turkey", "pie", "mapleLeaf", "flower", "sunglasses", "beachUmbrella", "cocktail",
  "book", "rainUmbrella", "snowflake",
] as const satisfies readonly HolidayOrnament[];
const MAX_PERIOD = 60;

type Style = Record<string, string>;
type ParsedSvgPath = { d: string; style: Style; rotate: [number, number, number][] };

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

const pathsOf = (markup: string): ParsedSvgPath[] => {
  const paths: ParsedSvgPath[] = [];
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
    paths.push({ d, style, rotate: [...groups.flatMap((group) => group.rotate), ...rotations(a.transform)] });
  }
  return paths;
};

const toDrawing = (paths: ParsedSvgPath[]): OrnamentDrawing =>
  paths.map(({ d, style, rotate }) => {
    const ornamentPath: OrnamentPath = { d };
    if (style.fill !== undefined) ornamentPath.fill = style.fill;
    if (style.stroke !== undefined) ornamentPath.stroke = style.stroke;
    if (style["stroke-width"] !== undefined) ornamentPath.strokeWidth = Number(style["stroke-width"]);
    if (style["stroke-linecap"] !== undefined) ornamentPath.cap = style["stroke-linecap"];
    if (style["stroke-linejoin"] !== undefined) ornamentPath.join = style["stroke-linejoin"];
    if (style.opacity !== undefined) ornamentPath.opacity = Number(style.opacity);
    if (style["stroke-opacity"] !== undefined) ornamentPath.strokeOpacity = Number(style["stroke-opacity"]);
    if (rotate.length) ornamentPath.rotate = rotate;
    return ornamentPath;
  });

const render = (ornament: HolidayOrnament, variant: number) =>
  renderToStaticMarkup(createElement(HolidayOrnamentIcon, { ornament, variant }));

const drawings: Partial<Record<HolidayOrnament, OrnamentDrawing[]>> = {};
for (const ornament of ORNAMENTS) {
  const markups = Array.from({ length: MAX_PERIOD }, (_, variant) => render(ornament, variant));
  let period = 1;
  while (period < MAX_PERIOD && !markups.every((markup, variant) => markup === markups[variant % period])) period++;
  drawings[ornament] = markups.slice(0, period).map((markup) => toDrawing(pathsOf(markup)));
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
