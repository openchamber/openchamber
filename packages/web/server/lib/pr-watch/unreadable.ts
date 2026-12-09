export const UNREADABLE_LIMIT_MINUTES = 30;
const UNREADABLE_LIMIT_MS = UNREADABLE_LIMIT_MINUTES * 60_000;
const CHECK_INTERVAL_MS = 60_000;
const SUSPENDED_GAP_MS = 2 * CHECK_INTERVAL_MS;

export const UNREADABLE_EVENT_TEXT = `OpenChamber could not read it for ${UNREADABLE_LIMIT_MINUTES} minutes`;
export const UNREADABLE_NEXT = 'You are no longer watching it, and nothing about it is known since. Check it yourself; call wait.start with source "pr" again when you need to wait for it once more.';

export function createReadClock<Watch extends { startedAt: number }>(now: () => number) {
  const readAt = new WeakMap<Watch, number>();
  let resumedAt = 0;
  let timer: ReturnType<typeof setInterval> | null = null;
  const stop = () => {
    if (timer) clearInterval(timer);
    timer = null;
  };
  return {
    markRead: (watch: Watch) => {
      readAt.set(watch, now());
    },
    isUnreadable: (watch: Watch) => now() - Math.max(readAt.get(watch) ?? watch.startedAt, resumedAt) >= UNREADABLE_LIMIT_MS,
    start: (check: () => Promise<void>) => {
      stop();
      let tickAt = now();
      timer = setInterval(() => {
        const gap = now() - tickAt;
        tickAt = now();
        if (gap > SUSPENDED_GAP_MS) {
          resumedAt = tickAt;
          return;
        }
        check().catch((error) => console.warn('[pr-watch] could not end an unreadable wait:', error instanceof Error ? error.message : error));
      }, CHECK_INTERVAL_MS);
      timer.unref?.();
    },
    stop,
  };
}
