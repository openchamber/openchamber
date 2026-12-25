import { batch, signal, untracked } from "nsh";
import type { Accessor } from "nsh";

import { GROW_DURATION_S, HeightMotion, heightFrameStyle, motionFrames, prefersReducedMotion, type MotionPlace } from "../ui/motion/height-motion";
import type { FrameLoop } from "@/lib/motion/springLoop";

const LAST_BLOCK_MS = 600;
const LONGEST_STEP_MS = 25;

type Size = { readonly width: number; readonly height: number };

type BlockSize = Size & { readonly index: number };
type Growth = { readonly motion: HeightMotion; readonly block: number | null };

export type GrowingText = {
  readonly style: Accessor<ReturnType<typeof heightFrameStyle> | { height: number; overflow: "hidden" }>;
  readonly block: Accessor<{ index: number; height: number; feather: number } | null>;
  readonly laidOut: (size: Size) => void;
  readonly blockLaidOut: (block: BlockSize) => void;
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
  const growth = signal<Growth | null>(null);
  const held = signal<number | null>(null);
  let key: string | null = null;
  let live = false;
  let last: Size | null = null;
  let lastBlock: BlockSize | null = null;
  let blockLanded = false;
  let release: ReturnType<typeof setTimeout> | undefined;

  const streaming = () => live || release !== undefined;
  const land = () => untracked(growth)?.motion.finish();
  const letGo = () => {
    clearTimeout(release);
    release = undefined;
    held.set(null);
  };
  const reset = () => {
    land();
    letGo();
    last = null;
    lastBlock = null;
    blockLanded = false;
  };
  const grow = (from: number, block: number | null) => {
    let place: MotionPlace | null | undefined = options.place ? undefined : null;
    const shown = block === null ? 0 : from;
    const motion: HeightMotion = new HeightMotion({
      from,
      open: true,
      durationS: GROW_DURATION_S,
      fold: false,
      natural: () => (block === null ? last : lastBlock)?.height ?? 0,
      place: () => place,
      onRest: () => {
        blockLanded = block !== null;
        growth.set(null);
        held.set(streaming() ? last?.height ?? null : null);
      },
      loop: withoutCatchingUp(options.loop ?? motionFrames),
    });
    batch(() => {
      growth.set({ motion, block });
      if (block !== null) held.set(null);
    });
    void options.place?.().then((found) => {
      place = found && { ...found, top: found.top - shown };
      if (!found) motion.finish();
    }, () => motion.finish());
  };

  return {
    style: () => {
      const moving = growth();
      if (moving?.block === null) return heightFrameStyle(moving.motion.frame());
      const height = moving || options.still() ? null : held();
      return height === null ? undefined : { height, overflow: "hidden" as const };
    },
    block: () => {
      const moving = growth();
      const frame = moving && moving.block !== null ? moving.motion.frame() : null;
      return moving && moving.block !== null && frame ? { index: moving.block, height: frame.height, feather: frame.feather } : null;
    },
    laidOut(size) {
      const before = last;
      last = size;
      if (!streaming()) return;
      if (untracked(growth)) {
        if (before && before.width !== size.width) land();
        return;
      }
      const grew = before !== null && before.width === size.width && size.height - before.height >= 1;
      if (grew && !blockLanded && !options.still() && !prefersReducedMotion()) grow(before.height, null);
      else held.set(size.height);
      blockLanded = false;
    },
    blockLaidOut(block) {
      const before = lastBlock;
      lastBlock = block;
      const moving = untracked(growth);
      const landPassed = () => {
        if (moving?.block != null && moving.block !== block.index) land();
      };
      if (!streaming() || !before || before.width !== block.width || options.still() || prefersReducedMotion()) return landPassed();
      const added = block.index - before.index;
      if (added !== 0 && added !== 1) {
        if (moving?.block != null) {
          const from = last?.height ?? 0;
          batch(() => {
            land();
            blockLanded = false;
            grow(from, null);
          });
        }
        return;
      }
      if (moving && added === 0 && (moving.block !== null || moving.motion.moving)) return;
      const from = added === 0 ? before.height : 0;
      if (block.height - from < 1) return landPassed();
      batch(() => {
        land();
        blockLanded = false;
        grow(from, block.index);
      });
    },
    row(nextKey, nextLive) {
      if (nextKey !== key) {
        reset();
        key = nextKey;
      } else if (live && !nextLive) {
        clearTimeout(release);
        release = setTimeout(() => {
          release = undefined;
          if (!untracked(growth)) held.set(null);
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
