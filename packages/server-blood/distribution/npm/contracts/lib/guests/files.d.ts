import defaultFs from 'node:fs/promises';
import defaultPath from 'node:path';
type FileFailure = {
    ok: false;
    code: string;
    message: string;
};
type FilePathOptions = {
    path: string;
    projectDirectory?: string | null | undefined;
    patterns?: string[] | undefined;
    homeDir: string;
    fsPromises?: typeof defaultFs;
    nodePath?: typeof defaultPath;
};
type FileOperationOptions = FilePathOptions & {
    op: string;
    content?: string | null | undefined;
    grants?: string[];
};
export declare const expandHome: (pattern: string, homeDir: string) => string;
export declare const resolveGuestFolders: (folders: readonly string[], homeDir: string, nodePath?: defaultPath.PlatformPath) => string[] | null;
export declare const globToRegExp: (pattern: string) => RegExp;
export declare const matchesFilesystemPattern: (canonicalPath: string, patterns: string[], homeDir: string, nodePath?: defaultPath.PlatformPath) => boolean;
export declare const resolveGuestFilePath: ({ path: rawPath, projectDirectory, patterns, homeDir, fsPromises, nodePath, }: FilePathOptions) => Promise<FileFailure | {
    ok: true;
    scope: 'project' | 'filesystem';
    absolute: string;
}>;
export declare const runGuestFileOperation: ({ op, path: rawPath, content, projectDirectory, patterns, grants, homeDir, fsPromises, nodePath, }: FileOperationOptions) => Promise<FileFailure | {
    ok: true;
    result: {
        content: string;
    };
} | {
    ok: true;
    result: {
        written: true;
    };
} | {
    ok: true;
    result: {
        entries: Array<{
            name: string;
            kind: 'other' | 'file' | 'directory';
        }>;
    };
} | {
    ok: true;
    result: {
        kind: 'missing' | 'file' | 'directory' | 'other';
        size: number;
        mtime: number;
    };
}>;
export {};
