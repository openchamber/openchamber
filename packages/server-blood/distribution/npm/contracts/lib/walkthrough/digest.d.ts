import type { DiffFile } from './hunks.js';
export interface DiffSection {
    scope: string;
    patch: string;
}
export interface DigestFile extends DiffFile {
    scope: string;
    generated: boolean;
}
export declare function buildDigest(sections: DiffSection[]): {
    digest: {
        files: {
            path: string;
            oldPath?: string;
            scope?: string;
            binary?: true;
            status: "added" | "deleted" | "modified" | "renamed";
            hunks: {
                alias: string;
                header: string;
                oldLines: string;
                newLines: string;
                added: number;
                deleted: number;
                patch: string;
            }[];
        }[];
    };
    files: DigestFile[];
    idByAlias: Map<string, string>;
    aliasById: Map<string, string>;
    hunkCount: number;
    fileCount: number;
    generatedFileCount: number;
    generatedPaths: string[];
};
