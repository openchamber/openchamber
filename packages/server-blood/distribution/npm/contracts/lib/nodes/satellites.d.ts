import { z } from 'zod';
import type { RepositoryRemote } from '../projects/repository-identity.js';
import type { JsonValue } from '../event-stream/contracts.js';
import type { NodeRecord } from './registry.js';
import { type PrepareMachineFileSeal } from './file-sealing.js';
export declare const satelliteBindingSchema: z.ZodObject<{
    identity: z.ZodString;
    cloneUrl: z.ZodString;
    files: z.ZodArray<z.ZodString>;
    sourceDirectory: z.ZodString;
    sourcePrefix: z.ZodString;
    removing: z.ZodOptional<z.ZodLiteral<true>>;
}, z.core.$strip>;
export type SatelliteBinding = z.infer<typeof satelliteBindingSchema>;
export declare const satelliteStatusSchema: z.ZodObject<{
    identity: z.ZodString;
    directory: z.ZodNullable<z.ZodString>;
    state: z.ZodEnum<{
        cloning: "cloning";
        failed: "failed";
        needs_sign_in: "needs_sign_in";
        ready: "ready";
    }>;
    fetchedAt: z.ZodNullable<z.ZodString>;
    error: z.ZodCatch<z.ZodOptional<z.ZodNullable<z.ZodString>>>;
    prefix: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export type SatelliteStatusEntry = z.infer<typeof satelliteStatusSchema>;
type RefusedFile = {
    path: string;
    reason: string;
    code?: 'insecure_route';
};
type FileDelivery = {
    state: 'pending';
    refused?: never;
    kept?: never;
} | {
    state: 'delivered';
    refused?: never;
    kept: string[];
} | {
    state: 'refused';
    refused: RefusedFile[];
    kept?: never;
};
export type SatelliteView = Pick<SatelliteBinding, 'identity' | 'files'> & {
    state: SatelliteStatusEntry['state'] | 'unknown' | 'sending_files' | 'files_refused' | 'removing';
    directory: string | null;
    fetchedAt: string | null;
    error: string | null;
    refusedFiles: RefusedFile[];
    keptFiles: string[];
};
export declare class SatelliteError extends Error {
    readonly code: string;
    readonly statusCode: number;
    constructor(code: string, message: string, statusCode?: number);
}
export declare const bindingsOf: (node: Pick<NodeRecord, 'satellite'>) => SatelliteBinding[];
export declare const cloneUrlOf: (remotes: readonly RepositoryRemote[]) => {
    cloneUrl: string;
    identity: string;
} | null;
export declare const satelliteViewsOf: (bindings: readonly SatelliteBinding[], reported: readonly SatelliteStatusEntry[] | null | undefined, delivered?: (binding: SatelliteBinding, status: SatelliteStatusEntry) => FileDelivery | undefined) => SatelliteView[];
export interface SatelliteSources {
    known: () => Promise<NodeRecord[]>;
    update: (nodeId: string, change: (node: NodeRecord) => NodeRecord) => Promise<NodeRecord | null>;
    reported: (nodeId: string) => SatelliteStatusEntry[] | null;
    prepareMachineFileSeal: PrepareMachineFileSeal;
    callJson: (nodeId: string, request: {
        method: string;
        path: string;
        body?: object;
        timeoutMs: number;
    }) => Promise<JsonValue | null>;
    readRemotes: (directory: string) => Promise<RepositoryRemote[]>;
    readPrefix: (directory: string) => Promise<string | null>;
    sourceDirectory: (directory: string) => Promise<string | null>;
    isIgnored: (root: string, relative: string) => Promise<boolean>;
    readFile: (root: string, relative: string) => Promise<{
        content: Buffer;
        mode: number;
    } | null>;
    isFilesBlocked: () => boolean;
    isBlocked: () => boolean;
    filesBlockedMessage: string;
    logger?: Pick<Console, 'warn'>;
}
export declare function createSatelliteBindings(sources: SatelliteSources): {
    bind: (nodeId: string, { directory, files }: {
        directory: string;
        files: string[];
    }) => Promise<SatelliteView[]>;
    unbind: (nodeId: string, identity: string) => Promise<SatelliteView[]>;
    reconcile: (nodeId: string, force?: boolean, reported?: {
        identity: string;
        directory: string | null;
        state: "cloning" | "failed" | "needs_sign_in" | "ready";
        fetchedAt: string | null;
        error?: string | null | undefined;
        prefix?: string | undefined;
    }[] | null) => Promise<{
        identity: string;
        directory: string | null;
        state: "cloning" | "failed" | "needs_sign_in" | "ready";
        fetchedAt: string | null;
        error?: string | null | undefined;
        prefix?: string | undefined;
    }[] | null>;
    start: () => Promise<void>;
    forget: (nodeId: string) => void;
    views: (node: NodeRecord, reported: SatelliteStatusEntry[] | null | undefined) => SatelliteView[];
    stateOf: (nodeId: string, identity: string) => "cloning" | "failed" | "files_refused" | "needs_sign_in" | "ready" | "removing" | "sending_files" | "unknown" | null;
};
export type SatelliteBindings = ReturnType<typeof createSatelliteBindings>;
export {};
