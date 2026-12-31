import type { AllowedNameOptions, ApplyChangesResult, ApplyRequest, ApplyState, CodeOutOptions, CodeOutRequest, CodeOutSummary, RedirectedFolderOptions } from './code-out-contracts.js';
export declare function firstRedirectedFolder(top: string, paths: string[], { ignoreCase, precompose, deletedLinks, lstat, realpath }?: RedirectedFolderOptions): Promise<string | null>;
export declare function nameNotAllowedHere(created: string[], all: string[], { platform, ignoreCase, precompose, deleted, top, longPaths }?: AllowedNameOptions): {
    path: string;
    rule: string;
    other: null;
} | {
    path: string;
    rule: string;
    other: string;
} | null;
export declare function createCodeOut({ git, place, temporaryDirectory, removeDirectory, platform, readBackTimeoutMs, sizePollMs, files }: CodeOutOptions): {
    bringCodeOut: (request: CodeOutRequest) => Promise<CodeOutSummary>;
    applyAsBranch: (request: ApplyRequest & {
        branch: string;
    }) => Promise<{
        branch: string;
        commit: string;
    }>;
    applyAsChanges: (request: ApplyRequest) => Promise<ApplyChangesResult>;
    describeApplyState: (request: ApplyRequest) => Promise<ApplyState>;
};
