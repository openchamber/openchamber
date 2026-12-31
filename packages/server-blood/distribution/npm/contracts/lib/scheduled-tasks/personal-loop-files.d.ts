export declare const personalLoopWasImported: (file: string) => boolean;
export declare const personalLoopNeedsApproval: (file: string) => boolean;
export declare const approvePersonalLoop: (file: string) => void;
export declare const withLoopFileWriteLock: <T>(file: string, write: () => Promise<T>) => Promise<T>;
export declare const createPersonalLoopFiles: (homeDir: string, maxBytes: number) => {
    root: string;
    list: () => Promise<{
        name: string;
        fingerprint: string | null;
    }[]>;
    read: (name: string) => Promise<Buffer<ArrayBuffer> | null>;
    importFile: (name: string, value: Uint8Array | null, matches: (bytes: Uint8Array | null) => boolean) => Promise<"applied" | "changed" | "invalid" | "unavailable">;
};
