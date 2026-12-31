import type { ControlInput } from '../openchamber-control/contracts.js';
import type { createWatchRuntime } from './runtime.js';
type Watch = Pick<ReturnType<typeof createWatchRuntime>, 'started' | 'validateGroup' | 'reports' | 'cursor'>;
type AssignmentReceipt = {
    resultDelivery?: unknown;
    squadId?: unknown;
};
export declare function prepareWake(action: string, input: ControlInput, owner: string | undefined, lead: boolean, watch?: Watch): {
    input: ControlInput;
    assigned: (result: AssignmentReceipt) => void;
    cancel: () => void | undefined;
    bind: ((id: string, after?: number) => void) | undefined;
};
export {};
