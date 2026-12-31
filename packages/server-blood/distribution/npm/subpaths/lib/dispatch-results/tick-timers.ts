import type { createTickTimers as Create } from '../../../contracts/lib/dispatch-results/tick-timers.js';

export const createTickTimers: typeof Create = ({ quietMs, run, canRun }) => {
  const active = new Map<string, { handle: ReturnType<typeof setTimeout>; event: boolean }>();
  const clear = (id: string) => {
    clearTimeout(active.get(id)?.handle);
    active.delete(id);
  };
  const hasEvent = (id: string) => active.get(id)?.event === true;
  function schedule(id: string, ms: number, event: boolean) {
    if (!canRun(id)) return;
    clear(id);
    const handle = setTimeout(() => {
      active.delete(id);
      run(id).catch(error => console.warn('[dispatch-results] tick failed:', error instanceof Error ? error.message : error));
    }, Math.max(0, ms));
    handle.unref?.();
    active.set(id, { handle, event });
  }
  return {
    hasEvent, clear, has: id => active.has(id),
    arm: (id, ms = quietMs) => schedule(id, ms, true),
    poll(id, ms) { if (!hasEvent(id)) schedule(id, ms, false); },
    stop() { for (const id of active.keys()) clear(id); },
  };
};
