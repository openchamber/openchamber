import type nodeFsPromises from 'node:fs/promises';
import type nodePath from 'node:path';
type PathModule = typeof nodePath;
type RealPath = Pick<typeof nodeFsPromises, 'realpath'>;
type HomeSource = {
    homedir: () => string;
};
type ResolvedTarget = {
    base: string;
    resolved: string;
};
type TargetDeps = {
    fsPromises: RealPath;
    path: PathModule;
    os: HomeSource;
};
export declare const isPathWithinRoot: (resolvedPath: string, rootPath: string | null | undefined, path: PathModule, os: HomeSource) => boolean;
export declare const canonicalizeFinishedPath: (targetPath: string, fsPromises: RealPath, path: PathModule) => Promise<string>;
export declare const containedPath: (resolved: ResolvedTarget, { fsPromises, path, os }: TargetDeps) => Promise<string | null>;
export declare const containedPathOrChatFolder: (resolved: ResolvedTarget, chatsRoots: string[], deps: TargetDeps) => Promise<string | null>;
export declare const containedMkdirPath: (resolved: ResolvedTarget, chatsRoots: string[], deps: TargetDeps) => Promise<string | null>;
export declare const containedWritePath: (resolved: ResolvedTarget, { fsPromises, path, os }: TargetDeps) => Promise<string | null>;
export declare const containedRenamePaths: (source: ResolvedTarget, destination: ResolvedTarget, deps: TargetDeps) => Promise<{
    sourcePath: string;
    destinationPath: string;
} | null>;
export {};
