import { getWorktreeBootstrapStatus as getWorktreeBootstrapStatusDefault, waitForActiveWorktreeBootstrap as waitForActiveWorktreeBootstrapDefault } from '../git/index.js';
import { NETWORK_OPERATION_TIMEOUT_MS } from '../git/network-phase.js';
import { createWorktreeInstanceDisposer } from '../git/routes.js';
import type { BootstrapStore } from '../git/service-contracts.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';

export const WORKTREE_CHECKOUT_TIMEOUT_MS = NETWORK_OPERATION_TIMEOUT_MS;

export const createWorktreeBootstrapWaiter = ({
  buildOpenCodeUrl,
  getOpenCodeAuthHeaders,
  disposeWorktreeInstance,
  getWorktreeBootstrapStatus = getWorktreeBootstrapStatusDefault,
  waitForActiveWorktreeBootstrap = waitForActiveWorktreeBootstrapDefault,
  bootstrapTimeoutMs,
  setupTimeoutMs,
}: {
  buildOpenCodeUrl: (endpoint: string, prefix: string) => string;
  getOpenCodeAuthHeaders: () => HeadersInit | undefined;
  disposeWorktreeInstance?: ((directory: string) => Promise<void>) | undefined;
  getWorktreeBootstrapStatus?: typeof getWorktreeBootstrapStatusDefault;
  waitForActiveWorktreeBootstrap?: typeof waitForActiveWorktreeBootstrapDefault;
  bootstrapTimeoutMs: number;
  setupTimeoutMs: number;
}) => {
  const disposeInstance = disposeWorktreeInstance ?? createWorktreeInstanceDisposer({
    buildOpenCodeUrl,
    getOpenCodeAuthHeaders: () => Object.fromEntries(new Headers(getOpenCodeAuthHeaders()).entries()),
  });

  return async ({ directory, bootstrapStore }: { directory: string; bootstrapStore: BootstrapStore }) => {
    const settled = waitForActiveWorktreeBootstrap(directory).then(() => true);
    const settledWithin = async (milliseconds: number) => {
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([settled, new Promise<boolean>((resolve) => {
          timeout = setTimeout(() => resolve(false), milliseconds);
        })]);
      } finally {
        clearTimeout(timeout);
      }
    };
    if (!(await settledWithin(bootstrapTimeoutMs))) {
      const readStatus = () => getWorktreeBootstrapStatus(directory, { bootstrapStore, disposeInstance });
      let running = await readStatus();
      if (running?.status === 'pending' && running.phase !== 'git-ready' && !(await settledWithin(WORKTREE_CHECKOUT_TIMEOUT_MS))) {
        running = await readStatus();
        if (running?.status === 'pending' && running.phase !== 'git-ready') {
          throw new OpenChamberControlError('Timed out waiting for the worktree bootstrap', 500);
        }
      }
      if (running?.status === 'pending' && !(await settledWithin(setupTimeoutMs))) {
        return { setupStillRunning: true };
      }
    }
    const status = await getWorktreeBootstrapStatus(directory, { bootstrapStore, disposeInstance });
    if (status?.status === 'failed') {
      throw new OpenChamberControlError(`Worktree bootstrap failed: ${status.error || 'unknown error'}`, 500);
    }
    if (status?.status !== 'ready') {
      throw new OpenChamberControlError('Worktree bootstrap has not completed', 503);
    }
    return { setupStillRunning: false };
  };
};
