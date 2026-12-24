import { signal, untracked } from "nsh";
import type { Accessor } from "nsh";

import { GROW_DURATION_S, HeightMotion, heightFrameStyle, motionFrames, prefersReducedMotion, type MotionPlace } from "../ui/motion/height-motion";
import type { FrameLoop } from "@/lib/motion/springLoop";

const LAST_BLOCK_MS = 600;
const LONGEST_STEP_MS = 25;

type Size = { readonly width: number; readonly height: number };

type GrowingText = {
  readonly style: Accessor<ReturnType<typeof heightFrameStyle> | { height: number; overflow: "hidden" }>;
  readonly laidOut: (size: Size) => void;
  readonly row: (key: string, live: boolean) => void;
  readonly dispose: () => void;
};

const withoutCatchingUp = (loop: FrameLoop): FrameLoop => {
  let real = 0;
  let shown = 0;
  return {
    request: (task) => loop.request({
      read: (time) => {
        shown = real === 0 ? time : shown + Math.min(LONGEST_STEP_MS, time - real);
        real = time;
        task.read?.(shown);
      },
      write: () => task.write?.(shown),
    }),
  };
};

export function createGrowingText(options: {
  still: () => boolean;
  place?: () => Promise<MotionPlace | null>;
  loop?: FrameLoop;
}): GrowingText {
  const motion = signal<HeightMotion | null>(null);
  const held = signal<number | null>(null);
  let key: string | null = null;
  let live = false;
  let last: Size | null = null;
  let release: ReturnType<typeof setTimeout> | undefined;

  const land = () => untracked(motion)?.finish();
  const letGo = () => {
    clearTimeout(release);
    release = undefined;
    held.set(null);
  };
  const reset = () => {
    land();
    letGo();
    last = null;
  };
  const grow = (from: number) => {
    let place: MotionPlace | null | undefined = options.place ? undefined : null;
    const growing = new HeightMotion({
      from,
      open: true,
      durationS: GROW_DURATION_S,
      fold: false,
      natural: () => last?.height ?? 0,
      place: () => place,
      onRest: () => {
        motion.set(null);
        held.set(live || release !== undefined ? last?.height ?? null : null);
      },
      loop: withoutCatchingUp(options.loop ?? motionFrames),
    });
    motion.set(growing);
    void options.place?.().then((found) => {
      place = found;
      if (!found) growing.finish();
    }, () => growing.finish());
  };

  return {
    style: () => {
      const moving = motion();
      if (moving) return heightFrameStyle(moving.frame());
      const height = options.still() ? null : held();
      return height === null ? undefined : { height, overflow: "hidden" as const };
    },
    laidOut(size) {
      const before = last;
      last = size;
      const streaming = live || release !== undefined;
      if (!streaming) return;
      const grew = before !== null && before.width === size.width && size.height - before.height >= 1;
      if (untracked(motion)) {
        if (before?.width !== size.width) land();
        return;
      }
      if (grew && !options.still() && !prefersReducedMotion()) grow(before.height);
      else held.set(size.height);
    },
    row(nextKey, nextLive) {
      if (nextKey !== key) {
        reset();
        key = nextKey;
      } else if (live && !nextLive) {
        clearTimeout(release);
        release = setTimeout(() => {
          release = undefined;
          if (!untracked(motion)) held.set(null);
        }, LAST_BLOCK_MS);
      } else if (nextLive && release !== undefined) {
        clearTimeout(release);
        release = undefined;
      }
      live = nextLive;
    },
    dispose: reset,
  };
}
