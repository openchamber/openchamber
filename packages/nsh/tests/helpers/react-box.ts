import { expect } from "nsh/test";
import type { App } from "nsh/test";

type Color = string | null | undefined;

type Box = { height?: number | null; fill?: Color; background?: Color; backgroundColor?: Color; hover?: Color };

const COLORS = ["fill", "background", "backgroundColor", "hover"] as const;

/** A view without a size has no frame here, while React reports it as 0 px high. */
export function matchesReactHeight(actual: Box["height"], expected: Box["height"], within = 1) {
  if (actual == null) return expected === 0;
  return expected != null && Math.abs(actual - expected) < within;
}

// The React capture reads colors off a canvas, which stores them premultiplied in 8 bits: `#2625210a` comes back as `#1a1a1a0a`.
function stored(color: Color): number[] | null {
  const match = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(color ?? "");
  if (!match?.[1]) return null;
  const rgb = Number.parseInt(match[1], 16);
  const alpha = Number.parseInt(match[2] ?? "ff", 16);
  return [rgb >> 16, (rgb >> 8) & 255, rgb & 255].map((channel) => Math.round((channel * alpha) / 255)).concat(alpha);
}

/** The largest difference of a premultiplied channel or alpha, in 8-bit steps. Null when either is not a color. */
export function reactColorSteps(actual: Color, expected: Color) {
  const color = stored(actual);
  const reference = stored(expected);
  if (!color || !reference) return null;
  return Math.max(...color.map((channel, index) => Math.abs(channel - (reference[index] ?? NaN))));
}

export function matchesReactColor(actual: Color, expected: Color) {
  return reactColorSteps(actual, expected) === 0;
}

/** The fill React puts on screen. The capture reads a color even off a box with no area, where neither app paints anything. */
export function reactPaintedFill(node: { bounds: { width: number; height: number }; background: string | null }) {
  return node.bounds.width * node.bounds.height === 0 ? null : node.background;
}

/** Equal objects, where a height within a pixel and a color the canvas stores alike count as React's.
 * `within` widens the pixel for a view that adds up several fractions the browser keeps; the caller says which. */
export function expectReactBox<A extends Box, E extends Box>(actual: A, expected: E, within = 1) {
  const same: Box = {};
  if ("height" in actual && matchesReactHeight(actual.height, expected.height, within)) same.height = expected.height;
  for (const key of COLORS) {
    if (matchesReactColor(actual[key], expected[key])) same[key] = expected[key];
  }
  expect({ ...actual, ...same }).toEqual(expected);
}

/** One view where React has its element, at React's height. The host lists no view without a size, so a box React drew
 * 0 px high may be absent, but it may not take any room. */
export function expectReactPart(app: App, node: { testID: string | null; bounds: { height: number } }) {
  const selector = `id:${node.testID}`;
  const count = app.count(selector);
  const height = app.layout(selector)?.height;
  const listed = node.bounds.height === 0 && count === 0 ? 0 : 1;
  expect({ id: node.testID, count }).toEqual({ id: node.testID, count: listed });
  expectReactBox({ id: node.testID, height }, { id: node.testID, height: node.bounds.height });
}

type ReactNode = { testID: string | null; text?: string | null; bounds: { height: number }; font: { lineHeight: number } };

/** React's height of a state. Chromium measures inline text by its glyphs (19 px of a 23 px line) and an NSH text is its
 * whole line, so an inline element shorter than its line is measured by the line it fills: the frame around it.
 * `wraps` says the inline text takes several lines, which its own height cannot tell from a block. */
export function reactLineHeight(nodes: readonly ReactNode[], id: string, wraps = false) {
  const node = nodes.find((candidate) => candidate.testID === id);
  if (!node?.text || !wraps && node.bounds.height >= node.font.lineHeight) return node?.bounds.height;
  return nodes.find((candidate) => candidate.testID === `${id}-frame`)?.bounds.height;
}

const LIT = "#1d1b1aff";
const PLAIN = "#1b1918ff";

/** The dark reference with the dropdown triggers' sheen taken off.
 * React lays 1% of the text colour over the trigger's upper half. The test host does not report that layer, a gradient. */
export function withoutTriggerSheen<N extends { testID?: string | null; background?: string | null }, R extends { nodes: readonly N[] }>(
  reference: R,
  isTrigger: (id: string) => boolean = () => true,
): R {
  return withoutSheen(reference, LIT, PLAIN, isTrigger);
}

export function withoutSheen<N extends { testID?: string | null; background?: string | null }, R extends { nodes: readonly N[] }>(
  reference: R,
  lit: string,
  plain: string,
  has: (id: string) => boolean = () => true,
): R {
  return { ...reference, nodes: reference.nodes.map((node) => (node.background === lit && has(node.testID ?? "") ? { ...node, background: plain } : node)) };
}
