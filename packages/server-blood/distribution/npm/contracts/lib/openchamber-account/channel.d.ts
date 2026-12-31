import { z } from 'zod';
import { type JsonValue } from '../shared/json-values.js';
import type { WebSocket } from '../shared/websocket-contracts.js';
export declare const ACCOUNT_CHANNEL_PATH = "/v1/account/channel";
export declare const ACCOUNT_CHANNEL_PROTOCOL: {
    readonly channel: 'openchamber.channel';
    readonly tokenPrefix: 'token.';
};
export declare const CHANNEL_PING_MS = 60000;
export declare const CHANNEL_REVOKED_CLOSE = 4001;
export declare const CHANNEL_BACKOFF_CAP_MS: number;
export declare const CHANNEL_HANDSHAKE_MS = 15000;
export declare const accountChannelProtocols: (token: string) => string[];
export declare const accountChannelUrl: (apiUrl: string) => string;
declare const connectNoticeSchema: z.ZodObject<{
    t: z.ZodLiteral<"connect">;
    instanceId: z.ZodString;
}, z.core.$strip>;
export type ConnectNotice = z.infer<typeof connectNoticeSchema>;
export declare const parseConnectNotice: (message: JsonValue) => ConnectNotice | null;
declare const hookNoticeSchema: z.ZodObject<{
    t: z.ZodLiteral<"hook">;
    instanceId: z.ZodString;
}, z.core.$strip>;
export declare const parseHookNotice: (message: JsonValue) => z.infer<typeof hookNoticeSchema> | null;
export type ChannelTarget = {
    apiUrl: string;
    token: string;
};
export type ChannelSocket = Pick<WebSocket<Buffer>, 'on' | 'send' | 'close' | 'terminate'>;
export type ChannelSubscriber = {
    onMessage: (message: JsonValue) => void;
    onOpen?: () => void;
};
export declare const createAccountChannels: ({ openSocket, logger }: {
    openSocket: (url: string, protocols: string[]) => ChannelSocket;
    logger?: Pick<Console, 'warn'>;
}) => {
    subscribe(target: ChannelTarget, subscriber: ChannelSubscriber): () => void;
    stop(): void;
};
export type AccountChannels = ReturnType<typeof createAccountChannels>;
export {};
