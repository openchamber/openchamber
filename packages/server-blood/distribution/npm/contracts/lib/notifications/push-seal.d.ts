import type { JsonValue } from './contracts.js';
export declare const parsePushKey: (value: JsonValue | undefined) => string | null;
export interface PushContent {
    title?: string | undefined;
    body?: string | undefined;
    url?: string | undefined;
    sessionId?: string | undefined;
}
export interface PushSealPublicJwk {
    kty: 'EC';
    crv: 'P-256';
    x: string;
    y: string;
}
export declare const sealPushContentV2: (input: {
    content: PushContent;
    recipientPublicJwk: PushSealPublicJwk;
    instanceId: string;
    deviceId: string;
}) => string;
export declare const sealPushContent: (pushKey: string, content: PushContent) => string;
export declare const openPushContent: (pushKey: string, sealed: string) => JsonValue;
