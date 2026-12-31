import type { JsonValue } from '../event-stream/contracts.js';
import { type NodeSessions } from './sessions.js';
export declare const WAITS_UPDATED = "openchamber:extension-waits.updated";
type Index = NodeSessions['index'];
export declare const adaptWaitSnapshot: (nodeId: string, index: Index) => (payload: JsonValue) => JsonValue;
export declare const nodeWaitUpdate: (nodeId: string, index: Index, payload: JsonValue) => {
    type: string;
    properties: {
        revision: number;
        nodeId: string;
        sessionID: string;
        waits: {
            sessionID: string;
            waitId: string;
            source: string;
            extension: string;
            title: string;
            label: string | null;
            args?: Record<string, string | number | boolean> | undefined;
            startedAt: number;
            status: "waiting" | "waking";
            runCount?: number | undefined;
            lastRunAt?: number | undefined;
            directory: string | null;
        }[];
    };
} | null;
export {};
