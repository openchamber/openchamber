export const onIdle = (run: (budgetMs: number) => void, timeoutMs: number, fallbackBudgetMs: number): (() => void) => {
  if (typeof window.requestIdleCallback === 'function') {
    const handle = window.requestIdleCallback((deadline) => run(Math.max(1, deadline.timeRemaining())), { timeout: timeoutMs });
    return () => window.cancelIdleCallback(handle);
  }
  const handle = window.setTimeout(() => run(fallbackBudgetMs), 0);
  return () => window.clearTimeout(handle);
};
