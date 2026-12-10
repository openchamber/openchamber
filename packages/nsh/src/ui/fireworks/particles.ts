import { cubicBezier, EASE, EASE_IN_OUT, EASE_OUT, sampleAnimation } from "./keyframes";
import type { CssAnimation } from "./keyframes";
import { holidayOrnamentScale } from "./fireworks-shows";
import type { FireworksBurst, FireworksColor, FireworksShow, HolidayOrnament } from "./fireworks-shows";

export const SALUTE_DURATION_MS = 1300;
export const CONFETTI_DURATION_MS = 1900;
export const GHOST_DURATION_MS = 1900;
export const CANDY_DURATION_MS = 1300;
export const HOLIDAY_DURATION_MS = 2100;
export const STREAK_TRAIL = 38;
const GHOST_SWAY_MS = 380;
const GHOST_SWAYS = 5;

const SALUTE_COUNT = 12;
const CONFETTI_COUNT = 22;
const CONFETTI_CUTS = [
  { width: 11, height: 5 },
  { width: 7, height: 7 },
  { width: 14, height: 4 },
  { width: 9, height: 5 },
] as const;
const GHOST_ANGLES = [-155, -115, -65, -25].map((degrees) => (degrees * Math.PI) / 180);
const CANDY_COUNT = 6;
const HOLIDAY_COUNT = 18;

const ringVectors = (count: number, step: number) =>
  Array.from({ length: count }, (_, index) => {
    const angle = (Math.PI * 2 * index) / count;
    return { x: Math.cos(angle), y: Math.sin(angle), delay: index * step };
  });

const SALUTE_VECTORS = ringVectors(SALUTE_COUNT, 18);
const CANDY_VECTORS = ringVectors(CANDY_COUNT, 40);

