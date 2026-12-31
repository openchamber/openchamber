import type { GitProcess } from '../git-process/index.js';
import type { Completion, ExecutionControls, ExecutionPlan, PublicTarget } from './network-execution-contracts.js';
import type { JsonValue } from '../shared/json-values.js';
import type { createGitNetworkOperationStore } from './network-operation-storage.js';
import type { StoredNetworkError, StoredNetworkStep, StoredHydration } from './network-storage-contracts.js';
export type RegistryPublicPlan = {
    operationId: string;
    runtimeIdentity?: {
        id: string;
        platform: string;
        label?: string;
    } | undefined;
    transport?: JsonValue | undefined;
    target: PublicTarget;
};
export type RegistryCompletion = {
    state: string;
    error?: StoredNetworkError;
    stepResults?: StoredNetworkStep[] | undefined;
    hydration?: StoredHydration;
};
export type RegistrySnapshot = RegistryPublicPlan & {
    transport: JsonValue | undefined;
    state: string;
    completedSteps: string[];
} & Omit<RegistryCompletion, 'state'>;
export interface RegistryOptions {
    maxEntries?: number;
    terminalRetentionMs?: number;
    plannedRetentionMs?: number;
    now?: () => number;
    cancelChild?: (child: GitProcess) => void;
    store?: ReturnType<typeof createGitNetworkOperationStore> | undefined;
}
type Execute = (plan: ExecutionPlan, controls: RegistryControls) => Completion | void | PromiseLike<Completion | void>;
export type RegistryControls = ExecutionControls;
export declare const TERMINAL_STATES: Set<string>;
export declare const OPERATION_STEPS: Set<string>;
export declare const ERROR_CODES: Set<string>;
export declare const FAILURE_ERROR_CODES: Set<string>;
export declare const STATE_ERROR_CODES: Readonly<Partial<Record<string, ReadonlySet<string>>>>;
export declare const HYDRATION_STATUSES: Set<string>;
export declare const expectedHydrationStatus: (parts: readonly {
    status: string;
}[]) => string;
export declare const isSafeDisplayEndpoint: (value: unknown) => value is string;
export declare const isRelativeCheckoutPath: (value: unknown) => value is string;
export declare function cloneAndFreeze<Value>(value: Value): Value;
export declare function createNetworkOperationRegistry({ maxEntries, terminalRetentionMs, plannedRetentionMs, now, cancelChild, store, }?: RegistryOptions): {
    register: (plans: {
        internalPlan: ExecutionPlan;
        publicPlan: RegistryPublicPlan;
    }) => Promise<RegistrySnapshot> | RegistrySnapshot;
    start: (operationId: string, execute: Execute) => Promise<RegistrySnapshot>;
    cancel: (operationId: string) => Promise<RegistrySnapshot> | RegistrySnapshot;
    finish: (operationId: string, completion: RegistryCompletion) => Promise<RegistrySnapshot> | RegistrySnapshot;
    get: (operationId: string) => Promise<RegistrySnapshot> | RegistrySnapshot;
    getInternalPlan(operationId: string): ExecutionPlan | undefined;
    isCancellationRequested(operationId: string): boolean;
    cleanup: () => number | Promise<number>;
};
export {};
