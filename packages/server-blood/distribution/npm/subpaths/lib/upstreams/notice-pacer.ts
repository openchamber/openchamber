export function createNoticePacer(send: (key: string) => void) {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const repeats = new Set<string>();
  function note(key: string) {
    if (timers.has(key)) {
      repeats.add(key);
      return;
    }
    send(key);
    const timer = setTimeout(() => {
      timers.delete(key);
      if (repeats.delete(key)) note(key);
    }, 1000);
    timer.unref?.();
    timers.set(key, timer);
  }
  function close() {
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
    repeats.clear();
  }
  return { note, close };
}
