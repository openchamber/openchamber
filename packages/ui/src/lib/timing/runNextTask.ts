export const runNextTask = (run: () => void): (() => void) => {
  const timer = window.setTimeout(run, 0);
  return () => window.clearTimeout(timer);
};
