export declare const fillerProgram: (uvSha256?: Readonly<Record<'aarch64' | 'x86_64', string>>) => string;
export declare const FILLER_PROGRAM: string;
export interface ToolsFile {
    name: string;
    bytes: Buffer;
}
export declare function buildFillInput({ key, packageJson, files }: {
    key: string;
    packageJson: string;
    files?: readonly ToolsFile[];
}): Buffer<ArrayBuffer>;
