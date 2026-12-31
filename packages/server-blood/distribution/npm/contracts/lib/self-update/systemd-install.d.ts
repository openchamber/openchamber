import * as childProcess from 'child_process';
import type { RetainedRelease } from './retained-release.js';
import { type UpdateShellState } from './shells.js';
type ProcessRunner = Pick<typeof childProcess, 'spawn' | 'execFile'>;
interface SystemdUpdateJob {
    managerFlags: string[];
    serviceUnit: string;
    serverPid: number;
    release: RetainedRelease;
    version: string;
    command: string;
    environment: string[];
}
export declare function createSystemdUpdate(readUpdateShells: () => Promise<UpdateShellState>, markFailed: () => void, processes?: ProcessRunner): {
    isPending: () => boolean;
    getRestartError: () => string | null;
    start(job: SystemdUpdateJob): Promise<string>;
};
export {};
