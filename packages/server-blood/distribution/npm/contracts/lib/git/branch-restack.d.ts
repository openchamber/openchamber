import type { SimpleGit } from 'simple-git';
export declare const BRANCH_CREATION_SOURCE_RE: RegExp;
export declare function isOwnRemoteCopy(git: SimpleGit, source: string, branchName: string): Promise<boolean>;
export declare function findRestackedParent(git: SimpleGit, branchName: string, parentRefs: readonly string[]): Promise<string | null | undefined>;
