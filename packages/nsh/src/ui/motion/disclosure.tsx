import { batch, cleanup, effect, signal, untracked, View } from "nsh";
import type { Accessor, JSX } from "nsh";

import { FOLD_DURATION_S, HeightMotion, heightFrameStyle, motionFrames, prefersReducedMotion, type HeightFrame } from "./height-motion";

type BodyMotion = { readonly frame: Accessor<HeightFrame | null>; show(): void; hide(): void; finish(): void };
type BodyMotionOptions = { from: number; open: boolean; natural: () => number; onRest: (open: boolean) => void };

const WAIT_MS = 600;

const easeOut = (progress: number): number => {
  if (progress >= 1) return 1;
  let low = 0;
  let high = 1;
  for (let step = 0; step < 20; step += 1) {
    const t = (low + high) / 2;
    const x = 3 * (1 - t) * t * t * 0.58 + t * t * t;
    if (x < progress) low = t;
    else high = t;
  }
  const t = (low + high) / 2;
  return 3 * (1 - t) * t * t + t * t * t;
};

function easedHeight(options: BodyMotionOptions, durationMs: number): BodyMotion {
  const frame = signal<HeightFrame | null>({ height: options.from, feather: 0 });
  let from = options.from;
  let height = options.from;
  let opening = options.open;
  let asked: number | null = null;
  let started: number | null = null;
  let done = false;
  let cancel: (() => void) | null = null;
  const land = () => {
    if (done) return;
    done = true;
    cancel?.();
    batch(() => {
      frame.set(opening ? null : { height: 0, feather: 0 });
      options.onRest(opening);
    });
  };
  const task = {
    write: (time: number) => {
      cancel = null;
      if (done) return;
      asked ??= time;
      const natural = options.natural();
      if (opening && natural < 1 && time - asked < WAIT_MS) {
        cancel = motionFrames.request(task);
        return;
      }
      started ??= time;
      const progress = (time - started) / durationMs;
      if (progress >= 1) {
        land();
        return;
      }
      height = from + ((opening ? natural : 0) - from) * easeOut(progress);
      frame.set({ height, feather: 0 });
      cancel = motionFrames.request(task);
    },
  };
  const turn = (open: boolean) => {
    if (done || opening === open) return;
    opening = open;
    from = height;
    started = null;
  };
  cancel = motionFrames.request(task);
  return { frame, show: () => turn(true), hide: () => turn(false), finish: land };
}

export function Disclosure(props: { id: string; open: boolean; easeMs?: number; fade?: boolean; children: JSX.Element }) {
  const moving = signal<BodyMotion | null>(null);
  const faded = signal(false);
  let revealing: number | undefined;
  const reveal = (open: boolean) => {
    cancelAnimationFrame(revealing);
    faded.set(true);
    if (open) revealing = requestAnimationFrame(() => faded.set(false));
  };
  let shown: { id: string; open: boolean } | null = null;
  let natural = 0;
  const keepsContentUntilCloseStarts = () => shown?.id === props.id && shown.open && natural >= 1 && !prefersReducedMotion();
  const move = (open: boolean) => {
    const current = moving();
    if (current) {
      reveal(open);
      if (open) current.show();
      else current.hide();
      return;
    }
    if (prefersReducedMotion() || (!open && natural < 1)) return;
    const options: BodyMotionOptions = { from: open ? 0 : natural, open, natural: () => natural, onRest: () => {
      cancelAnimationFrame(revealing);
      moving.set(null);
      faded.set(false);
    } };
    if (open) natural = 0;
    reveal(open);
    moving.set(props.easeMs === undefined ? new HeightMotion({ ...options, durationS: FOLD_DURATION_S, fold: true }) : easedHeight(options, props.easeMs));
  };
  effect(() => {
    const { id, open } = props;
    const before = shown;
    shown = { id, open };
    untracked(() => {
      if (before?.id !== id) moving()?.finish();
      else if (before.open !== open) move(open);
    });
  });
  cleanup(() => moving()?.finish());
  return (
    <If when={props.open || moving() !== null || keepsContentUntilCloseStarts()}>
      <View style={heightFrameStyle(moving()?.frame() ?? null)}>
        <View class={`shrink-0 ${props.fade ? `transition-[opacity,transform] duration-[180ms] ease-out ${faded() ? "opacity-0 -translate-y-1" : "opacity-100 translate-y-0"}` : ""}`} onLayout={({ bounds }) => { natural = bounds.size.height; }}>{props.children}</View>
      </View>
    </If>
  );
}
