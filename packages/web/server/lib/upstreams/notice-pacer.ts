export const UPSTREAM_NOTICE_INTERVAL_MS = 1_000;

export function createNoticePacer(send: (key: string) => boolean | void, intervalMs = UPSTREAM_NOTICE_INTERVAL_MS) {
  const windows = new Map<string, { again: boolean; timer: ReturnType<typeof setTimeout> }>();
  const note = (key: string) => {
    const open = windows.get(key);
    if (open) {
      open.again = true;
      return;
    }
    if (send(key) === false) return;
    const window = { again: false, timer: setTimeout(() => {
      windows.delete(key);
      if (window.again) note(key);
    }, intervalMs) };
    window.timer.unref?.();
    windows.set(key, window);
  };
  const forget = (key: string) => {
    clearTimeout(windows.get(key)?.timer);
    windows.delete(key);
  };
  const close = () => {
    for (const { timer } of windows.values()) clearTimeout(timer);
    windows.clear();
  };
  return { note, forget, close };
}
