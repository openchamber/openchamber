import type { createHostGit } from './host-git.js';
export type HostGit = ReturnType<typeof createHostGit>;
export type RemoveDirectory = (directory: string) => Promise<void>;
interface ErrorProperties {
    code?: unknown;
    message?: unknown;
    details?: unknown;
}
export declare const transferValue: <Value>(value: Value | null | undefined, property?: string) => Value;
export declare const transferErrorProperty: <Cause>(error: Cause, key: keyof ErrorProperties) => ErrorProperties[typeof key];
export declare const withTransferErrorDetails: <Details, Extra extends object>(details: Details, extra: Extra) => Extra;
export declare const SNAPSHOT_IDENTITY: Readonly<{
    GIT_AUTHOR_NAME: "OpenChamber";
    GIT_AUTHOR_EMAIL: "spaces@openchamber.invalid";
    GIT_COMMITTER_NAME: "OpenChamber";
    GIT_COMMITTER_EMAIL: "spaces@openchamber.invalid";
}>;
export declare const EXT_UNCARRIABLE: RegExp;
export declare const INNER_MARGIN_SECONDS = 5;
export declare const spaceRefPrefix: (spaceId: string) => string;
export declare const startRef: (spaceId: string) => string;
export declare const line: (text: string) => string;
export declare const zeroObjectId: (objectFormat: string) => string;
export declare const objectIdPattern: (objectFormat: string) => RegExp;
export declare const innerSeconds: (timeoutMs: number, marginSeconds: number) => number;
export declare const requireTimeout: (value: number) => number;
export declare const requireInnerMargin: (value: number) => number;
export declare function buildExtUrl(argv: readonly string[]): string;
export declare function createTransferSession({ git, temporaryDirectory, removeDirectory, name }: {
    git: HostGit;
    temporaryDirectory: string;
    removeDirectory?: RemoveDirectory | undefined;
    name: string;
}): {
    withHostGit: <Result>(failureCode: string, work: (g: HostGit, directory: string) => Promise<Result>) => Promise<Result>;
    requireGitVersion: (g: HostGit, directory: string) => Promise<void>;
    requireWorkTree: (g: HostGit, repository: string) => Promise<string>;
};
export {};
