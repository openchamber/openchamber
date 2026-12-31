import { type ChannelMessage } from '../../vendor/account-core/index.js';
export type SyncChannelOptions = {
    url: string;
    token: () => Promise<string>;
    onMessage: (message: ChannelMessage) => void;
    onOpen?: () => void;
};
export declare const createSyncChannel: (options: SyncChannelOptions) => {
    start(): void;
    stop(): void;
};
