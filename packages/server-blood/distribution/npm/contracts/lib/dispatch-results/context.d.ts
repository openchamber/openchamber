import type { OpenCode } from '@opencode/client';
import { z } from 'zod';
type Client = Pick<ReturnType<typeof OpenCode.make>, 'message' | 'model'>;
type ContextRecord = {
    type?: unknown;
    status?: unknown;
    error?: unknown;
    tokens?: unknown;
    model?: unknown;
};
export declare const compacted: (row: ContextRecord) => boolean;
export declare const contextLine: z.ZodCatch<z.ZodOptional<z.ZodString>>;
export declare function contextReading(history: readonly ContextRecord[]): {
    used: number;
    model: {
        providerID: string;
        id: string;
    } | undefined;
} | undefined;
export declare function formatContext(used: number, limit?: number, compactions?: number): string;
export declare function reportContext(client: Client | undefined, sessionID: string, records: unknown[], idleId: string, pageLimit: number): Promise<string | undefined>;
export {};
