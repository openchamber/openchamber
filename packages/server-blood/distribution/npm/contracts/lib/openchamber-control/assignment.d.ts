import type { createLeadActions } from '../session-lead/actions.js';
import type { ControlOptions } from './service.js';
export type AssignmentActions = ReturnType<typeof createLeadActions> & {
    eligible: (id: string) => boolean;
};
export declare function withAssignment<T>(action: string, options: ControlOptions, lead: AssignmentActions | null, now: () => number, run: () => Promise<T>): Promise<T>;
