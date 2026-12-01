let framePass = false;

export const isInFramePass = (): boolean => framePass;

export const onEachFrame = (tick: () => boolean): (() => void) => {
  let frame: number | null = null;
  const run = () => {
    framePass = true;
    try {
      frame = tick() ? window.requestAnimationFrame(run) : null;
    } finally {
      queueMicrotask(() => { framePass = false; });
    }
  };
  frame = window.requestAnimationFrame(run);
  return () => {
    if (frame !== null) window.cancelAnimationFrame(frame);
    frame = null;
  };
};
