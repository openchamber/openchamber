import type { Size } from "nsh";

export const DOT_RADIUS = 1.5;
const MAX_DOTS_PER_AXIS = 128;

export function dotPatternLayout({ width, height }: Size, step: number) {
  // Include dots whose soft edge crosses the viewport boundary.
  const right = width + DOT_RADIUS;
  const bottom = height + DOT_RADIUS;
  const spacing = Math.max(step, Math.ceil(Math.max(right, bottom) / MAX_DOTS_PER_AXIS));
  return {
    spacing,
    columns: Math.ceil(right / spacing - 0.5),
    rows: Math.ceil(bottom / spacing - 0.5),
  };
}
