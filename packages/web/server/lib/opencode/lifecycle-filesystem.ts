import type { OpenCodeLifecycleState } from './lifecycle.js';

export const readManagedLaunch = (state: OpenCodeLifecycleState) =>
  !state.isExternalOpenCode && state.isOpenCodeReady && !state.isShuttingDown
    ? state.openCodeProcess?.readLaunch?.() ?? null : null;

export const sharesLocalFilesystem = (state: OpenCodeLifecycleState, connectedViaSharedService: boolean, skipStart: boolean | undefined) =>
  state.isOpenCodeReady && !state.isRestartingOpenCode && !state.isShuttingDown && !state.useWslForOpencode
  && (connectedViaSharedService || Boolean(state.openCodeProcess && !state.isExternalOpenCode && !skipStart));

export const readManagedPreflight = async (state: OpenCodeLifecycleState, current: () => Promise<boolean> | null) => {
  const preflight = current();
  if (!preflight || state.isExternalOpenCode || state.isShuttingDown) return false;
  const compatible = await preflight;
  return compatible && preflight === current() && !state.isExternalOpenCode && !state.isShuttingDown;
};
