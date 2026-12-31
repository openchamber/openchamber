import type { SimpleGit } from 'simple-git';
type RawGit = Pick<SimpleGit, 'raw'>;
export declare const readPathDiffShowingConflictAgainstHead: (git: RawGit, diffArgs: string[], pathspecs: string[]) => Promise<string>;
export declare const assertPathHasNoMergeConflict: (git: RawGit, repoPath: string) => Promise<void>;
export {};
