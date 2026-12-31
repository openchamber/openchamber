import type { OpenCode } from '@opencode/client';
export interface HistoryEntry {
    role: 'user' | 'assistant';
    text: string;
}
export interface LastAnswer {
    providerID: string;
    modelID: string;
    completed: number;
}
export interface RoutingHistory {
    history: HistoryEntry[];
    lastAnswer: LastAnswer | null;
}
interface HistoryTurn {
    user?: {
        text: string;
    } | null;
    assistant?: {
        text: string;
    } | null;
}
type Client = ReturnType<typeof OpenCode.make>;
export interface RoutingHistoryOptions {
    readPage: (options: {
        limit: number;
        cursor: string | undefined;
    }) => ReturnType<Client['message']['list']>;
    signal: AbortSignal;
}
export declare const excerptHead: (text: string, limit: number) => string;
export declare const excerptHeadTail: (text: string, head: number, tail: number) => string;
export declare const turnsToHistory: (turns: HistoryTurn[], limits?: {
    turns: number;
    user: number;
    answerHead: number;
    answerTail: number;
}) => HistoryEntry[];
export declare const loadRoutingHistory: ({ readPage, signal }: RoutingHistoryOptions) => Promise<RoutingHistory>;
export {};
