export type TextEncoding = 'utf-8' | 'windows-1252' | 'unknown';
export declare class UnencodableCharacterError extends Error {
    readonly encoding: TextEncoding;
    readonly character: string;
    constructor(encoding: TextEncoding, character: string);
}
export declare class EncodingChangedError extends Error {
    constructor();
}
export declare class UnknownEncodingError extends Error {
    constructor();
}
export declare const detectTextEncoding: (bytes: Uint8Array) => TextEncoding;
export declare const decodeText: (bytes: Uint8Array, encoding: TextEncoding) => string;
export declare const decodeDetectedText: (bytes: Uint8Array) => string;
export declare const encodeText: (content: string, encoding: TextEncoding) => Buffer;
export declare const resolveWriteEncoding: (existing: Uint8Array | null, expected: TextEncoding | undefined) => TextEncoding;
