import type { JsonValue } from './contracts.js';
export declare const DOCUMENT_AAD = "openchamber-share-v1 document";
export declare const ANSWER_AAD = "openchamber-share-v1 answer";
export declare const SEAL_OVERHEAD_BYTES: number;
export declare const toBase64Url: (bytes: Uint8Array) => string;
export declare const fromBase64Url: (text: string) => Uint8Array<ArrayBuffer>;
export declare const generateLinkKey: () => Uint8Array<ArrayBuffer>;
export declare const generatePin: () => string;
export declare const deriveShareKeys: (linkKey: Uint8Array<ArrayBuffer>, pin: string) => Promise<{
    auth: Uint8Array<ArrayBuffer>;
    encKey: CryptoKey;
    authHash: string;
}>;
export declare const deriveShareSecrets: (linkKey: Uint8Array<ArrayBuffer>, pin: string) => Promise<{
    auth: Uint8Array<ArrayBuffer>;
    enc: Uint8Array<ArrayBuffer>;
}>;
export declare const importEncKey: (enc: Uint8Array<ArrayBuffer>) => Promise<CryptoKey>;
export declare const sealJson: (encKey: CryptoKey, value: JsonValue, aad: string) => Promise<Uint8Array<ArrayBuffer>>;
export declare const openJson: (encKey: CryptoKey, blob: Uint8Array<ArrayBuffer>, aad: string) => Promise<JsonValue>;
