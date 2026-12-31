import type { Request } from '../shared/http-contracts.js';
export interface PasskeyOptions {
    passwordBinding?: string;
    readSettingsFromDiskMigrated?: (() => Promise<{
        publicOrigin?: unknown;
    }>) | undefined;
    storeFile?: string;
}
export interface StoredPasskey {
    id: string;
    publicKey: string;
    counter: number;
    transports: string[];
    deviceType: string;
    backedUp: boolean;
    createdAt: number;
    lastUsedAt: number | null;
    label: string;
    customLabel?: string | null;
    rpID: string;
    accountId: string | null;
    accessEpoch: number | null;
}
export interface PasskeyAccount {
    accountId: string;
    accessEpoch: number;
}
interface PasskeyInput {
    id?: unknown;
    publicKey?: unknown;
    rpID?: unknown;
    counter?: unknown;
    transports?: unknown;
    deviceType?: unknown;
    backedUp?: unknown;
    createdAt?: unknown;
    lastUsedAt?: unknown;
    label?: unknown;
    customLabel?: unknown;
    accountId?: unknown;
    accessEpoch?: unknown;
}
interface VerificationInput {
    requestId?: unknown;
    response?: unknown;
}
declare const isLocalRpId: (rpID: string) => rpID is "127.0.0.1" | "::1" | "localhost";
export declare const getCurrentRequestOrigin: (req: Pick<Request, 'headers' | 'socket'>) => string;
export declare const createUiPasskeys: ({ passwordBinding, readSettingsFromDiskMigrated, storeFile, }?: PasskeyOptions) => {
    enabled: boolean;
    getStatus: (req: Request) => {
        enabled: boolean;
        hasPasskeys: boolean;
        passkeyCount: number;
        rpID: string;
    };
    listPasskeys: (req: Request) => {
        id: string;
        label: string;
        customLabel: string | null | undefined;
        createdAt: number;
        lastUsedAt: number | null;
        deviceType: string;
        backedUp: boolean;
    }[];
    revokePasskey: (req: Request, passkeyId: PasskeyInput['id']) => {
        revoked: boolean;
        passkeyCount: number;
    };
    renamePasskey: (req: Request, passkeyId: PasskeyInput['id'], label: PasskeyInput['label']) => {
        renamed: boolean;
        passkey: {
            id: string;
            label: string;
            customLabel: string | null | undefined;
            createdAt: number;
            lastUsedAt: number | null;
            deviceType: string;
            backedUp: boolean;
        };
    };
    clearAllPasskeys: () => {
        cleared: boolean;
        clearedCount: number;
    };
    beginRegistration: (req: Request, { label }?: {
        label?: string;
    }) => Promise<{
        requestId: string;
        optionsJSON: import("@simplewebauthn/server").PublicKeyCredentialCreationOptionsJSON;
    }>;
    finishRegistration: (input: VerificationInput['response'], account?: PasskeyAccount | null) => Promise<{
        verified: boolean;
        passkeyCount: number;
    }>;
    beginAuthentication: (req: Request) => Promise<{
        requestId: string;
        optionsJSON: import("@simplewebauthn/server").PublicKeyCredentialRequestOptionsJSON;
    }>;
    finishAuthentication: (input: VerificationInput['response']) => Promise<{
        verified: boolean;
        account: PasskeyAccount | null;
    }>;
    dispose: () => void;
    isLocalRpId: typeof isLocalRpId;
};
export {};
