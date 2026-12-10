export type OrnamentShape = {
  d: string;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  cap?: string;
  join?: string;
  opacity?: number;
  strokeOpacity?: number;
  rotate?: number[][];
};

export type OrnamentDrawing = OrnamentShape[];

type ShapeContext<Path> = {
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: unknown;
  lineCap: unknown;
  lineJoin: unknown;
  globalAlpha: unknown;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
  fill(path: Path): void;
  stroke(path: Path): void;
};

const resolveColor = (color: string, resolve: (name: string) => string) => {
  const variable = /^var\(--([\w-]+)\)$/.exec(color);
  return variable ? resolve(variable[1]) : color;
};

export function drawShapes<Path>(
  ctx: ShapeContext<Path>,
  shapes: readonly OrnamentShape[],
  makePath: (d: string) => Path,
  resolve: (name: string) => string,
  alpha: number,
) {
  for (const shape of shapes) {
    ctx.save();
    for (const [angle, cx, cy] of shape.rotate ?? []) {
      ctx.translate(cx, cy);
      ctx.rotate((angle * Math.PI) / 180);
      ctx.translate(-cx, -cy);
    }
    const path = makePath(shape.d);
    const opacity = alpha * (shape.opacity ?? 1);
    const fill = shape.fill ?? "#000";
    if (fill !== "none") {
      ctx.globalAlpha = opacity;
      ctx.fillStyle = resolveColor(fill, resolve);
      ctx.fill(path);
    }
    if (shape.stroke && shape.stroke !== "none") {
      ctx.globalAlpha = opacity * (shape.strokeOpacity ?? 1);
      ctx.strokeStyle = resolveColor(shape.stroke, resolve);
      ctx.lineWidth = shape.strokeWidth ?? 1;
      ctx.lineCap = shape.cap ?? "butt";
      ctx.lineJoin = shape.join ?? "miter";
      ctx.stroke(path);
    }
    ctx.restore();
  }
}
