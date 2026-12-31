import { binding } from '../../native.js';
import { getWorktreeBootstrapStatus, waitForActiveWorktreeBootstrap } from '../git/index.js';
import { createWorktreeInstanceDisposer } from '../git/routes.js';
import { NETWORK_OPERATION_TIMEOUT_MS } from '../git/network-phase.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import type { createWorktreeBootstrapWaiter as Create } from '../../../contracts/lib/openchamber-sessions/worktree-bootstrap-wait.js';

export const WORKTREE_CHECKOUT_TIMEOUT_MS = NETWORK_OPERATION_TIMEOUT_MS;
const error = (message: string, status: number) => new OpenChamberControlError(message, status);
const phase = binding<(fail: typeof error, status: Awaited<ReturnType<typeof getWorktreeBootstrapStatus>>,
  step: 'first' | 'timeout' | 'final') => 'checkout' | 'setup' | 'final'>('core.bootstrapResult');
export const createWorktreeBootstrapWaiter: typeof Create = ({
  buildOpenCodeUrl, getOpenCodeAuthHeaders, disposeWorktreeInstance, getWorktreeBootstrapStatus: status = getWorktreeBootstrapStatus,
  waitForActiveWorktreeBootstrap: wait = waitForActiveWorktreeBootstrap, bootstrapTimeoutMs, setupTimeoutMs,
}) => {
  const disposeInstance = disposeWorktreeInstance ?? createWorktreeInstanceDisposer({
    buildOpenCodeUrl, getOpenCodeAuthHeaders: () => Object.fromEntries(new Headers(getOpenCodeAuthHeaders()).entries()),
  });
  return async ({ directory, bootstrapStore }) => {
    const settled = wait(directory).then(() => true);
    const within = async (ms: number) => {
      let timer: NodeJS.Timeout | undefined;
      try {
        return await Promise.race([settled, new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), ms); })]);
      } finally { clearTimeout(timer); }
    };
    const read = () => status(directory, { bootstrapStore, disposeInstance });
    if (!await within(bootstrapTimeoutMs)) {
      let stage = phase(error, await read(), 'first');
      if (stage === 'checkout' && !await within(WORKTREE_CHECKOUT_TIMEOUT_MS)) stage = phase(error, await read(), 'timeout');
      if (stage !== 'final' && !await within(setupTimeoutMs)) return { setupStillRunning: true };
    }
    phase(error, await read(), 'final');
    return { setupStillRunning: false };
  };
};
