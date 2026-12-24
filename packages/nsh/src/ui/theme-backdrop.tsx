import { Canvas, View, windowSize } from "nsh";
import type { CanvasRenderingContext2D, ImageAsset, Point, Size } from "nsh";

import { activeThemeBackdrop, type BackdropBackground } from "../state/theme-backdrop";
import { DOT_RADIUS, dotPatternLayout } from "./theme-backdrop-geometry";

export type ThemeBackdropProps = {
  background?: BackdropBackground;
  origin?: Point;
  testID?: string;
};

const MAX_TILE_DRAWS = 16_384;

function drawImage(cx: CanvasRenderingContext2D, size: Size, image: ImageAsset, background: BackdropBackground) {
  const { width, height } = image.size;
  if (width <= 0 || height <= 0 || size.width <= 0 || size.height <= 0) return;
  const fit = background.fit ?? "cover";
  const position = background.position ?? "center";
  const across = size.width / width;
  const down = size.height / height;
  // NSH Canvas records one operation per tile. Scale exceptionally small
  // images up by a whole multiple to keep the display list bounded.
  const scale = fit === "tile"
    ? Math.max(1, Math.ceil(Math.sqrt(across * down / MAX_TILE_DRAWS)), Math.ceil(Math.max(across, down) / MAX_TILE_DRAWS))
    : (fit === "cover" ? Math.max : Math.min)(across, down);
  const w = width * scale;
  const h = height * scale;
  const x = (size.width - w) * (position.includes("left") ? 0 : position.includes("right") ? 1 : 0.5);
  const y = (size.height - h) * (position.includes("top") ? 0 : position.includes("bottom") ? 1 : 0.5);
  if (fit !== "tile") {
    cx.drawImage(image, x, y, w, h);
    return;
  }
  for (let top = (y % h + h) % h - h; top < size.height; top += h) {
    for (let left = (x % w + w) % w - w; left < size.width; left += w) {
      cx.drawImage(image, left, top, w, h);
    }
  }
}

function drawPattern(cx: CanvasRenderingContext2D, size: Size, pattern: NonNullable<BackdropBackground["pattern"]>) {
  const step = pattern.size ?? 32;
  if (step <= 0) return;
  if (pattern.kind === "grid") {
    cx.fillStyle = pattern.color;
    for (let y = 0; y < size.height; y += step) cx.fillRect(0, y, size.width, 1);
    for (let x = 0; x < size.width; x += step) cx.fillRect(x, 0, 1, size.height);
    return;
  }

  const { spacing, columns, rows } = dotPatternLayout(size, step);
  for (let row = 0; row < rows; row++) {
    const y = (row + 0.5) * spacing;
    for (let column = 0; column < columns; column++) {
      const x = (column + 0.5) * spacing;
      const dot = cx.createRadialGradient(x, y, 1, x, y, DOT_RADIUS);
      dot.addColorStop(0, pattern.color);
      dot.addColorStop(1, "transparent");
      cx.fillStyle = dot;
      cx.fillRect(x - DOT_RADIUS, y - DOT_RADIUS, DOT_RADIUS * 2, DOT_RADIUS * 2);
    }
  }
}

export function ThemeBackdrop(props: ThemeBackdropProps = {}) {
  return () => {
    const background = props.background ?? activeThemeBackdrop();
    const image = background?.image;
    const pattern = background?.pattern;
    const dim = Math.round((background?.dim ?? 0) * 100) / 100;
    return (
      <View
        testID={props.testID}
        accessibilityElementsHidden
        class={`pointer-events-none absolute ${props.origin ? "" : "inset-y-0 end-0"}`}
        style={props.origin
          ? { left: -props.origin.x, top: -props.origin.y, ...windowSize() }
          : { width: windowSize().width }}
      >
        {image && background ? (
          <Canvas class="absolute inset-0" draw={(cx, size) => drawImage(cx, size, image, background)} />
        ) : null}
        {dim > 0 ? (
          <View
            class="absolute inset-0 bg-surface-background"
            style={{ opacity: dim, backgroundColor: background?.dimColor }}
          />
        ) : null}
        {pattern ? <Canvas class="absolute inset-0" draw={(cx, size) => drawPattern(cx, size, pattern)} /> : null}
      </View>
    );
  };
}
