import { context, effect, signal } from "nsh";
import type { Accessor } from "nsh";

const BEAT_MS = 250;
const BEATS_PER_SECOND = 4;

export type ClockRate = "beat" | "second";

export const ClockPaused = context(false);

const beat = signal(0);
const holders = { beat: 0, second: 0 };
let timer: number | undefined;
let timerMs = 0;

function tick() {
  beat.set(timerMs === BEAT_MS ? beat() + 1 : (Math.floor(beat() / BEATS_PER_SECOND) + 1) * BEATS_PER_SECOND);
}

function syncTimer() {
  const wanted = holders.beat > 0 ? BEAT_MS : holders.second > 0 ? BEAT_MS * BEATS_PER_SECOND : 0;
  if (wanted === 0) beat.set(0);
  if (wanted === timerMs) return;
  if (timer !== undefined) clearInterval(timer);
  timer = wanted === 0 ? undefined : setInterval(tick, wanted);
  timerMs = wanted;
}

function stepOf(rate: ClockRate): number {
  return rate === "beat" ? beat() : Math.floor(beat() / BEATS_PER_SECOND);
}

export function clockStep(active: Accessor<boolean>, rate: ClockRate): Accessor<number> {
  const paused = ClockPaused();
  const step = signal(stepOf(rate));
  effect(() => {
    if (!active() || paused) return;
    holders[rate] += 1;
    syncTimer();
    return () => {
      holders[rate] -= 1;
      syncTimer();
    };
  });
  effect(() => {
    if (active() && !paused) step.set(stepOf(rate));
  });
  return step;
}

export function spinnerPhase(active: Accessor<boolean>, count: number): Accessor<number> {
  const step = clockStep(active, "beat");
  return () => (active() ? step() % count : 0);
}

export function waitingBlink(active: Accessor<boolean>): Accessor<boolean> {
  const second = clockStep(active, "second");
  return () => active() && second() % 2 === 1;
}
