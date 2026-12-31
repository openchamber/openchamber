import type { PhaseControls } from './network-execution-contracts.js';
export declare const NETWORK_OPERATION_TIMEOUT_MS: number;
export declare const transferDeadline: (deadline: number, timeoutMs: number) => number;
export declare const operationError: <Details extends object, Status = number>(code: string, message: string, status?: Status | number, details?: Details | Record<never, never>) => Error & ((Details | Record<never, never>) & {
    code: string;
    status: number | Status;
});
export declare const phaseError: (controls: PhaseControls | undefined, deadline: number) => (Error & Record<never, never> & {
    code: string;
    status: number;
}) | null;
export declare const awaitPhase: <Value>(work: () => Value | PromiseLike<Value>, controls: PhaseControls | undefined, deadline: number) => Promise<Value>;
export declare const awaitMutation: <Value>(work: () => Promise<Value>, controls: PhaseControls | undefined, deadline: number, record?: (value: Value) => void | Promise<void>) => Promise<Value>;
