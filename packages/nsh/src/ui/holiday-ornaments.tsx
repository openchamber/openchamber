import { Canvas, Path2D, token } from "nsh";

import type { HolidayOrnament } from "./fireworks/fireworks-shows";
import { drawOrnamentPaths } from "./fireworks/ornament-drawing";
import { holidayOrnamentPaths } from "./holiday-ornaments-drawing";

export type { HolidayOrnament } from "./fireworks/fireworks-shows";

type HolidayOrnamentIconProps = {
  ornament: HolidayOrnament;
  variant: number;
  testID?: string;
};

export function HolidayOrnamentIcon(props: HolidayOrnamentIconProps) {
  return (
    <Canvas
      testID={props.testID}
      class="size-full"
      accessibilityElementsHidden
      draw={(ctx, { width, height }) => {
        const scale = Math.min(width, height) / 24;
        ctx.translate((width - 24 * scale) / 2, (height - 24 * scale) / 2);
        ctx.scale(scale, scale);
        drawOrnamentPaths<Path2D>(
          ctx, holidayOrnamentPaths(props.ornament, props.variant), (path) => new Path2D(path),
          () => token("surface-background"), 1,
        );
      }}
    />
  );
}
