import { planQuitUpdate } from './auto-update.mjs';

export const PREPARE_FOR_QUIT_TIMEOUT_MS = 40_000;
export const OS_SHUTDOWN_QUIT_TIMEOUT_MS = 3_000;
export const DETACH_SERVER_LIMIT_MS = 5_000;
export const UPDATE_PLAN_LIMIT_MS = 15_000;

export const settleBestEffort = (tasks, onRejected) => Promise.allSettled(tasks).then((results) => {
  for (const result of results) {
    if (result.status === 'rejected') onRejected?.(result.reason);
  }
});

export const raceWithTimeout = async (
  promise,
  timeoutMs,
  { onTimeout, setTimeoutFn = setTimeout, clearTimeoutFn = clearTimeout } = {},
) => {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    onTimeout?.();
    return undefined;
  }
  let timer = null;
  let timedOut = false;
  const guarded = Promise.resolve(promise);
  guarded.catch(() => {});
  try {
    return await Promise.race([
      guarded,
      new Promise((resolve) => {
        timer = setTimeoutFn(() => {
          timer = null;
          timedOut = true;
          onTimeout?.();
          resolve(undefined);
        }, timeoutMs);
        timer?.unref?.();
      }),
    ]);
  } finally {
    if (timer !== null && !timedOut) clearTimeoutFn(timer);
  }
};

