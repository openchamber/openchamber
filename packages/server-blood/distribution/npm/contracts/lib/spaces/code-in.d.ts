import { createTransferSession } from './code-transfer.js';
import type { SpaceExec } from './command-contracts.js';
export interface CodeTransferPlace {
    exec: SpaceExec;
    execArgv: (spaceId: string) => Promise<string[]>;
}
export interface CodeInOptions extends Omit<Parameters<typeof createTransferSession>[0], 'name' | 'temporaryDirectory'> {
    place: CodeTransferPlace | null;
    temporaryDirectory?: string;
}
export interface SnapshotRequest {
    repository: string;
    spaceId: string;
    mode: string;
}
export interface BringRequest extends Omit<SnapshotRequest, 'mode'> {
    mode?: string;
    timeoutMs?: number;
    innerMarginSeconds?: number;
}
export interface HistoryRequest extends Omit<BringRequest, 'mode'> {
    spacePath: string;
    base: string;
}
export interface HistoryResult {
    status: 'sent' | 'already_complete' | 'host_shallow';
}
export declare function createCodeIn({ git, place, temporaryDirectory, removeDirectory }: CodeInOptions): {
    takeSnapshot: (request: SnapshotRequest) => Promise<{
        repository: string;
        prefix: string;
        objectFormat: string;
        base: string;
        staged: string;
        start: string;
        branch: string | null;
        identity: {
            name: string;
            email: string;
        };
        ref: string;
    }>;
    removeSpaceRefs: (request: Pick<SnapshotRequest, 'repository' | 'spaceId'>) => Promise<string[]>;
    bringCodeIn: (request: BringRequest) => Promise<{
        spacePath: string;
        projectPath: string;
        base: string;
        staged: string;
        start: string;
        branch: string | null;
        objectFormat: string;
        identityCopied: {
            name: boolean;
            email: boolean;
        };
    }>;
    sendHistory: (request: HistoryRequest) => Promise<HistoryResult>;
};
