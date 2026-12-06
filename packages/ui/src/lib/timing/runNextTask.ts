export const runNextTask = (run: () => void): (() => void) => {
  const timer = globalThis.setTimeout(run, 0);
  return () => globalThis.clearTimeout(timer);
};
