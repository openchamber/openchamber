import type { HolidayOrnament } from "./fireworks/fireworks-shows";
import type { OrnamentPath } from "./fireworks/ornament-drawing";
import { ORNAMENT_DRAWINGS } from "./fireworks/ornaments.generated";

export function holidayOrnamentPaths(ornament: HolidayOrnament, variant: number): readonly OrnamentPath[] {
  const variants: readonly (readonly OrnamentPath[])[] = ORNAMENT_DRAWINGS[ornament];
  const paths = variants.length === 1 ? variants[0] : variants[variant % variants.length];
  if (paths) {
    return paths.map((path) => path.strokeWidth === 0 ? { ...path, stroke: undefined } : path);
  }
  return variants[0].map((path, index) => ({
    ...path,
    fill: variants.every((drawing) => drawing[index].fill === path.fill) ? path.fill : undefined,
    stroke: path.strokeWidth !== 0 && variants.every((drawing) => drawing[index].stroke === path.stroke)
      ? path.stroke
      : undefined,
  }));
}
