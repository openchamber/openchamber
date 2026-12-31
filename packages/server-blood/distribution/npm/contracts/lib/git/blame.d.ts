type GitBlameCommit = {
    hash: string;
    author: string;
    authorTime: number;
    summary: string;
};
type GitBlameResult = {
    kind: 'blame';
    commits: GitBlameCommit[];
    lines: number[];
    text: string;
} | {
    kind: 'untracked';
} | {
    kind: 'too-large';
} | {
    kind: 'converted';
};
export declare function getBlame(directory: string, filePath: string): Promise<GitBlameResult>;
export {};
