export interface KeyProvider {
    id: string;
    name: string;
    origin: string | null;
    key: string;
    credentialID?: string | undefined;
}
export declare const readKeyProviders: () => Promise<KeyProvider[]>;
export declare const describeKeyProviders: (address: string | undefined) => Promise<{
    id: string;
    name: string;
    keyId: string;
    matches: boolean;
    approved: boolean;
}[]>;
export declare const resolveProviderKey: (choice: string | undefined, address: string) => Promise<{
    provider: KeyProvider;
    keyId: string;
    approvedKey: string | undefined;
} | null>;
export declare const approvedProviderKey: (choice: string | undefined, address: string | undefined) => Promise<string | undefined>;
export declare const findKeyProvider: (id: string) => Promise<KeyProvider | undefined>;
