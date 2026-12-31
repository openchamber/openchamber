import type { BrowserControlApp } from './http-contracts.js';
export interface UploadFile {
    name: string;
    path: string;
    size: number;
    bytes: Buffer;
}
export interface UploadTicket {
    token: string;
    files: {
        name: string;
        size: number;
    }[];
}
export declare class UploadRefusedError extends Error {
}
export declare const resolveUploadFiles: ({ paths, directory, tempDirectory }: {
    paths: unknown;
    directory: string | null;
    tempDirectory?: string;
}) => Promise<UploadFile[]>;
export declare const createUploadStore: ({ now }?: {
    now?: () => number;
}) => {
    put(files: UploadFile[]): UploadTicket;
    get(token: string, index: number): UploadFile | null;
};
export declare const registerUploadRoute: (app: Pick<BrowserControlApp, 'get'>, { store }: {
    store: ReturnType<typeof createUploadStore>;
}) => void;
