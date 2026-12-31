export type ZipExtractionResult = {
    ok: true;
} | {
    ok: false;
    code: 'extract-failed';
};
export declare const extractZipBuffer: (buffer: Buffer, destRoot: string) => Promise<ZipExtractionResult>;
export declare const unwrapGuestRoot: (extracted: string) => Promise<string>;
