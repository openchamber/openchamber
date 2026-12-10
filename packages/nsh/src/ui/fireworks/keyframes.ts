export type Easing = (x: number) => number;

export function cubicBezier(x1: number, y1: number, x2: number, y2: number): Easing {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;
  const slopeX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  const solve = (x: number) => {
    let t = x;
    for (let i = 0; i < 8; i++) {
      const error = sampleX(t) - x;
      if (Math.abs(error) < 1e-7) return t;
      const slope = slopeX(t);
      if (Math.abs(slope) < 1e-6) break;
      t -= error / slope;
    }
    let lo = 0;
    let hi = 1;
    t = x;
    while (lo < hi) {
      const value = sampleX(t);
      if (Math.abs(value - x) < 1e-7) return t;
      if (x > value) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
      if (hi - lo < 1e-9) break;
    }
    return t;
  };
  return (x) => (x <= 0 ? 0 : x >= 1 ? 1 : sampleY(solve(x)));
}

export const EASE = cubicBezier(0.25, 0.1, 0.25, 1);
export const EASE_IN_OUT = cubicBezier(0.42, 0, 0.58, 1);
export const EASE_OUT = cubicBezier(0, 0, 0.58, 1);

export type Keyframe = { at: number; value: number[]; easing?: Easing };

export function sampleTrack(track: readonly Keyframe[], progress: number, fallback: Easing): number[] {
  if (progress <= track[0].at) return track[0].value;
  for (let i = 0; i < track.length - 1; i++) {
    const from = track[i];
    const to = track[i + 1];
    if (progress <= to.at) {
      const local = (progress - from.at) / (to.at - from.at);
      const eased = (from.easing ?? fallback)(local);
      return from.value.map((start, index) => start + (to.value[index] - start) * eased);
    }
  }
  return track[track.length - 1].value;
}

export type CssAnimation = {
  duration: number;
  delay: number;
  easing: Easing;
  tracks: Record<string, Keyframe[]>;
  base: Record<string, number[]>;
};

export function sampleAnimation(animation: CssAnimation, elapsedMs: number): Record<string, number[]> {
  const local = elapsedMs - animation.delay;
  if (local < 0) return animation.base;
  const progress = Math.min(1, local / animation.duration);
  return Object.fromEntries(Object.entries(animation.tracks).map(([name, track]) => [name, sampleTrack(track, progress, animation.easing)]));
}
