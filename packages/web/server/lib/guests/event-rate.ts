export const SERVICE_EVENT_CHARS_PER_SECOND = 256_000;

export const createEventRate = (max: { events: number; chars: number }, now: () => number) => {
  const windows = new Map<string, { startedAt: number; count: number; chars: number }>();
  return (key: string, chars: number): boolean => {
    const at = now();
    const window = windows.get(key);
    if (!window || at - window.startedAt >= 1_000) {
      windows.set(key, { startedAt: at, count: 1, chars });
      return true;
    }
    window.count += 1;
    window.chars += chars;
    return window.count <= max.events && window.chars <= max.chars;
  };
};
