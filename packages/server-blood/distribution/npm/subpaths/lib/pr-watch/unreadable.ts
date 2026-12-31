export const UNREADABLE_LIMIT_MINUTES = 30;
export const UNREADABLE_EVENT_TEXT = 'OpenChamber could not read it for 30 minutes';
export const UNREADABLE_NEXT = 'You are no longer watching it, and nothing about it is known since. Check it yourself; call wait.start with source "pr" again when you need to wait for it once more.';

export function createReadClock<Watch extends { startedAt: number }>(now: () => number) {
  const reads = new WeakMap<Watch, number>();
  const interval = 60_000;
  let resumed = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  function stop() {
    clearInterval(timer);
    timer = undefined;
  }
  function start(check: () => Promise<void>) {
    stop();
    let last = now();
    timer = setInterval(() => {
      const suspended = now() - last > interval * 2;
      last = now();
      if (suspended) resumed = last;
      else void check().catch(error => console.warn('[pr-watch] could not end an unreadable wait:', error instanceof Error ? error.message : error));
    }, interval);
    timer.unref?.();
  }
  return {
    markRead(watch: Watch) { reads.set(watch, now()); },
    isUnreadable: (watch: Watch) => now() - Math.max(resumed, reads.get(watch) ?? watch.startedAt) >= UNREADABLE_LIMIT_MINUTES * interval,
    start, stop,
  };
}
