export const holdScreenWakeLock = (): (() => void) => {
  let disposed = false;
  let requesting = false;
  let sentinel: WakeLockSentinel | null = null;
  const acquire = async () => {
    if (requesting || document.visibilityState !== 'visible' || (sentinel && !sentinel.released)) return;
    requesting = true;
    try {
      const next = await navigator.wakeLock.request('screen');
      if (disposed) void next.release();
      else sentinel = next;
    } catch {
      // Refused, for one by battery saver: the next return to the screen asks again.
    } finally {
      requesting = false;
    }
  };
  const handleVisibilityChange = () => { void acquire(); };
  void acquire();
  document.addEventListener('visibilitychange', handleVisibilityChange);
  return () => {
    disposed = true;
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    void sentinel?.release();
  };
};
