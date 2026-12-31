import type nodeFsPromises from 'node:fs/promises';
import { type TextEncoding } from './text-encoding.js';
type FsPromises = typeof nodeFsPromises;
export declare class DanglingLinkError extends Error {
}
export declare class FileExistsError extends Error {
}
export declare const createTextFileWriter: (fsPromises: FsPromises) => {
    write: (filePath: string, content: string, expectedEncoding?: TextEncoding) => Promise<void>;
    create: (filePath: string) => Promise<void>;
};
export {};
