export function boxFocusReturn(options: {
  covered: () => boolean;
  release: () => void;
  focusFirstControl: () => void;
}) {
  let awaited = false;
  return {
    reset: () => { awaited = false; },
    left: () => {
      awaited = options.covered();
      if (!awaited) options.release();
    },
    reached: () => {
      if (!awaited) return;
      awaited = false;
      options.focusFirstControl();
    },
  };
}
