import { cleanup, effect, reduceMotion, signal, untracked } from "nsh";
import type { Accessor } from "nsh";

import { STANDARD_EASING } from "./size-transition";

export const RING_MS = 300;

export type RingFrame<Tone> = { readonly percent: number; readonly tone: Tone; readonly under: Tone; readonly mix: number };

const curve = (t: number, a: number, b: number) => 3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t ** 2 * b + t ** 3;

export function standardEase(progress: number): number {
  const [x1, y1, x2, y2] = STANDARD_EASING;
  let low = 0;
  let high = 1;
  for (let step = 0; step < 20; step++) {
    const middle = (low + high) / 2;
    if (curve(middle, x1, x2) < progress) low = middle;
    else high = middle;
  }
  return curve((low + high) / 2, y1, y2);
}

export function createRingTransition<Tone>(percent: () => number | null, tone: () => Tone): Accessor<RingFrame<Tone> | null> {
  const settled = (): RingFrame<Tone> | null => {
    const value = percent();
    return value === null ? null : { percent: value, tone: tone(), under: tone(), mix: 1 };
  };
  const shown = signal(untracked(settled));
  let frame: ReturnType<typeof requestAnimationFrame> | undefined;
  const stop = () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
  };
  effect(() => {
    const target = settled();
    const from = untracked(shown);
    stop();
    if (from?.percent === target?.percent && from?.tone === target?.tone && from?.mix === 1) return;
    if (!target || !from || untracked(reduceMotion)) {
      shown.set(target);
      return;
    }
    const under = from.mix < 0.5 ? from.under : from.tone;
    let started: number | undefined;
    const step = (time: number) => {
      started ??= time;
      const eased = time - started >= RING_MS ? 1 : standardEase((time - started) / RING_MS);
      shown.set({ percent: from.percent + (target.percent - from.percent) * eased, tone: target.tone, under, mix: eased });
      frame = eased < 1 ? requestAnimationFrame(step) : undefined;
    };
    frame = requestAnimationFrame(step);
  });
  cleanup(stop);
  return shown;
}
