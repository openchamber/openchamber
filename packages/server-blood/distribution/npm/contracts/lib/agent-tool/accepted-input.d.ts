import type { ControlInput } from '../openchamber-control/contracts.js';
export interface AcceptedInput {
    input: ControlInput;
    note?: string;
}
export declare const acceptInput: (action: string, given: ControlInput) => AcceptedInput;
