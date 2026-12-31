import { createCodeIn } from './code-in.js';
import { createCodeOut } from './code-out.js';
import type { CodeTransferPlace } from './code-in.js';
import type { CommandOptions, SpaceExecOptions } from './command-contracts.js';
type CodeInOptions = Omit<Parameters<typeof createCodeIn>[0], 'git' | 'place' | 'temporaryDirectory'>;
type CodeOutOptions = Omit<Parameters<typeof createCodeOut>[0], 'git' | 'place' | 'temporaryDirectory'>;
type SetupGit = (args: string[], options?: {
    input?: string | Buffer;
}) => string;
export declare const SECRET = "bait-secret-do-not-travel-7f3a";
export declare const OBJECTS_ONLY_TEXT = "deleted-file-only-in-objects-5c1e";
export declare const removeTestHosts: () => void;
export declare const forConfig: (file: string) => string;
export declare const SETUP_GIT: string[];
export declare function createTestHost({ config, identity, ownHome }?: {
    config?: string | undefined;
    identity?: boolean | undefined;
    ownHome?: boolean | undefined;
}): {
    root: string;
    environment: NodeJS.ProcessEnv;
    git: {
        run: (directory: string, args: string[], { env, stdin, timeoutMs, maxOutputBytes, keepTail, killTree, keepAtExit, signal }?: CommandOptions) => Promise<import("./command-contracts.js").CommandResult>;
        output: (directory: string, args: string[], options?: CommandOptions) => Promise<string>;
    };
    sh: (directory: string, args: string[], { input }?: {
        input?: string | Buffer;
    }) => string;
    addConfig: (text: string) => void;
    codeIn: (place?: CodeTransferPlace | null, options?: CodeInOptions) => {
        takeSnapshot: (request: import("./code-in.js").SnapshotRequest) => Promise<{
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
        removeSpaceRefs: (request: Pick<import("./code-in.js").SnapshotRequest, 'repository' | 'spaceId'>) => Promise<string[]>;
        bringCodeIn: (request: import("./code-in.js").BringRequest) => Promise<{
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
        sendHistory: (request: import("./code-in.js").HistoryRequest) => Promise<import("./code-in.js").HistoryResult>;
    };
    codeOut: (place?: CodeTransferPlace | null, options?: CodeOutOptions) => {
        bringCodeOut: (request: import("./code-out-contracts.js").CodeOutRequest) => Promise<import("./code-out-contracts.js").CodeOutSummary>;
        applyAsBranch: (request: import("./code-out-contracts.js").ApplyRequest & {
            branch: string;
        }) => Promise<{
            branch: string;
            commit: string;
        }>;
        applyAsChanges: (request: import("./code-out-contracts.js").ApplyRequest) => Promise<import("./code-out-contracts.js").ApplyChangesResult>;
        describeApplyState: (request: import("./code-out-contracts.js").ApplyRequest) => Promise<import("./code-out-contracts.js").ApplyState>;
    };
};
export declare function makeBait(host: ReturnType<typeof createTestHost>, { name, objectFormat }?: {
    name?: string | undefined;
    objectFormat?: string | undefined;
}): {
    repo: string;
    g: (args: string[], options?: {
        input?: string | Buffer;
    }) => string;
};
export declare const readTree: (g: SetupGit, treeish: string) => {
    [k: string]: {
        mode: string;
        id: string;
    };
};
export declare const blob: (g: SetupGit, treeish: string, file: string) => string;
export declare const hostState: (directory: string) => Record<string, string>;
export declare const unexpectedChanges: (before: ReturnType<typeof hostState>, after: ReturnType<typeof hostState>, { spaceIds, codeOut }?: {
    spaceIds?: string[];
    codeOut?: boolean;
}) => string[];
export declare const shortStatus: (g: SetupGit) => string;
export declare function createLocalPlace(host: ReturnType<typeof createTestHost>, behaviour?: string, spaceId?: string, { codeOut }?: {
    codeOut?: boolean | undefined;
}): {
    root: string;
    local: (inside: string) => string;
    setBehaviour: (next: string) => void;
    inside: (args: string[], { env, input }?: {
        env?: NodeJS.ProcessEnv;
        input?: string | Buffer;
    }) => {
        code: number | null;
        stdout: string;
        stderr: string;
    };
    lastCommand: () => any;
    historyPushes: () => number;
    hangPid: () => number;
    uploadPackExit: () => string | null;
    place: {
        execArgv: (id: string) => Promise<string[]>;
        exec: (id: string, argv: string[], { timeoutMs }?: SpaceExecOptions) => Promise<import("./command-contracts.js").CommandResult>;
    };
};
export {};
