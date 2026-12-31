import type nodeFsPromises from 'node:fs/promises';
export declare const readTextFile: (fsPromises: Pick<typeof nodeFsPromises, 'readFile'>, filePath: string, statSize: number) => Promise<{
    encoding: import("./text-encoding.js").TextEncoding;
    text: string;
}>;
