import { type SyncTransport } from './contracts.js';
export type HttpSyncTransportOptions = {
    baseUrl: string;
    token: () => Promise<string>;
    keyspace?: string | undefined;
    fetchImpl?: typeof fetch | undefined;
};
export declare const createHttpSyncTransport: (options: HttpSyncTransportOptions) => SyncTransport;
