import { Canvas, cleanup, reduceMotion, signal, untracked } from "nsh";

import { CANVAS_SCALE, CUBE_SCALE, drawLogo, levitate, levitationProgress, parseRgb } from "./levitation";

export type LevitatingLogoProps = {
  size: number;
  color: string;
  onDone: () => void;
  testID?: string;
};

export function LevitatingLogo(props: LevitatingLogoProps) {
  const progress = signal(0);
  if (untracked(reduceMotion)) {
    queueMicrotask(() => props.onDone());
  } else {
    const start = performance.now();
    let frame = 0;
    const tick = () => {
      const next = levitationProgress(performance.now() - start);
      progress.set(next);
      if (next < 1) frame = requestAnimationFrame(tick);
      else props.onDone();
    };
    frame = requestAnimationFrame(tick);
    cleanup(() => cancelAnimationFrame(frame));
  }
  return <LevitatingLogoCanvas size={props.size} color={props.color} testID={props.testID} progress={progress()} />;
}

export function LevitatingLogoCanvas(props: Omit<LevitatingLogoProps, "onDone"> & { progress: number }) {
  const box = () => props.size * CANVAS_SCALE;
  return (
    <Canvas
      testID={props.testID}
      accessibilityElementsHidden
      class="pointer-events-none absolute left-1/2 top-1/2"
      style={{ width: box(), height: box(), marginLeft: -box() / 2, marginTop: -box() / 2 }}
      draw={(cx) => drawLogo(cx, levitate(props.progress), box(), props.size * CUBE_SCALE, parseRgb(props.color))}
    />
  );
}
