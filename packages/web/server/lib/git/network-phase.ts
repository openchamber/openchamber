import type { PhaseControls } from './network-execution-contracts.js';

export const NETWORK_OPERATION_TIMEOUT_MS = 5 * 60 * 1000;

export const transferDeadline = (deadline: number, timeoutMs: number) => Math.max(deadline, Date.now() + timeoutMs);

export const operationError = <Details extends object, Status = number>(code: string, message: string, status: Status | number = 500, details: Details | Record<never, never> = {}) => Object.assign(new Error(message), details, { code, status });

export const phaseError = (controls: PhaseControls | undefined, deadline: number) => {
  if (controls?.isCancellationRequested()) {
    return operationError('CANCELLED', 'Git network operation was cancelled', 499, { cancelled: true });
  }
  const remaining = deadline - Date.now();
  if (remaining <= 0) {
    return operationError('TIMEOUT', 'Git network operation timed out', 408, { timedOut: true });
  }
  return null;
};

export const awaitPhase = <Value>(work: () => Value | PromiseLike<Value>, controls: PhaseControls | undefined, deadline: number): Promise<Value> => {
  const blocked = phaseError(controls, deadline);
  if (blocked) return Promise.reject(blocked);
  const remaining = deadline - Date.now();
  const pending = Promise.resolve().then(work);
  return new Promise<Value>((resolve, reject) => {
    let settled = false;
    let unsubscribe: () => void = () => {};
    const finish = <Result>(callback: (value: Result) => void, value: Result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      unsubscribe();
      callback(value);
    };
    const timer = setTimeout(() => finish(reject,
      operationError('TIMEOUT', 'Git network operation timed out', 408, { timedOut: true })), remaining);
    timer.unref?.();
    unsubscribe = controls?.onCancellationRequested?.(() => finish(reject,
      operationError('CANCELLED', 'Git network operation was cancelled', 499, { cancelled: true }))) ?? unsubscribe;
    pending.then((value) => finish(resolve, value), (error) => finish(reject, error));
  });
};

export const awaitMutation = async <Value>(work: () => Promise<Value>, controls: PhaseControls | undefined, deadline: number, record: (value: Value) => void | Promise<void> = async () => {}) => {
  const blocked = phaseError(controls, deadline);
  if (blocked) throw blocked;
  const value = await work();
  await record(value);
  const interrupted = phaseError(controls, deadline);
  if (interrupted) throw interrupted;
  return value;
};
