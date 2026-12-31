import { binding } from '../../native.js';
import type { PhaseControls } from '../../../contracts/lib/git/network-execution-contracts.js';
type Contract = typeof import('../../../contracts/lib/git/network-phase.js');

export const NETWORK_OPERATION_TIMEOUT_MS = 300_000;
export const transferDeadline = (deadline: number, timeoutMs: number) => Math.max(deadline, Date.now() + timeoutMs);
export const operationError: Contract['operationError'] = (code, message, status = 500, details = {}) =>
  Object.assign(new Error(message), details, { code, status });
const failure = binding<(controls: PhaseControls | undefined, deadline: number, cancelled?: boolean) =>
  ReturnType<Contract['phaseError']>>('git.phaseError');
export const phaseError: Contract['phaseError'] = (controls, deadline) => failure(controls, deadline);

export function awaitPhase<T>(work: () => T | PromiseLike<T>, controls: PhaseControls | undefined, deadline: number): Promise<T> {
  const error = phaseError(controls, deadline);
  if (error) return Promise.reject(error);
  const ms = deadline - Date.now();
  const task = Promise.resolve().then(work);
  return new Promise((resolve, reject) => {
    let active = true;
    let off: (() => void) | undefined;
    function settle(callback: () => void) {
      if (!active) return;
      active = false;
      clearTimeout(timer);
      off?.();
      callback();
    }
    const timer = setTimeout(() => settle(() => reject(phaseError(undefined, -Infinity))), ms);
    timer.unref?.();
    off = controls?.onCancellationRequested?.(() => settle(() => reject(failure(undefined, deadline, true))));
    task.then(value => settle(() => resolve(value)), cause => settle(() => reject(cause)));
  });
}

export async function awaitMutation<T>(work: () => Promise<T>, controls: PhaseControls | undefined, deadline: number,
  record: (value: T) => void | Promise<void> = async () => {}) {
  const before = phaseError(controls, deadline);
  if (before) throw before;
  const result = await work();
  await record(result);
  const after = phaseError(controls, deadline);
  if (after) throw after;
  return result;
}
