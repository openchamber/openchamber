import type { CredentialJson, ManagedCredential } from './contracts.js';
export declare const readQuotaCredential: <T>(providerId: string, normalize: (value: CredentialJson) => T) => T | null;
export declare const writeQuotaCredential: (providerId: string, credential: ManagedCredential) => void;
export declare const deleteQuotaCredential: (providerId: string) => void;
export declare const deleteLegacyOpenCodeGoCredential: () => void;
export declare const deleteLegacyOllamaCloudCredential: () => void;
