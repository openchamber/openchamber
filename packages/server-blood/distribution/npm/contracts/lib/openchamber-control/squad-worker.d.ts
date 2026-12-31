import type { createPoolServer } from '../pools/server.js';
import type { ControlInput, ControlOptions } from './contracts.js';
export type SquadControl = Pick<ReturnType<typeof createPoolServer>, 'executeAction' | 'readCaller'>;
export declare function createWorkerGate(squads?: SquadControl): {
    assertAllowed: (action: string, options: ControlOptions) => Promise<import("@opencode/client").SessionInfo | undefined>;
    report: (input: ControlInput, options: ControlOptions) => ReturnType<SquadControl['executeAction']>;
};
