export type OrnamentPath = {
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

export type OrnamentDrawing = OrnamentPath[];

type OrnamentCanvas<Path> = {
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

export function drawOrnamentPaths<Path>(
  ctx: OrnamentCanvas<Path>,
  paths: readonly OrnamentPath[],
  makePath: (d: string) => Path,
  resolve: (name: string) => string,
  alpha: number,
) {
  for (const ornamentPath of paths) {
    ctx.save();
    for (const [angle, cx, cy] of ornamentPath.rotate ?? []) {
      ctx.translate(cx, cy);
      ctx.rotate((angle * Math.PI) / 180);
      ctx.translate(-cx, -cy);
    }
    const path = makePath(ornamentPath.d);
    const opacity = alpha * (ornamentPath.opacity ?? 1);
    const fill = ornamentPath.fill ?? "#000";
    if (fill !== "none") {
      ctx.globalAlpha = opacity;
      ctx.fillStyle = resolveColor(fill, resolve);
      ctx.fill(path);
    }
    if (ornamentPath.stroke && ornamentPath.stroke !== "none") {
      ctx.globalAlpha = opacity * (ornamentPath.strokeOpacity ?? 1);
      ctx.strokeStyle = resolveColor(ornamentPath.stroke, resolve);
      ctx.lineWidth = ornamentPath.strokeWidth ?? 1;
      ctx.lineCap = ornamentPath.cap ?? "butt";
      ctx.lineJoin = ornamentPath.join ?? "miter";
      ctx.stroke(path);
    }
    ctx.restore();
  }
}
