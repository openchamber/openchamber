export declare class ProjectFilePathError extends Error {
}
export declare function readProjectFile(root: string, relative: string, limit: number, excluded: readonly string[]): Promise<{
    content: Buffer<ArrayBuffer>;
    mode: number;
} | null>;
export declare function stageProjectFile(root: string, relative: string, excluded: readonly string[], content: Buffer, mode: number, replace: boolean): Promise<"kept" | "written">;
