export const startAlignedInterval = (run: () => void, intervalMs: number) => {
  let next = Date.now();
  let timer: NodeJS.Timeout;
  const schedule = () => {
    const now = Date.now();
    next = Math.max(next + intervalMs, now + 1);
    next = Math.floor(next / intervalMs) * intervalMs;
    if (next <= now) next += intervalMs;
    timer = setTimeout(() => {
      schedule();
      run();
    }, next - now);
  };
  schedule();
  return () => clearTimeout(timer);
};
