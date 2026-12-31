import type { OutboxEntry } from '../node-self/outbox.js';
import type { JsonValue } from '../event-stream/contracts.js';
import type { Delegations } from './delegations.js';
import type { NodeReach } from './host.js';
import type { NodeRecord } from './registry.js';
export type Delivery = 'delivered' | 'parent-gone' | 'skipped';
interface OutboxReaderHost {
    known(): Promise<NodeRecord[]>;
    reachOf(nodeId: string): NodeReach | null;
    want(nodeId: string): void;
}
export declare function createOutboxReader({ host, delegations, pendingWorkflowNodes, callJson, deliver, intervalMs, logger, setTimer, clearTimer }: {
    host: OutboxReaderHost;
    pendingWorkflowNodes?: (() => Promise<Set<string>>) | undefined;
    delegations: Pick<Delegations, 'openFor' | 'close' | 'load'>;
    callJson: (nodeId: string, request: {
        method: string;
        path: string;
        body?: {
            ids: string[];
        };
        timeoutMs: number;
    }) => Promise<JsonValue | null>;
    deliver: (entry: OutboxEntry, node: NodeRecord) => Promise<Delivery>;
    intervalMs?: number;
    logger?: {
        warn?: (message: string) => void;
    };
    setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setInterval>;
    clearTimer?: (timer: ReturnType<typeof setInterval>) => void;
}): {
    drain: (nodeId: string) => Promise<void>;
    sweep: () => Promise<void>;
    close(): void;
};
export {};
