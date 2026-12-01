export const onIdle = (run: (budgetMs: number) => void, timeoutMs: number, fallbackBudgetMs: number): (() => void) => {
  if ('requestIdleCallback' in window) {
    const handle = window.requestIdleCallback((deadline) => run(Math.max(1, deadline.timeRemaining())), { timeout: timeoutMs });
    return () => window.cancelIdleCallback(handle);
  }
  const handle = setTimeout(() => run(fallbackBudgetMs), 0);
  return () => clearTimeout(handle);
};
