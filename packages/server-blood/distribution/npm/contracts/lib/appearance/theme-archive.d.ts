export interface ZipLimits {
    maxFileBytes: number;
    maxTotalBytes: number;
    maxEntries: number;
}
export declare function openZipArchive(bytes: Buffer, limits: ZipLimits): {
    names: string[];
    read: (name: string) => Promise<Buffer>;
};
export declare function openThemeArchive(bytes: Buffer): (name: string) => Promise<string>;
export declare function writeStoredZip(files: readonly {
    name: string;
    data: Buffer;
}[]): Buffer;
