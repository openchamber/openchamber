import { z } from 'zod';
import type { WorkBoard } from './board.js';
import type { Squad } from './squad-items.js';
export declare const SECTIONS: readonly ['stuck', 'agents', 'finished'];
declare const viewInput: z.ZodObject<{
    sessionId: z.ZodString;
    lists: z.ZodOptional<z.ZodObject<{
        stuck: z.ZodOptional<z.ZodNumber>;
        agents: z.ZodOptional<z.ZodNumber>;
        finished: z.ZodOptional<z.ZodNumber>;
        runs: z.ZodOptional<z.ZodNumber>;
        waiting: z.ZodOptional<z.ZodArray<z.ZodString>>;
    }, z.core.$strip>>;
}, z.core.$strip>;
interface Options {
    board: Pick<WorkBoard, 'items'>;
    readSquad: (owner: string, poolId: string) => Squad[];
    readNodes: (owner: string) => ReadonlyMap<string, string>;
    isHeld: (key: string) => boolean;
    createError: (message: string, status: number) => Error;
}
export declare const createUserBoard: ({ board, readSquad, readNodes, isHeld, createError }: Options) => (owner: string, given: Parameters<typeof viewInput.safeParse>[0]) => Promise<{
    at: number;
    asks: {
        sessionId: string;
        title: string;
        nodeId: string | null;
    }[];
    stuckTasks: Record<string, number>;
    waitingTasks: {
        poolId: string;
        sessionId: string;
        running: boolean;
    }[];
    squadTokens: Record<string, number>;
    sections: {
        stuck: {
            total: number;
            more: boolean;
            items: {
                id: string;
                kind: "run" | "session" | "task";
                title: string;
                state: "dropped" | "landed" | "needs decision" | "planned" | "ready" | "stopped" | "submitted" | "working";
                since: number | null;
                cause: import("./contracts.js").Cause | null;
                sessionId: string | null;
                nodeId: string | null;
                task: {
                    poolId: string;
                    key: string;
                } | null;
            }[];
        };
        agents: {
            total: number;
            more: boolean;
            items: {
                id: string;
                kind: "run" | "session" | "task";
                title: string;
                state: "dropped" | "landed" | "needs decision" | "planned" | "ready" | "stopped" | "submitted" | "working";
                since: number | null;
                cause: import("./contracts.js").Cause | null;
                sessionId: string | null;
                nodeId: string | null;
                task: {
                    poolId: string;
                    key: string;
                } | null;
            }[];
        };
        finished: {
            total: number;
            more: boolean;
            items: {
                id: string;
                kind: "run" | "session" | "task";
                title: string;
                state: "dropped" | "landed" | "needs decision" | "planned" | "ready" | "stopped" | "submitted" | "working";
                since: number | null;
                cause: import("./contracts.js").Cause | null;
                sessionId: string | null;
                nodeId: string | null;
                task: {
                    poolId: string;
                    key: string;
                } | null;
            }[];
        };
        runs?: {
            total: number;
            more: boolean;
            items: {
                id: string;
                kind: "run" | "session" | "task";
                title: string;
                state: "dropped" | "landed" | "needs decision" | "planned" | "ready" | "stopped" | "submitted" | "working";
                since: number | null;
                cause: import("./contracts.js").Cause | null;
                sessionId: string | null;
                nodeId: string | null;
                task: {
                    poolId: string;
                    key: string;
                } | null;
            }[];
        } | undefined;
    };
    sessionId: string;
    complete: boolean;
    unread: string[];
    spend: import("./contracts.js").Spend;
    asking: number;
}>;
export type UserBoard = ReturnType<typeof createUserBoard>;
export {};
