export declare const RELAY_PROTOCOL_VERSION = 1;
export declare const MAX_PLAINTEXT_FRAME_BYTES: number;
export declare const RelayCloseCode: {
    ControlReplaced: number;
    RekeyMismatch: number;
    ChannelFailure: number;
};
export declare const generateEcdhKeyPair: () => Promise<CryptoKeyPair>;
export declare const exportPublicKeyJwk: (key: CryptoKey) => Promise<{
    kty: string | undefined;
    crv: string | undefined;
    x: string | undefined;
    y: string | undefined;
}>;
interface HandshakeJwk {
    kty?: unknown;
    crv?: unknown;
    x?: unknown;
    y?: unknown;
}
export declare const importEcdhPublicKey: (jwk: HandshakeJwk) => Promise<CryptoKey>;
export declare const importEcdhPrivateKey: (jwk: JsonWebKey) => Promise<CryptoKey>;
export declare const generateHandshakeNonce: () => Uint8Array<ArrayBuffer>;
export declare const deriveSessionKeys: (ownPrivateKey: CryptoKey, peerPublicKey: CryptoKey, handshakeNonce: Uint8Array<ArrayBuffer>) => Promise<{
    clientToHost: CryptoKey;
    hostToClient: CryptoKey;
}>;
export declare const createFrameEncryptor: (key: CryptoKey) => {
    encrypt(plaintext: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>>;
};
export declare const createFrameDecryptor: (key: CryptoKey) => {
    decrypt(frame: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>>;
};
export declare const bytesToBase64Url: (bytes: Uint8Array) => string;
export declare const base64UrlToBytes: (value: string) => Uint8Array<ArrayBuffer>;
export interface RelayChannel {
    encryptor: ReturnType<typeof createFrameEncryptor>;
    decryptor: ReturnType<typeof createFrameDecryptor>;
}
type HandshakeAction = {
    type: 'fail';
    closeCode: number;
    reason: string;
} | {
    type: 'ignore';
} | {
    type: 'send-text';
    text: string;
} | {
    type: 'established';
    batch: boolean;
    flowControl: boolean;
    compact: boolean;
    replyText: string;
    channel: RelayChannel;
};
export interface RelayCapabilities {
    batch?: boolean;
    flowControl?: boolean | undefined;
    compact?: boolean | undefined;
}
export declare const createHostHandshake: (hostEncPrivateKey: CryptoKey, options?: RelayCapabilities) => {
    readonly established: boolean;
    handleText(raw: string): Promise<HandshakeAction>;
};
export {};
