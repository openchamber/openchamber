import type { GlobalMessageStreamHub } from '../event-stream/global-hub.js';
import type { Probe } from '../watch/provider.js';
import type { Attempt, Pool, Report } from './contracts.js';
export type PoolEvents = Pick<GlobalMessageStreamHub, 'subscribeEvent'>;
interface Options {
    events: PoolEvents | undefined;
    update: (id: string, change: (pool: Pool) => boolean) => boolean;
    wake: () => void;
    runsCommand?: ((sessionId: string) => Promise<boolean>) | undefined;
    unanswered?: ((sessionId: string) => Promise<Probe>) | undefined;
    interrupt?: ((directory: string, sessionId: string) => Promise<void>) | undefined;
}
export declare function recordReport(attempt: Attempt, report: Report): void;
export declare function createSupervision({ events, update, wake, runsCommand, unanswered, interrupt }: Options): {
    watch: (poolId: string, attempt: Attempt) => void;
    reported: (fence: string) => void;
    stop: (fence: string) => void;
    checkpoint: (pool: Pool) => void;
    discardStale: (pool: Pool) => boolean;
    shutdown(): void;
};
export {};
