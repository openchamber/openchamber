import { Canvas, Path2D, token, View } from "nsh";

import { STEER_OUTLINE_DASHARRAY, STEER_OUTLINE_STROKE, steerOutlinePath } from "@/components/chat/message/steerOutlinePath";
import type { RoundedBox } from "@/hooks/useRoundedBox";

export type SteerWaitOutlineProps = {
  roundedBox?: RoundedBox | null;
  testID?: string;
};

const dashPattern = STEER_OUTLINE_DASHARRAY.split(" ").map(Number);

function dashScale(box: RoundedBox, pathLength: number): number {
  const width = box.width - STEER_OUTLINE_STROKE;
  const height = box.height - STEER_OUTLINE_STROKE;
  const limit = Math.max(0, Math.min(width, height) / 2);
  const radiusTotal = [box.topLeft, box.topRight, box.bottomRight, box.bottomLeft].reduce(
    (total, radius) => total + Math.min(limit, Math.max(0, radius - STEER_OUTLINE_STROKE / 2)),
    0,
  );
  const perimeter = 2 * (Math.abs(width) + Math.abs(height)) + (Math.PI / 2 - 2) * radiusTotal;
  return perimeter / pathLength;
}

export function SteerWaitOutline(props: SteerWaitOutlineProps = {}) {
  return () => {
    const box = props.roundedBox;
    const outline = box && box.width > 0 && box.height > 0 ? steerOutlinePath(box) : null;
    return (
      <View
        testID={props.testID}
        accessibilityElementsHidden
        class="pointer-events-none absolute -inset-px overflow-visible text-foreground"
        style={{
          width: box?.width,
          height: box?.height,
          borderTopLeftRadius: box?.topLeft,
          borderTopRightRadius: box?.topRight,
          borderBottomRightRadius: box?.bottomRight,
          borderBottomLeftRadius: box?.bottomLeft,
        }}
      >
        {box && outline ? (
          <Canvas
            testID={props.testID ? `${props.testID}-stroke` : undefined}
            accessibilityElementsHidden
            class="pointer-events-none absolute inset-0"
            draw={(ctx) => {
              const scale = dashScale(box, outline.pathLength);
              ctx.strokeStyle = token("foreground");
              ctx.globalAlpha = 0.28;
              ctx.lineWidth = STEER_OUTLINE_STROKE;
              ctx.setLineDash(dashPattern.map((length) => length * scale));
              ctx.stroke(new Path2D(outline.d));
            }}
          />
        ) : null}
      </View>
    );
  };
}
