import { batch, reduceMotion, signal, untracked } from "nsh";
import type { Accessor } from "nsh";

import { createFrameLoop, springAtRest, springOmega, stepCriticalSpring, type FrameLoop, type FrameTask, type SpringState } from "@/lib/motion/springLoop";

export const GROW_DURATION_S = 0.32;
export const FOLD_DURATION_S = 0.2;
const FEATHER_PX = 24;
const MAX_VISIBLE_TRAVEL_PX = 1000;
const CLOSE_HOLD_DURATIONS = 2;
const OPEN_HOLD_DURATIONS = 3;
const FIRST_FRAME_MS = 1000 / 60;
const MAX_CHASE_MS = 6000;

export type MotionPlace = { readonly top: number; readonly viewportTop: number; readonly viewportBottom: number };
export type HeightFrame = { readonly height: number; readonly feather: number };

export type HeightMotionOptions = {
  readonly from: number;
  readonly open: boolean;
  readonly durationS: number;
  readonly fold: boolean;
  readonly natural: () => number;
  readonly place?: () => MotionPlace | null | undefined;
  readonly onRest: (open: boolean) => void;
  readonly loop?: FrameLoop;
};

export const motionFrames: FrameLoop = createFrameLoop((run) => {
  const frame = requestAnimationFrame((time) => batch(() => run(time)));
  return () => cancelAnimationFrame(frame);
});

export const prefersReducedMotion = (): boolean => untracked(reduceMotion);

export class HeightMotion {
  readonly frame: Accessor<HeightFrame | null>;
  private readonly options: HeightMotionOptions;
  private readonly omega: number;
  private readonly loop: FrameLoop;
  private readonly task: FrameTask;
  private readonly setFrame: (frame: HeightFrame | null) => void;
  private state: SpringState;
  private target = 0;
  private opening: boolean;
  private asked = 0;
  private started = false;
  private cap = Number.POSITIVE_INFINITY;
  private lastTime = 0;
  private aimedAt = 0;
  private startedAt = 0;
  private landing = false;
  private done = false;
  private cancelFrame: (() => void) | null = null;

  constructor(options: HeightMotionOptions) {
    this.options = options;
    this.omega = springOmega(options.durationS);
    this.loop = options.loop ?? motionFrames;
    this.opening = options.open;
    this.state = { value: options.from, velocity: 0 };
    this.task = { read: (time) => this.read(time), write: () => this.write() };
    const frame = signal<HeightFrame | null>({ height: options.from, feather: FEATHER_PX });
    this.frame = frame;
    this.setFrame = (next) => frame.set(next);
    this.schedule();
  }

  get open(): boolean {
    return this.opening;
  }

  get moving(): boolean {
    return this.started;
  }

  get height(): number {
    return this.state.value;
  }

  show(): void {
    this.retarget(true);
  }

  hide(): void {
    this.retarget(false);
  }

  finish(): void {
    if (this.done) return;
    this.cancelFrame?.();
    this.cancelFrame = null;
    this.land();
  }

  private retarget(open: boolean): void {
    if (this.done || this.opening === open) return;
    this.opening = open;
    this.cap = Number.POSITIVE_INFINITY;
    this.aimedAt = 0;
    this.schedule();
  }

  private schedule(): void {
    this.cancelFrame ??= this.loop.request(this.task);
  }

  private read(time: number): void {
    this.cancelFrame = null;
    if (this.done) return;
    if (!this.started) {
      if (this.asked === 0) this.asked = time;
      const place = this.options.place ? this.options.place() : null;
      const empty = this.opening && this.options.natural() < 1;
      const waiting = empty || place === undefined;
      if (waiting && time - this.asked <= this.options.durationS * OPEN_HOLD_DURATIONS * 1000) return;
      this.started = true;
      this.lastTime = time - FIRST_FRAME_MS;
      this.startedAt = time;
      this.landing = empty || (place != null && !this.placeInView(place));
    }
    if (this.aimedAt === 0) this.aimedAt = time;
    const dt = (time - this.lastTime) / 1000;
    this.lastTime = time;
    const target = this.opening ? Math.min(this.cap, this.options.natural()) : 0;
    if (Math.abs(target - this.target) >= 1) this.aimedAt = time;
    this.target = target;
    this.state = stepCriticalSpring(this.state, target, this.omega, dt);
    const hold = this.options.durationS * (this.opening ? OPEN_HOLD_DURATIONS : CLOSE_HOLD_DURATIONS) * 1000;
    const overdue = time - this.aimedAt > hold || time - this.startedAt > MAX_CHASE_MS;
    const empty = this.opening && target < 1;
    if ((springAtRest(this.state, target) && !empty) || overdue) this.landing = true;
  }

  private placeInView(place: MotionPlace): boolean {
    const margin = this.options.fold ? 0 : place.viewportBottom - place.viewportTop;
    const visible = place.viewportBottom + margin - place.top;
    if (visible <= 0) return false;
    if (!this.options.fold) {
      const natural = this.options.natural();
      const travel = this.opening ? natural - this.state.value : this.state.value;
      return travel <= margin && place.top + this.state.value + natural >= place.viewportTop - margin;
    }
    if (this.opening) {
      const travel = Math.min(this.options.natural(), visible);
      this.cap = travel;
      return travel >= 1 && travel <= MAX_VISIBLE_TRAVEL_PX;
    }
    const travel = Math.min(this.state.value, visible);
    this.state = { value: travel, velocity: this.state.velocity };
    return travel >= 1 && travel <= MAX_VISIBLE_TRAVEL_PX;
  }

  private write(): void {
    if (this.done) return;
    if (this.landing) {
      this.land();
      return;
    }
    if (this.started) {
      const left = Math.max(0, this.target - this.state.value);
      const feather = this.opening ? Math.min(FEATHER_PX, this.target * 0.45, left) : FEATHER_PX;
      this.setFrame({ height: Math.max(0, this.state.value), feather: feather >= 0.5 ? Math.round(feather) : 0 });
    }
    this.schedule();
  }

  private land(): void {
    this.done = true;
    batch(() => {
      this.setFrame(this.opening ? null : { height: 0, feather: 0 });
      this.options.onRest(this.opening);
    });
  }
}

export const heightFrameStyle = (frame: HeightFrame | null) => {
  if (!frame) return undefined;
  const { height, feather } = frame;
  return {
    height,
    overflow: "hidden" as const,
    maskImage: feather > 0 ? `linear-gradient(to bottom, #000 ${Math.max(0, height - feather)}px, transparent ${height}px)` : undefined,
  };
};
