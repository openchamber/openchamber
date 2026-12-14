import { Canvas, cleanup, signal, token } from "nsh";

import type { DictationLevelListener } from "@/lib/dictation/use-dictation-audio-source";

export type DictationWaveformProps = {
  subscribeLevel: (listener: DictationLevelListener) => () => void;
  class?: string;
  testID?: string;
};

export const BAR_WIDTH = 2;
export const BAR_GAP = 3;
export const BAR_PITCH = BAR_WIDTH + BAR_GAP;
export const SAMPLE_INTERVAL_MS = 60;
const LEVEL_CURVE = 0.65;
const MAX_BARS = 512;

export const barHeight = (level: number, maxHeight: number) => BAR_WIDTH + (Math.max(BAR_WIDTH, maxHeight) - BAR_WIDTH) * Math.pow(level, LEVEL_CURVE);

export const barCapacity = (width: number) => Math.max(1, Math.floor(width / BAR_PITCH));

export function DictationWaveform(props: DictationWaveformProps) {
  const bars = signal<readonly number[]>([]);
  let capacity = MAX_BARS;
  let peakSinceSample = 0;
  const unsubscribe = props.subscribeLevel((level) => {
    peakSinceSample = Math.max(peakSinceSample, level);
  });
  let lastSampleAt = 0;
  let frame = 0;
  const tick = (now: number) => {
    frame = requestAnimationFrame(tick);
    if (now - lastSampleAt < SAMPLE_INTERVAL_MS) return;
    lastSampleAt = now;
    const next = [...bars(), peakSinceSample];
    peakSinceSample = 0;
    bars.set(next.length > capacity ? next.slice(next.length - capacity) : next);
  };
  frame = requestAnimationFrame(tick);
  cleanup(() => {
    cancelAnimationFrame(frame);
    unsubscribe();
  });

  return (
    <Canvas
      testID={props.testID}
      accessibilityElementsHidden
      class={props.class}
      draw={(cx, size) => {
        capacity = barCapacity(size.width);
        const all = bars();
        const shown = all.length > capacity ? all.slice(all.length - capacity) : all;
        const color = token("surface-muted-foreground");
        cx.strokeStyle = color;
        cx.fillStyle = color;
        cx.lineWidth = BAR_WIDTH;
        cx.lineCap = "round";
        const centerY = size.height / 2;
        const rightX = size.width - BAR_WIDTH / 2;
        for (let i = 0; i < shown.length; i++) {
          const x = rightX - (shown.length - 1 - i) * BAR_PITCH;
          if (x < BAR_WIDTH / 2) continue;
          const half = (barHeight(shown[i], size.height) - BAR_WIDTH) / 2;
          cx.beginPath();
          if (half < 0.25) {
            cx.arc(x, centerY, BAR_WIDTH / 2, 0, Math.PI * 2);
            cx.fill();
          } else {
            cx.moveTo(x, centerY - half);
            cx.lineTo(x, centerY + half);
            cx.stroke();
          }
        }
      }}
    />
  );
}
