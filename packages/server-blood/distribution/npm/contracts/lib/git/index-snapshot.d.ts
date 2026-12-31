type RawGit = {
    raw: (args: string[]) => Promise<string>;
};
type FeedGit = (args: string[], input: string) => Promise<void>;
export type IndexEntrySnapshot = {
    entries: Array<{
        mode: string;
        oid: string;
        path: string;
    }>;
    absentPaths: string[];
};
export declare const readIndexEntries: (git: RawGit, repoPaths: string[]) => Promise<IndexEntrySnapshot>;
export declare const readHeadEntries: (git: RawGit, repoPaths: string[]) => Promise<IndexEntrySnapshot>;
export declare const hasIndexEntry: (git: RawGit, repoPath: string) => Promise<boolean>;
export declare const assertReadableCommittedSide: (git: RawGit, committedPath: string, committedReadError?: Error) => Promise<void>;
export declare const unstageIndexEntries: (git: RawGit, feedGit: FeedGit, staged: IndexEntrySnapshot) => Promise<void>;
export declare const restoreIndexEntries: (feedGit: FeedGit, snapshot: IndexEntrySnapshot) => Promise<void>;
export {};
