export const watchSilence = (limitMs: number, lastReceivedAt: () => number, onSilent: () => void): (() => void) => {
  let timer: ReturnType<typeof setTimeout>;
  const check = (): void => {
    const silentMs = Date.now() - lastReceivedAt();
    timer = setTimeout(check, silentMs > 0 && silentMs < limitMs ? limitMs - silentMs : limitMs);
    if (silentMs >= limitMs) onSilent();
  };
  check();
  return () => clearTimeout(timer);
};
