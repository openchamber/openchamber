export interface DiffHunk {
    id: string;
    header: string;
    oldStart: number;
    oldLines: number;
    newStart: number;
    newLines: number;
    added: number;
    deleted: number;
    patch: string;
    body: string;
}
export interface DiffFile {
    path: string;
    key: string;
    legacyPath: string | undefined;
    oldPath: string | null;
    status: 'added' | 'deleted' | 'renamed' | 'modified';
    binary: boolean;
    headerText: string;
    hunks: DiffHunk[];
}
export declare function parseDiffFiles(patch: string | undefined, scope?: string): {
    files: DiffFile[];
};
export declare function indexHunks(files: DiffFile[]): Map<string, DiffHunk & Pick<DiffFile, "path" | "status">>;
export declare function listHunkIds(files: DiffFile[]): string[];
