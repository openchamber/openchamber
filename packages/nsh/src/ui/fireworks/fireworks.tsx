import { Canvas, cleanup, colorScheme, context, Path2D, reduceMotion, signal, token, untracked, View } from "nsh";
import type { CanvasRenderingContext2D, JSX } from "nsh";

import { burstOriginOf, fireworksShowDurationMs, fireworksShowFor } from "./fireworks-shows";
import type { BurstOrigin, Celebration, CelebrationOptions, FireworksShow } from "./fireworks-shows";
import { CANDY_VIEW_BOX, candyPaths, GHOST_PATHS, GHOST_VIEW_BOX } from "./halloween-drawings";
import { drawOrnamentPaths } from "./ornament-drawing";
import type { OrnamentPath } from "./ornament-drawing";
import { ORNAMENT_DRAWINGS } from "./ornaments.generated";
import { particlesOf, STREAK_TRAIL } from "./particles";
import type { Particle } from "./particles";

export { burstOriginOf, fireworksShowFor };
export type { BurstOrigin, Celebration, CelebrationOptions, FireworksShow };

const ORNAMENT_COLOR_TOKENS = ["surface-background", "surface-elevated", "surface-foreground"] as const;

const ornamentColor = (name: string): string => {
  const colorToken = ORNAMENT_COLOR_TOKENS.find((candidate) => candidate === name);
  if (colorToken === undefined) throw new Error(`Unknown fireworks ornament color token: ${name}`);
  return token(colorToken);
};

const transparent = (value: string) => {
  const hex = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(value);
  return hex ? `#${hex[1]}00` : "rgba(0,0,0,0)";
};

const paths = new Map<string, Path2D>();
const pathOf = (d: string) => {
  let path = paths.get(d);
  if (!path) {
    path = new Path2D(d);
    paths.set(d, path);
  }
  return path;
};

type ViewBox = { x: number; y: number; width: number; height: number };

function drawInViewBox(ctx: CanvasRenderingContext2D, paths: readonly OrnamentPath[], viewBox: ViewBox, width: number, height: number, alpha: number) {
  const scale = Math.min(width / viewBox.width, height / viewBox.height);
  ctx.translate((width - viewBox.width * scale) / 2, (height - viewBox.height * scale) / 2);
  ctx.scale(scale, scale);
  ctx.translate(-viewBox.x, -viewBox.y);
  drawOrnamentPaths<Path2D>(ctx, paths, pathOf, ornamentColor, alpha);
}

