const UPSTREAM_NOTICE_INTERVAL_MS = 1_000;

export function createNoticePacer(send: (key: string) => void) {
  const windows = new Map<string, { again: boolean; timer: ReturnType<typeof setTimeout> }>();
  const note = (key: string) => {
    const open = windows.get(key);
    if (open) {
      open.again = true;
      return;
    }
    send(key);
    const window = { again: false, timer: setTimeout(() => {
      windows.delete(key);
      if (window.again) note(key);
    }, UPSTREAM_NOTICE_INTERVAL_MS) };
    window.timer.unref?.();
    windows.set(key, window);
  };
  const close = () => {
    for (const { timer } of windows.values()) clearTimeout(timer);
    windows.clear();
  };
  return { note, close };
}
