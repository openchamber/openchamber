export type TerminalWsBinaryChunk = Uint8Array | ArrayBuffer;
export type TerminalWsBinaryMessage = TerminalWsBinaryChunk | TerminalWsBinaryChunk[];
export type TerminalWsJsonValue = string | number | boolean | null | TerminalWsJsonValue[] | TerminalWsJsonObject;
export interface TerminalWsJsonObject {
    [property: string]: TerminalWsJsonValue | undefined;
}
export interface TerminalWsFrameOptions {
    gzip?: boolean;
}
export declare const TERMINAL_WS_PATH = "/api/terminal/ws";
export declare const TERMINAL_WS_CONTROL_TAG_JSON = 1;
export declare const TERMINAL_WS_CONTROL_TAG_GZIP_JSON = 2;
export declare const TERMINAL_WS_MAX_PAYLOAD_BYTES: number;
export declare const parseRequestPathname: (requestUrl: string | null | undefined) => string;
export declare const normalizeTerminalWsMessageToBuffer: (rawData: TerminalWsBinaryMessage) => Buffer<ArrayBufferLike>;
export declare const readTerminalWsControlFrame: (rawData: TerminalWsBinaryMessage | null | undefined) => TerminalWsJsonValue[] | TerminalWsJsonObject | null;
export declare const createTerminalWsControlFrame: (payload: TerminalWsJsonValue, { gzip }?: TerminalWsFrameOptions) => Buffer<ArrayBuffer>;