function drawParticle(ctx: CanvasRenderingContext2D, particle: Particle, elapsed: number, width: number, height: number) {
  const frame = particle.frame(elapsed);
  if (frame.opacity <= 0) return;
  const { box, origin, paint } = particle;
  ctx.save();
  ctx.translate((particle.burst.x / 100) * width + box.left + origin.x, (particle.burst.y / 100) * height + box.top + origin.y);
  const [a, b, c, d, e, f] = frame.matrix;
  ctx.transform(a, b, c, d, e, f);
  ctx.translate(-origin.x, -origin.y);
  ctx.globalAlpha = frame.opacity;
  switch (paint.kind) {
    case "confetti":
      ctx.fillStyle = token(paint.color);
      ctx.beginPath();
      ctx.roundRect(0, 0, paint.width, paint.height, 1);
      ctx.fill();
      break;
    case "streak": {
      const tint = token(paint.color);
      const gradient = ctx.createLinearGradient(0, 0, STREAK_TRAIL, 0);
      gradient.addColorStop(0, transparent(tint));
      gradient.addColorStop(1, tint);
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.roundRect(0, 0, STREAK_TRAIL, 2.5, 1.25);
      ctx.fill();
      ctx.shadowColor = tint;
      ctx.shadowBlur = 6;
      ctx.fillStyle = tint;
      ctx.beginPath();
      ctx.arc(STREAK_TRAIL, 1.25, 2.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "ghost":
      ctx.translate(19, 10.5);
      ctx.rotate((frame.sway * Math.PI) / 180);
      ctx.translate(-19, -10.5);
      drawInViewBox(ctx, GHOST_PATHS, GHOST_VIEW_BOX, box.width, box.height, frame.opacity);
      break;
    case "candy":
      drawInViewBox(ctx, candyPaths(token(paint.color)), CANDY_VIEW_BOX, box.width, box.height, frame.opacity);
      break;
    case "holiday": {
      const variants = ORNAMENT_DRAWINGS[paint.ornament];
      drawInViewBox(ctx, variants[paint.variant % variants.length], CANDY_VIEW_BOX, paint.size, paint.size, frame.opacity);
      break;
    }
  }
  ctx.restore();
}

export type FireworksAnimationProps = {
  active: boolean;
  burstKey: number;
  show: FireworksShow;
  testID?: string;
};

export function FireworksCanvas(props: { show: FireworksShow; elapsed: number; testID?: string }) {
  const particles = particlesOf(props.show);
  return (
    <Canvas
      testID={props.testID}
      accessibilityElementsHidden
      class="pointer-events-none absolute inset-0"
      style={{ mixBlendMode: colorScheme() === "dark" && props.show.particle !== "holiday" ? "screen" : "normal" }}
      draw={(ctx, size) => {
        const at = props.elapsed;
        for (const particle of particles) drawParticle(ctx, particle, at, size.width, size.height);
      }}
    />
  );
}

function Fireworks(props: { show: FireworksShow; testID?: string }) {
  const duration = fireworksShowDurationMs(props.show);
  const elapsed = signal(0);
  const start = performance.now();
  let frame = 0;
  const tick = () => {
    const now = performance.now() - start;
    elapsed.set(now);
    if (now < duration) frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  cleanup(() => cancelAnimationFrame(frame));
  return <FireworksCanvas testID={props.testID} show={props.show} elapsed={elapsed()} />;
}

export function FireworksAnimation(props: FireworksAnimationProps) {
  return (
    <>
      {props.active && !reduceMotion()
        ? [props.burstKey].map(() => <Fireworks show={props.show} testID={props.testID} />)
        : null}
    </>
  );
}

export type FireworksController = {
  active: () => boolean;
  burstKey: () => number;
  show: () => FireworksShow;
  triggerFireworks: (options?: CelebrationOptions) => void;
  dismissFireworks: () => void;
};

export function createFireworks(celebrationOf: (date: Date) => Celebration | null = () => null): FireworksController {
  const state = signal({ active: false, cycle: 0, show: fireworksShowFor({}, null) });
  let timer: number | null = null;
  const clearTimer = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  cleanup(clearTimer);
  return {
    active: () => state().active,
    burstKey: () => state().cycle,
    show: () => state().show,
    triggerFireworks: (options = {}) => {
      clearTimer();
      const show = fireworksShowFor(options, celebrationOf(new Date()), options.origin ?? null);
      state.set({ active: true, cycle: untracked(state).cycle + 1, show });
      timer = setTimeout(() => {
        timer = null;
        if (untracked(state).active) state.set({ ...untracked(state), active: false });
      }, fireworksShowDurationMs(show));
    },
    dismissFireworks: () => {
      clearTimer();
      if (untracked(state).active) state.set({ ...untracked(state), active: false });
    },
  };
}

const NO_FIREWORKS: Pick<FireworksController, "triggerFireworks" | "dismissFireworks"> = {
  triggerFireworks: () => {},
  dismissFireworks: () => {},
};

const FireworksContext = context<Pick<FireworksController, "triggerFireworks" | "dismissFireworks">>(NO_FIREWORKS);

export function FireworksProvider(props: { celebrationOf?: (date: Date) => Celebration | null; testID?: string; children?: JSX.Element }) {
  const fireworks = createFireworks(props.celebrationOf);
  return (
    <FireworksContext.Provider value={{ triggerFireworks: fireworks.triggerFireworks, dismissFireworks: fireworks.dismissFireworks }}>
      <View class="relative flex-1">
        {props.children}
        <FireworksAnimation active={fireworks.active()} burstKey={fireworks.burstKey()} show={fireworks.show()} testID={props.testID} />
      </View>
    </FireworksContext.Provider>
  );
}

export const useFireworksCelebration = () => FireworksContext();
