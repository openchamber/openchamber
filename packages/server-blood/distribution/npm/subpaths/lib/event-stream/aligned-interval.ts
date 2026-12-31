export function startAlignedInterval(run: () => void, intervalMs: number) {
  let deadline = Date.now();
  function arm(): NodeJS.Timeout {
    const now = Date.now();
    const target = Math.max(deadline + intervalMs, now + 1);
    deadline = intervalMs * Math.floor(target / intervalMs);
    if (deadline <= now) deadline += intervalMs;
    return setTimeout(() => {
      timer = arm();
      run();
    }, deadline - now);
  }
  let timer = arm();
  return () => clearTimeout(timer);
}
