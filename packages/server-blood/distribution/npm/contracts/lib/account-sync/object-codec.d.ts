import { type Compression, type ObjectHeader } from '../../vendor/account-core/index.js';
import type { ItemBody, KeyAccess } from './contracts.js';
export type OpenedRemote = {
    header: ObjectHeader;
    item: ItemBody | null;
    generation: number;
    digest: string;
};
export declare class UnknownGenerationError extends Error {
    constructor(generation: number);
}
export declare class KeyRefreshError extends Error {
    constructor(cause: Error);
}
export type ObjectCodec = ReturnType<typeof createObjectCodec>;
export declare const createObjectCodec: (keys: KeyAccess, compression: Compression) => {
    oidFor: (namespace: string, key: string) => Promise<string>;
    seal(namespace: string, input: {
        header: ObjectHeader;
        body: Uint8Array;
        compress: boolean;
        pad: boolean;
    }): Promise<{
        oid: string;
        envelope: Uint8Array<ArrayBufferLike>;
        digest: string;
        generation: number;
    }>;
    open(namespace: string, oid: string, envelope: Uint8Array): Promise<OpenedRemote & {
        derivedOid: string;
    }>;
};
