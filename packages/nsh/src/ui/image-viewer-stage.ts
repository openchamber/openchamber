import { createMotion } from "nsh";
import type { Point } from "nsh";

import type { ImageView } from "@/components/chat/message/imageViewerMath";
import { springEase } from "@/lib/motion/springs";

const SETTLE_MS = 320;
const KEYFRAME_STEPS = 20;
const settleEase = springEase({ duration: 0.32, bounce: 0 });

const sampled = (from: number, to: number) =>
  Array.from({ length: KEYFRAME_STEPS + 1 }, (_, step) => from + (to - from) * settleEase(step / KEYFRAME_STEPS));

export function createImageStage() {
  const motion = createMotion({ initial: { opacity: 1 } });
  let shown: ImageView = { scale: 1, x: 0, y: 0 };
  const show = (view: ImageView) => {
    shown = view;
    motion.stop();
    motion.translateX.set(view.x);
    motion.translateY.set(view.y);
    motion.scale.set(view.scale);
  };
  const same = (view: ImageView) => view.scale === shown.scale && view.x === shown.x && view.y === shown.y;
  return {
    transform: motion.transform,
    view: () => shown,
    show,
    follow: (view: ImageView) => { if (!same(view)) show(view); },
    settle: (view: ImageView) => {
      if (same(view)) return;
      const from = shown;
      shown = view;
      void motion.play({
        duration: SETTLE_MS,
        easing: "linear",
        keyframes: { translateX: sampled(from.x, view.x), translateY: sampled(from.y, view.y), scale: sampled(from.scale, view.scale) },
      });
    },
  };
}

export type ImageStage = ReturnType<typeof createImageStage>;

export function createShift() {
  const motion = createMotion({ initial: { opacity: 1 } });
  return {
    style: motion.style,
    place: ({ x, y, opacity = 1 }: Point & { opacity?: number }) => {
      motion.stop();
      motion.translateX.set(x);
      motion.translateY.set(y);
      motion.opacity.set(opacity);
    },
    slide: (from: number, to: number) => motion.play({ duration: SETTLE_MS, easing: "linear", keyframes: { translateX: sampled(from, to) } }),
    fade: (from: number, to: number) => motion.play({ duration: SETTLE_MS, easing: "linear", keyframes: { opacity: sampled(from, to) } }),
  };
}
