import type { SyntheticMessage } from '../workflows/contracts.js';
import type { MachineAgentPort } from '../workflows/machine-agents.js';
import type { JsonValue } from '../shared/json-values.js';
import type { Pool } from './contracts.js';
import type { latest, page } from './knowledge.js';
import type { messagePage, sendMessage } from './messaging.js';
import type { projection } from './queue.js';
import type { taskResults } from './results.js';
import type { AcceptedPoolStatus, poolStatus } from './status.js';
import type { createPoolStore, PoolPlan } from './store.js';
import type { unitStatus } from './unit-result.js';
export type CoordinatorPort = MachineAgentPort & {
    requireCoordinator?: (node: string) => Promise<void>;
};
type Store = ReturnType<typeof createPoolStore>;
interface Options {
    store: Pick<Store, 'get' | 'latest' | 'owned' | 'page' | 'plans' | 'transaction'> & Partial<Pick<Store, 'publishTeam'>>;
    wake: () => void;
    status: (pool: Pool, plans: PoolPlan[]) => AcceptedPoolStatus;
    changed: (owner: string, summary: ReturnType<typeof projection>) => void;
    postSynthetic: (session: string, body: SyntheticMessage) => Promise<void>;
    machines: () => CoordinatorPort | null;
    enabled: () => Promise<boolean>;
}
export interface Remote {
    nodeId: string;
    key: string;
    fence: string;
}
type Status = ReturnType<typeof poolStatus>;
type Results = ReturnType<typeof taskResults>;
type Message = ReturnType<typeof sendMessage>;
type Extras = {
    peerMessages?: Message[];
    result?: Pool['result'] | null;
};
export type SquadView = Omit<Status, 'tasks'> & Partial<Omit<Results, 'tasks'>> & Extras & {
    tasks: (Status['tasks'][number] | Results['tasks'][number])[];
    roles?: Pick<Pool['roles'][number], 'name' | 'worker' | 'model' | 'limit'>[];
    approvedModels?: string[];
    knowledge?: ReturnType<typeof latest>;
};
export type SquadAssignment = {
    squadId: string;
    title: string | undefined;
    batch: number;
    outcome: string;
    authority: string | undefined;
    result: NonNullable<Pool['result']> | null;
};
export type SquadAccess = SquadView | SquadAssignment | (ReturnType<typeof unitStatus> & Extras) | ReturnType<typeof messagePage> |
    Message | ReturnType<typeof page> | { recorded: true } | string;
export declare function createWorkerAccess({ store, wake, status, changed, postSynthetic, machines, enabled }: Options): {
    workerAction: (session: string, id: string, action: string, raw: JsonValue, remote?: Remote, poolFence?: string) => SquadAccess | Promise<SquadAccess>;
    flush: (pool: Pool) => void;
    shutdown: () => void;
};
export {};