const noise = (n: number) => {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

const CONFETTI_PIECES = Array.from({ length: CONFETTI_COUNT }, (_, index) => {
  const angle = -Math.PI / 2 + (noise(index + 1) - 0.5) * Math.PI * 1.6;
  const speed = 0.55 + noise(index + 7) * 0.6;
  return {
    x: Math.cos(angle) * speed,
    y: Math.sin(angle) * speed,
    cut: CONFETTI_CUTS[index % CONFETTI_CUTS.length],
    spin: Math.round((noise(index + 13) - 0.5) * 720),
    flip: Math.round(360 + noise(index + 19) * 540),
    fall: Math.round(140 + noise(index + 23) * 120),
    drift: Math.round((noise(index + 29) - 0.5) * 60),
    delay: Math.floor(noise(index + 31) * 90),
  };
});

const HOLIDAY_PIECES = Array.from({ length: HOLIDAY_COUNT }, (_, index) => {
  const angle = -Math.PI / 2 + (noise(index + 1) - 0.5) * Math.PI * 1.6;
  const speed = 0.55 + noise(index + 7) * 0.6;
  return {
    x: Math.cos(angle) * speed,
    y: Math.sin(angle) * speed,
    size: Math.round(12 + noise(index + 3) * 8),
    spin: Math.round((noise(index + 13) - 0.5) * 360),
    flip: Math.round(noise(index + 19) * 360),
    fall: Math.round(140 + noise(index + 23) * 120),
    drift: Math.round((noise(index + 29) - 0.5) * 60),
    delay: Math.floor(noise(index + 31) * 90),
  };
});

export type Matrix = [number, number, number, number, number, number];

const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

const rad = (degrees: number) => (degrees * Math.PI) / 180;

type Step =
  | ["translate", number, number]
  | ["rotate", number]
  | ["rotateX", number]
  | ["rotateY", number]
  | ["scale", number]
  | ["scaleX", number];

const stepMatrix = (step: Step): Matrix => {
  switch (step[0]) {
    case "translate":
      return [1, 0, 0, 1, step[1], step[2]];
    case "rotate": {
      const a = rad(step[1]);
      return [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0];
    }
    case "rotateX":
      return [1, 0, 0, Math.cos(rad(step[1])), 0, 0];
    case "rotateY":
      return [Math.cos(rad(step[1])), 0, 0, 1, 0, 0];
    case "scale":
      return [step[1], 0, 0, step[1], 0, 0];
    case "scaleX":
      return [step[1], 0, 0, 1, 0, 0];
  }
};

export const cssMatrix = (steps: readonly Step[]): Matrix => steps.reduce<Matrix>((m, step) => multiply(m, stepMatrix(step)), [1, 0, 0, 1, 0, 0]);

export type ParticlePaint =
  | { kind: "confetti"; color: FireworksColor; width: number; height: number }
  | { kind: "holiday"; ornament: HolidayOrnament; variant: number; size: number }
  | { kind: "streak"; color: FireworksColor }
  | { kind: "ghost" }
  | { kind: "candy"; color: FireworksColor };

export type ParticleFrame = {
  matrix: Matrix;
  opacity: number;
  sway: number;
};

export type Particle = {
  burst: FireworksBurst;
  box: { left: number; top: number; width: number; height: number };
  origin: { x: number; y: number };
  paint: ParticlePaint;
  frame: (elapsedMs: number) => ParticleFrame;
};

const center = (width: number, height: number) => ({ x: width / 2, y: height / 2 });

const confettiLike = (
  burst: FireworksBurst,
  piece: { x: number; y: number; spin: number; flip: number; fall: number; drift: number; delay: number },
  width: number,
  height: number,
  duration: number,
  flipAxis: "rotateX" | "rotateY",
  paint: ParticlePaint,
): Particle => {
  const X = piece.x * burst.radius;
  const Y = piece.y * burst.radius;
  const animation: CssAnimation = {
    duration,
    delay: burst.delay + piece.delay,
    easing: EASE,
    base: { transform: [-width / 2, -height / 2, 0, 0, 0.5], opacity: [0] },
    tracks: {
      transform: [
        { at: 0, value: [-width / 2, -height / 2, 0, 0, 0.5], easing: cubicBezier(0.1, 0.75, 0.3, 1) },
        { at: 0.35, value: [-width / 2 + X, -height / 2 + Y, piece.spin * 0.35, piece.flip * 0.35, 1], easing: cubicBezier(0.4, 0, 0.8, 0.6) },
        { at: 1, value: [-width / 2 + X + piece.drift, -height / 2 + Y + piece.fall, piece.spin, piece.flip, 1] },
      ],
      opacity: [
        { at: 0, value: [0], easing: cubicBezier(0.1, 0.75, 0.3, 1) },
        { at: 0.06, value: [1] },
        { at: 0.8, value: [1] },
        { at: 1, value: [0] },
      ],
    },
  };
  return {
    burst,
    box: { left: 0, top: 0, width, height },
    origin: center(width, height),
    paint,
    frame: (elapsed) => {
      const sample = sampleAnimation(animation, elapsed);
      const [tx, ty, spin, flip, scale] = sample.transform;
      return {
        matrix: cssMatrix([["translate", tx, ty], ["rotate", spin], [flipAxis, flip], ["scale", scale]]),
        opacity: sample.opacity[0],
        sway: 0,
      };
    },
  };
};

const streak = (burst: FireworksBurst, vector: { x: number; y: number; delay: number }, color: FireworksColor): Particle => {
  const X = vector.x * burst.radius;
  const Y = vector.y * burst.radius;
  const angle = Math.round((Math.atan2(vector.y, vector.x) * 180) / Math.PI);
  const animation: CssAnimation = {
    duration: SALUTE_DURATION_MS,
    delay: burst.delay + vector.delay,
    easing: cubicBezier(0.12, 0.7, 0.3, 1),
    base: { transform: [0, 0, 0.1], opacity: [0] },
    tracks: {
      transform: [
        { at: 0, value: [0, 0, 0.1] },
        { at: 0.55, value: [X * 0.9, Y * 0.9, 1] },
        { at: 1, value: [X, Y + 30, 0.15] },
      ],
      opacity: [
        { at: 0, value: [0] },
        { at: 0.06, value: [1] },
        { at: 0.55, value: [1] },
        { at: 1, value: [0] },
      ],
    },
  };
  return {
    burst,
    box: { left: -STREAK_TRAIL, top: -1.25, width: STREAK_TRAIL, height: 2.5 },
    origin: { x: STREAK_TRAIL, y: 1.25 },
    paint: { kind: "streak", color },
    frame: (elapsed) => {
      const sample = sampleAnimation(animation, elapsed);
      const [tx, ty, scaleX] = sample.transform;
      return { matrix: cssMatrix([["translate", tx, ty], ["rotate", angle], ["scaleX", scaleX]]), opacity: sample.opacity[0], sway: 0 };
    },
  };
};

export const ghostSway = (localMs: number): number => {
  if (localMs < 0 || localMs >= GHOST_SWAY_MS * GHOST_SWAYS) return 0;
  const iteration = Math.floor(localMs / GHOST_SWAY_MS);
  const progress = (localMs - iteration * GHOST_SWAY_MS) / GHOST_SWAY_MS;
  const eased = EASE_IN_OUT(iteration % 2 === 0 ? progress : 1 - progress);
  return -10 + 20 * eased;
};

const ghost = (burst: FireworksBurst, angle: number, index: number): Particle => {
  const X = Math.cos(angle) * burst.radius;
  const Y = Math.sin(angle) * burst.radius * 1.3;
  const delay = burst.delay + index * 70;
  const animation: CssAnimation = {
    duration: GHOST_DURATION_MS,
    delay,
    easing: cubicBezier(0.2, 0.7, 0.3, 1),
    base: { transform: [-19, -21, 0.3], opacity: [0] },
    tracks: {
      transform: [
        { at: 0, value: [-19, -21, 0.3] },
        { at: 1, value: [-19 + X, -21 + Y, 1] },
      ],
      opacity: [
        { at: 0, value: [0] },
        { at: 0.15, value: [1] },
        { at: 0.75, value: [0.95] },
        { at: 1, value: [0] },
      ],
    },
  };
  return {
    burst,
    box: { left: 0, top: 0, width: 38, height: 42 },
    origin: center(38, 42),
    paint: { kind: "ghost" },
    frame: (elapsed) => {
      const sample = sampleAnimation(animation, elapsed);
      const [tx, ty, scale] = sample.transform;
      return { matrix: cssMatrix([["translate", tx, ty], ["scale", scale]]), opacity: sample.opacity[0], sway: ghostSway(elapsed - delay) };
    },
  };
};

const candy = (burst: FireworksBurst, vector: { x: number; y: number; delay: number }, color: FireworksColor): Particle => {
  const X = vector.x * burst.radius * 0.8;
  const Y = vector.y * burst.radius * 0.6;
  const animation: CssAnimation = {
    duration: CANDY_DURATION_MS,
    delay: burst.delay + vector.delay,
    easing: EASE_OUT,
    base: { transform: [-11, -11, 0, 0.3], opacity: [0] },
    tracks: {
      transform: [
        { at: 0, value: [-11, -11, 0, 0.4] },
        { at: 0.55, value: [-11 + X, -11 + Y, 220, 1] },
        { at: 1, value: [-11 + X * 1.2, -11 + Y + 80, 400, 0.9] },
      ],
      opacity: [
        { at: 0, value: [0] },
        { at: 0.1, value: [1] },
        { at: 0.55, value: [1] },
        { at: 1, value: [0] },
      ],
    },
  };
  return {
    burst,
    box: { left: 0, top: 0, width: 22, height: 22 },
    origin: center(22, 22),
    paint: { kind: "candy", color },
    frame: (elapsed) => {
      const sample = sampleAnimation(animation, elapsed);
      const [tx, ty, spin, scale] = sample.transform;
      return { matrix: cssMatrix([["translate", tx, ty], ["rotate", spin], ["scale", scale]]), opacity: sample.opacity[0], sway: 0 };
    },
  };
};

export function particlesOf(show: FireworksShow): Particle[] {
  return show.bursts.flatMap((burst, burstIndex) => {
    if (show.particle === "salute") return SALUTE_VECTORS.map((vector) => streak(burst, vector, burst.colorVar));
    if (show.particle === "ghost") {
      return [
        ...GHOST_ANGLES.map((angle, index) => ghost(burst, angle, index)),
        ...CANDY_VECTORS.map((vector) => candy(burst, vector, burst.colorVar)),
      ];
    }
    if (show.particle === "holiday") {
      return HOLIDAY_PIECES.map((piece, index) => {
        const ornament = show.ornaments[index % show.ornaments.length];
        const size = Math.round(piece.size * holidayOrnamentScale(ornament));
        return confettiLike(burst, piece, size, size, HOLIDAY_DURATION_MS, "rotateY", { kind: "holiday", ornament, variant: index + burstIndex, size });
      });
    }
    const offset = Math.max(0, show.palette.indexOf(burst.colorVar));
    return CONFETTI_PIECES.map((piece, index) =>
      confettiLike(burst, piece, piece.cut.width, piece.cut.height, CONFETTI_DURATION_MS, "rotateX", {
        kind: "confetti",
        color: show.palette[(index + offset) % show.palette.length],
        width: piece.cut.width,
        height: piece.cut.height,
      }),
    );
  });
}
