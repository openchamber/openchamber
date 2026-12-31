export declare const sealToHost: (plaintext: Uint8Array<ArrayBuffer>, publicKey: CryptoKey, info: string, aad: string) => Promise<Buffer<ArrayBuffer>>;
export declare const openHostSeal: (blob: Buffer, privateKey: CryptoKey, info: string, aad: string) => Promise<Buffer<ArrayBuffer>>;
