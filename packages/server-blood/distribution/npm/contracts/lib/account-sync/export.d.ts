import { type Compression } from '../../vendor/account-core/index.js';
import type { KeyAccess, SyncTransport } from './contracts.js';
export type ExportFile = {
    path: string;
    body: Uint8Array;
};
export type ExportReport = {
    exportedAt: number;
    keyspace: string;
    generation: number;
    complete: boolean;
    namespaces: {
        namespace: string;
        items: number;
        left: 'secrets' | null;
        rejected: number;
    }[];
};
export declare const exportAccount: ({ keys, transport, compression, includeSecrets, now }: {
    keys: KeyAccess;
    transport: SyncTransport;
    compression: Compression;
    includeSecrets: boolean;
    now?: () => number;
}) => Promise<{
    files: ExportFile[];
    report: ExportReport;
}>;
export declare const exportArchive: (files: ExportFile[], report: ExportReport, folder: string) => Uint8Array;
