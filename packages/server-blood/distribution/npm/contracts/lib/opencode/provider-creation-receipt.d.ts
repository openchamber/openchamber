import type { ProviderEntity } from './config-v2.js';
export declare const creationDigest: (serialized: string) => string;
export declare function providerCreationReceipt(id: string): {
    read: () => {
        attempt: string;
        request: string;
        entry: string;
        completed?: boolean | undefined;
    } | null;
    retired: (attempt: string) => boolean;
    save: (attempt: string, request: string, entry: ProviderEntity, completed?: boolean) => void;
    clear: () => void;
};
