import type { SimpleGit } from 'simple-git';
import type { RangeOptions, RepositoryGitContext } from './service-contracts.js';
interface RangeFileVersionsDeps {
    createRepositoryGitContext: (directory: string) => Promise<RepositoryGitContext & {
        directoryPath: string;
    }>;
    assertRangeRefsResolve: (git: SimpleGit, repoRoot: string, refs: string[]) => Promise<void>;
    getGitBinary: () => string;
}
export declare function createRangeFileVersionsReader({ createRepositoryGitContext, assertRangeRefsResolve, getGitBinary }: RangeFileVersionsDeps): (directory: string, { base, head, path: filePath, previousPath, includeWorkingTree }?: RangeOptions) => Promise<{
    original: string;
    modified: string;
}>;
export {};
