export const UNREADABLE_LIMIT_MINUTES = 30;
const UNREADABLE_LIMIT_MS = UNREADABLE_LIMIT_MINUTES * 60_000;
const CHECK_INTERVAL_MS = 60_000;

export const UNREADABLE_EVENT_TEXT = `OpenChamber could not read it for ${UNREADABLE_LIMIT_MINUTES} minutes`;
export const UNREADABLE_NEXT = 'You are no longer watching it, and nothing about it is known since. Check it yourself; call wait.start with source "pr" again when you need to wait for it once more.';

export function createReadClock<Watch extends { startedAt: number }>(now: () => number) {
  const readAt = new WeakMap<Watch, number>();
  let timer: ReturnType<typeof setInterval> | null = null;
  const stop = () => {
    if (timer) clearInterval(timer);
    timer = null;
  };
  return {
    markRead: (watch: Watch) => {
      readAt.set(watch, now());
    },
    isUnreadable: (watch: Watch) => now() - (readAt.get(watch) ?? watch.startedAt) >= UNREADABLE_LIMIT_MS,
    start: (check: () => Promise<void>) => {
      stop();
      timer = setInterval(() => {
        check().catch((error) => console.warn('[pr-watch] could not end an unreadable wait:', error instanceof Error ? error.message : error));
      }, CHECK_INTERVAL_MS);
      timer.unref?.();
    },
    stop,
  };
}
