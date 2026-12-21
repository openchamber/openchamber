const START_RETRY_DELAYS_MS = [5_000, 15_000, 30_000];
const START_RETRY_STEADY_DELAY_MS = 60_000;

type StartRetryDependencies = {
  canRestart: (cause?: unknown) => boolean;
  restart: () => void;
};

export const createStartRetrySchedule = ({ canRestart, restart }: StartRetryDependencies) => {
  let step = 0;
  let restartTimer: ReturnType<typeof setTimeout> | null = null;
  let bootstrapPending = false;

  const after = (run: () => void) => {
    const delayMs = START_RETRY_DELAYS_MS[step] ?? START_RETRY_STEADY_DELAY_MS;
    step += 1;
    console.log(`Retrying OpenCode startup in ${delayMs / 1000}s...`);
    const timer = setTimeout(run, delayMs);
    timer.unref?.();
    return timer;
  };

  const cancelRestart = () => {
    if (restartTimer) clearTimeout(restartTimer);
    restartTimer = null;
  };

  return {
    reset: () => {
      step = 0;
      cancelRestart();
    },
    bootstrapFailed: (run: () => void) => {
      bootstrapPending = true;
      after(run);
      return true;
    },
    bootstrapRetryStarted: () => {
      bootstrapPending = false;
    },
    restartFailed: (cause: unknown) => {
      if (bootstrapPending || !canRestart(cause)) return cancelRestart();
      if (restartTimer) return;
      restartTimer = after(() => {
        restartTimer = null;
        if (canRestart()) restart();
      });
    },
  };
};
