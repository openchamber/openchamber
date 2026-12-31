import type { SyncAdapter, SyncTransport } from './contracts.js';
import type { ObjectCodec } from './object-codec.js';
export declare const writeRetired: ({ adapter, codec, transport, deviceId, incarnation, generation, retired, now }: {
    adapter: SyncAdapter;
    codec: ObjectCodec;
    transport: SyncTransport;
    deviceId: string;
    incarnation: string;
    generation: () => number;
    retired: boolean;
    now: () => number;
}) => Promise<number>;
