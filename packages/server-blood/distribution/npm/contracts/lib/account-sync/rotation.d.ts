import { type CutoverBuilder, type Compression } from '../../vendor/account-core/index.js';
import type { SyncTransport } from './contracts.js';
export declare const createCutoverBuilder: ({ transport, compression, now }: {
    transport: SyncTransport;
    compression: Compression;
    now?: () => number;
}) => CutoverBuilder;
