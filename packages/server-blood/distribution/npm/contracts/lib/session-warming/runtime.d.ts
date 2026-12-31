import { z } from 'zod';
import type { OpenCodeConfigLayer } from '../opencode/config-files.js';
import type { TranslatedEvent } from '../event-stream/translate-v2.js';
import type { SessionWarmingSnapshot } from './contracts.js';
export interface SessionWarmingRuntimeOptions {
    dataDir: string;
    buildOpenCodeUrl: (route: string, directory: string) => string | URL;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    broadcast?: (event: {
        type: 'openchamber:session-warming';
        properties: SessionWarmingSnapshot;
    }) => void;
    fetchImpl?: typeof fetch;
    readConfigFiles?: (directory: string) => OpenCodeConfigLayer[];
}
export declare const WARMING_INTERVAL_MS: number;
export declare const DEFAULT_WARMING_MINUTES = 60;
export declare const sessionIdSchema: z.ZodString;
export declare const warmingMinutesSchema: z.ZodNumber;
type OpenCodeReader = Pick<SessionWarmingRuntimeOptions, 'buildOpenCodeUrl' | 'getOpenCodeAuthHeaders'> & {
    fetchImpl: typeof fetch;
    readConfigFiles?: ((directory: string) => OpenCodeConfigLayer[]) | undefined;
};
export declare const readSessionModel: ({ readConfigFiles, ...reader }: OpenCodeReader, sessionId: string, directory: string) => Promise<{
    id: string;
    providerID: string;
    family: string | null;
    modelID: string | null;
    cacheLifetimeMs: number | null;
    window: number | null;
} | null>;
export declare const createSessionWarmingRuntime: ({ dataDir, buildOpenCodeUrl, getOpenCodeAuthHeaders, broadcast, fetchImpl, readConfigFiles, }: SessionWarmingRuntimeOptions) => {
    start: () => void;
    processPayload: (payload: TranslatedEvent) => void;
    snapshot: () => SessionWarmingSnapshot;
    setEnabled: (next: boolean) => SessionWarmingSnapshot;
    setMinutes: (next: number) => SessionWarmingSnapshot;
    setSessionWarm: (sessionId: string, directory: string, warm: boolean) => SessionWarmingSnapshot | {
        error: string;
    };
    isSessionWarm: (sessionId: string, cacheLifetimeMs: number) => boolean;
    stop: () => Promise<void>;
};
export {};
