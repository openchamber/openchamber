import type { CredentialJson, CursorCredential, ExeDevCredential, ManagedCredentialProvider, ManagedCredentialStatus, ZenmuxCredential } from './contracts.js';
export declare const normalizers: {
    'exe-dev': (value: CredentialJson | undefined) => {
        usageToken: string;
    } | null;
    cursor: (value: CredentialJson | undefined) => {
        accessToken: string;
        refreshToken: string;
    } | null;
    zenmux: (value: CredentialJson | undefined) => {
        platformApiKey: string;
    } | null;
};
export declare function readManagedCredential(providerId: 'cursor'): CursorCredential | null;
export declare function readManagedCredential(providerId: 'exe-dev'): ExeDevCredential | null;
export declare function readManagedCredential(providerId: 'zenmux'): ZenmuxCredential | null;
export declare function readManagedCredential(providerId: ManagedCredentialProvider): CursorCredential | ExeDevCredential | ZenmuxCredential | null;
export declare const writeManagedCredential: (providerId: ManagedCredentialProvider, value: CredentialJson | undefined) => ManagedCredentialStatus;
export declare const getManagedCredentialStatus: (providerId: ManagedCredentialProvider) => ManagedCredentialStatus;
export declare const deleteManagedCredential: (providerId: ManagedCredentialProvider) => void;
