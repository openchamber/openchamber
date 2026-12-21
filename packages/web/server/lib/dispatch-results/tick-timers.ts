interface TickTimersOptions {
  quietMs: number;
  canRun: (sessionId: string) => boolean;
  run: (sessionId: string) => Promise<void>;
}

const reasonOf = (cause: unknown) => (cause instanceof Error ? cause.message : cause);

export const createTickTimers = ({ quietMs, canRun, run }: TickTimersOptions) => {
  const timers = new Map<string, { timer: ReturnType<typeof setTimeout>; poll: boolean }>();

  const clear = (sessionId: string) => {
    clearTimeout(timers.get(sessionId)?.timer);
    timers.delete(sessionId);
  };
  const hasEvent = (sessionId: string) => timers.get(sessionId)?.poll === false;

  const set = (sessionId: string, delayMs: number, poll: boolean) => {
    if (!canRun(sessionId)) return;
    clear(sessionId);
    const timer = setTimeout(() => {
      timers.delete(sessionId);
      run(sessionId).catch((cause: unknown) => console.warn('[dispatch-results] tick failed:', reasonOf(cause)));
    }, Math.max(0, delayMs));
    timer.unref?.();
    timers.set(sessionId, { timer, poll });
  };

  return {
    arm: (sessionId: string, delayMs = quietMs) => set(sessionId, delayMs, false),
    poll: (sessionId: string, delayMs: number) => {
      if (!hasEvent(sessionId)) set(sessionId, delayMs, true);
    },
    clear,
    has: (sessionId: string) => timers.has(sessionId),
    hasEvent,
    stop: () => {
      for (const { timer } of timers.values()) clearTimeout(timer);
      timers.clear();
    },
  };
};
