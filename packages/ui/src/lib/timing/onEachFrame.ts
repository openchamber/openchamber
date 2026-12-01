let framePass = false;

export const isInFramePass = (): boolean => framePass;

export const inFramePass = <T>(run: () => T): T => {
  const outer = framePass;
  framePass = true;
  try {
    return run();
  } finally {
    if (!outer) queueMicrotask(() => { framePass = false; });
  }
};

export const onEachFrame = (tick: () => boolean): (() => void) => {
  let frame: number | null = null;
  const run = () => {
    frame = inFramePass(tick) ? window.requestAnimationFrame(run) : null;
  };
  frame = window.requestAnimationFrame(run);
  return () => {
    if (frame !== null) window.cancelAnimationFrame(frame);
    frame = null;
  };
};
