import type { OpenCodeLifecycleState } from '../opencode/lifecycle.js';
import type { SessionActivityOptions } from '../opencode/session-activity.js';
export type UpdateShellSource = Pick<SessionActivityOptions, 'buildOpenCodeUrl' | 'getOpenCodeAuthHeaders'> & {
    state: Pick<OpenCodeLifecycleState, 'openCodeProcess' | 'isOpenCodeReady' | 'isRestartingOpenCode' | 'isExternalOpenCode'>;
    skipStart: boolean;
};
export type UpdateShellState = 'idle' | 'busy' | 'unknown';
export declare function shellUpdateError(state: UpdateShellState): {
    code: string;
    error: string;
} | null;
export declare function readUpdateShells({ state, skipStart, buildOpenCodeUrl, getOpenCodeAuthHeaders }: UpdateShellSource): Promise<UpdateShellState>;
