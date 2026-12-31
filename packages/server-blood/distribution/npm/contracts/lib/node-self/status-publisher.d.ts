import type { NodeStatus } from './status.js';
export declare const NODE_STATUS_EVENT = "openchamber:node.status";
export declare const STATUS_PUBLISH_INTERVAL_MS = 2000;
export declare function createNodeStatusPublisher({ readStatus, publish, now, setTimer, clearTimer, logger }: {
    readStatus: () => Promise<NodeStatus>;
    publish: (event: {
        type: typeof NODE_STATUS_EVENT;
        properties: NodeStatus;
    }) => void;
    now?: () => number;
    setTimer?: (callback: () => void, milliseconds: number) => ReturnType<typeof setTimeout>;
    clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
    logger?: {
        warn?: (message: string) => void;
    };
}): {
    notify: () => void;
    close(): void;
};