export const createQuitLifecycle = ({
  state,
  systemShutdown,
  prepareForQuit,
  tryInstallUpdateOnQuit,
  relaunchApp,
  exitApp,
  quitUpdateCandidate,
  keepsServerAfterQuit,
  saveDeferral,
  onQuitStart,
  onForcedExit,
  log,
  prepareTimeoutMs = PREPARE_FOR_QUIT_TIMEOUT_MS,
  osShutdownTimeoutMs = OS_SHUTDOWN_QUIT_TIMEOUT_MS,
  now = () => Date.now(),
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
}) => {
  let activeQuit = null;

  const scheduleDeadline = (quit, deadlineAt) => {
    if (quit.settled) return;
    if (quit.timer !== null) {
      clearTimeoutFn(quit.timer);
      quit.timer = null;
    }
    const remainingMs = Math.max(0, deadlineAt - now());
    if (remainingMs === 0) {
      quit.timedOut = true;
      quit.release();
      return;
    }
    quit.timer = setTimeoutFn(() => {
      quit.timer = null;
      quit.timedOut = true;
      quit.release();
    }, remainingMs);
    quit.timer?.unref?.();
  };

  const escalateForSystemShutdown = (reason = 'system-shutdown') => {
    const quit = activeQuit;
    if (!quit || quit.settled) return false;
    const isSignal = reason === 'signal';
    const changed = !quit.escalated || quit.relaunch || quit.updateToInstall || (!isSignal && !quit.osShuttingDown);
    quit.escalated = true;
    if (!isSignal) quit.osShuttingDown = true;
    quit.relaunch = false;
    quit.updateToInstall = null;
    quit.interruptPlanning();
    if (changed) {
      const message = isSignal
        ? '[electron] quit signal interrupted active quit; cancelling relaunch/update and enforcing shutdown deadline'
        : '[electron] OS shutdown interrupted active quit; cancelling relaunch/update and enforcing shutdown deadline';
      log?.warn?.(message, {
        pid: process.pid,
        reason,
        elapsedMs: Math.max(0, now() - quit.startedAt),
        osShutdownTimeoutMs,
      });
    }
    if (!quit.preparing) return true;
    const osDeadline = quit.startedAt + osShutdownTimeoutMs;
    if (osDeadline < quit.deadlineAt) {
      quit.deadlineAt = osDeadline;
      scheduleDeadline(quit, osDeadline);
    }
    return true;
  };

  const planUpdate = async (quit, release, deferred) => {
    const interrupted = new Promise((resolve) => { quit.interruptPlanning = () => resolve('skip'); });
    const plan = deferred ? 'defer' : await raceWithTimeout(
      Promise.race([planQuitUpdate({ release, keepRunning: keepsServerAfterQuit(), server: state.serverHandle }), interrupted]),
      UPDATE_PLAN_LIMIT_MS,
      { setTimeoutFn, clearTimeoutFn },
    ) ?? 'defer';
    if (quit.escalated) return;
    if (plan === 'defer') {
      log?.info?.('[electron] update deferred on quit: background server not confirmed idle');
      try {
        saveDeferral(release);
      } catch (error) {
        log?.warn?.('[electron] could not save update deferral', error);
      }
    }
    if (plan === 'install' && release === quitUpdateCandidate() && !systemShutdown.isActive()) {
      quit.updateToInstall = release;
      state.stopServerOnQuit = true;
    }
  };

  const performConfirmedQuit = async ({
    relaunch = false,
    installOnQuit = true,
    escalateIfInProgress = false,
    candidate = quitUpdateCandidate(),
    deferred = false,
  } = {}) => {
    const osShuttingDown = Boolean(systemShutdown?.isActive?.());
    if (state.updateInstallPending) {
      if (!osShuttingDown) {
        log?.info?.('[electron] quit suppressed: update install owns the exit');
        return;
      }
      log?.warn?.('[electron] OS shutdown overriding pending update install', { pid: process.pid });
      state.updateInstallPending = false;
    }

    if (state.quitInProgress) {
      if (osShuttingDown || escalateIfInProgress) {
        escalateForSystemShutdown(osShuttingDown ? 'system-shutdown' : 'signal');
      }
      await activeQuit?.done;
      return;
    }

    state.quitInProgress = true;
    onQuitStart?.();
    const effectiveRelaunch = relaunch && !osShuttingDown;
    const effectiveInstallOnQuit = installOnQuit && !osShuttingDown;
    const release = !relaunch && effectiveInstallOnQuit && candidate === quitUpdateCandidate() ? candidate : null;

    log?.info?.('[electron] quit started', {
      pid: process.pid,
      relaunch: effectiveRelaunch,
      installOnQuit: effectiveInstallOnQuit,
      systemShutdown: osShuttingDown,
    });

    let releaseWait;
    const waitGate = new Promise((resolve) => { releaseWait = resolve; });
    let finishDone;
    const done = new Promise((resolve) => { finishDone = resolve; });

    const quit = {
      startedAt: now(),
      deadlineAt: Infinity,
      osShuttingDown,
      escalated: osShuttingDown,
      relaunch: effectiveRelaunch,
      updateToInstall: null,
      interruptPlanning: () => {},
      preparing: false,
      timedOut: false,
      settled: false,
      timer: null,
      done,
      release: () => {
        if (quit.settled) return;
        quit.settled = true;
        if (quit.timer !== null) {
          clearTimeoutFn(quit.timer);
          quit.timer = null;
        }
        releaseWait();
      },
    };
    activeQuit = quit;
    if (release) await planUpdate(quit, release, deferred);
    quit.preparing = true;
    quit.startedAt = now();
    quit.deadlineAt = quit.startedAt + (quit.escalated ? osShutdownTimeoutMs : prepareTimeoutMs);
    scheduleDeadline(quit, quit.deadlineAt);

    let prepareError = null;
    const preparePromise = Promise.resolve().then(() => prepareForQuit()).then(
      () => {
        quit.release();
      },
      (error) => {
        prepareError = error;
        quit.release();
      },
    );
    preparePromise.catch(() => {});

    try {
      await waitGate;
      if (prepareError) {
        log?.warn?.('[electron] background shutdown failed:', prepareError);
      } else if (quit.timedOut) {
        log?.warn?.('[electron] quit preparation timed out; forcing exit', {
          pid: process.pid,
          elapsedMs: Math.max(0, now() - quit.startedAt),
          systemShutdown: quit.osShuttingDown || Boolean(systemShutdown?.isActive?.()),
          relaunch: quit.relaunch,
        });
      }
    } finally {
      if (quit.timer !== null) {
        clearTimeoutFn(quit.timer);
        quit.timer = null;
      }
      quit.settled = true;
      const shuttingDownNow = quit.osShuttingDown || Boolean(systemShutdown?.isActive?.());
      const shouldInstall = quit.updateToInstall && quit.updateToInstall === state.pendingUpdate && !shuttingDownNow;
      const shouldRelaunch = quit.relaunch && !shuttingDownNow;
      if (quit.timedOut) {
        try {
          onForcedExit?.();
        } catch (error) {
          log?.warn?.('[electron] local cleanup before the forced exit failed:', error);
        }
      }
      try {
        if (shouldInstall && tryInstallUpdateOnQuit?.()) {
          return;
        }
        let exitCode = 0;
        if (shouldRelaunch) {
          try {
            exitCode = relaunchApp();
          } catch (error) {
            log?.warn?.('[electron] relaunch failed during quit; exiting:', error);
          }
        }
        exitApp(exitCode);
      } finally {
        finishDone();
      }
    }
  };

  return {
    performConfirmedQuit,
    escalateForSystemShutdown,
  };
};
