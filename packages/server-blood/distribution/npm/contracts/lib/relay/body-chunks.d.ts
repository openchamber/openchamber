export declare const splitBody: (bytes: Uint8Array) => {
    ends: number[];
    hashes: number[];
};
export declare const createKnownChunks: () => {
    add: (payload: Uint8Array) => void;
    encode: (body: Uint8Array) => Buffer | null;
};
