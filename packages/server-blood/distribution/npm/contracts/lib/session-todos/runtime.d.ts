import { z } from 'zod';
import type { createGlobalMessageStreamHub } from '../event-stream/global-hub.js';
import type { JsonValue } from '../event-stream/contracts.js';
export declare const sessionIdSchema: z.ZodString;
declare const todoSchema: z.ZodObject<{
    content: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
    status: z.ZodCatch<z.ZodEnum<{
        cancelled: "cancelled";
        completed: "completed";
        in_progress: "in_progress";
        pending: "pending";
    }>>;
}, z.core.$strip>;
export type SessionTodo = z.infer<typeof todoSchema>;
export interface SessionTodosEvent {
    type: 'openchamber:session-todos';
    properties: {
        revision: number;
        sessionId: string | null;
        directory: string | null;
        todos: SessionTodo[] | null;
    };
}
export type SessionTodosResult = {
    revision: number;
    state: 'off';
} | {
    revision: number;
    state: 'ready';
    todos: SessionTodo[];
};
export interface SessionTodosOptions {
    dataDir: string;
    buildOpenCodeUrl: (route: string, directory: string) => string;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    globalEventHub: Pick<ReturnType<typeof createGlobalMessageStreamHub>, 'subscribeEvent' | 'subscribeStatus'>;
    getFlagOverrides: () => string | undefined;
    isSpaceDirectory: (directory: string) => boolean;
    broadcast?: (event: SessionTodosEvent) => void;
    fetchImpl?: typeof fetch;
}
declare const configEntriesSchema: z.ZodArray<z.ZodUnknown>;
export declare const flagFromOverrides: (overrides: string | undefined) => boolean | undefined;
export declare const flagFromConfig: (entries: z.infer<typeof configEntriesSchema>) => boolean | undefined;
export declare const flagOnByDefault: (version: string) => boolean;
export declare const createSessionTodosRuntime: ({ dataDir, buildOpenCodeUrl, getOpenCodeAuthHeaders, globalEventHub, getFlagOverrides, isSpaceDirectory, broadcast, fetchImpl, }: SessionTodosOptions) => {
    start: () => Promise<void>;
    stop: () => Promise<void>;
    read: (sessionId: string, directory: string) => Promise<SessionTodosResult>;
    processPayload: (payload: JsonValue | undefined) => void;
    onConnected: () => void;
};
export {};
