import type { JsonValue } from '../shared/json-values.js';
import type { DeliveredTurn, SyntheticMessage, WorkflowAgentSessions } from '../workflows/contracts.js';
import type { captureArtifacts } from './artifacts.js';
import type { shown } from './names.js';
import type { projection } from './queue.js';
import type { SquadNote } from '../watch/contracts.js';
import type { WorkSnapshot } from '../watch/attention.js';
import type { Probe } from '../watch/provider.js';
import type { Squad } from '../work-board/squad-items.js';
import type { poolStatus, UsageOf } from './status.js';
import type { createPoolStore } from './store.js';
import type { PoolEvents } from './supervision.js';
import type { CoordinatorPort, Remote as Claim, SquadAccess } from './worker-access.js';
interface Options {
    ownerBusy?: ((owner: string) => Promise<boolean>) | undefined;
    unanswered?: ((session: string) => Promise<Probe>) | undefined;
    team?: {
        readTeamRules: (owner: string) => Promise<string | null>;
        syncTeam: ReturnType<typeof import('../session-knowledge/runtime.js').createSessionKnowledgeRuntime>['syncTeam'];
    } | undefined;
    dataDir: string;
    local: WorkflowAgentSessions;
    machines: () => CoordinatorPort | null;
    postSynthetic: (session: string, body: SyntheticMessage) => Promise<void>;
    collect?: ((owner: string, note: SquadNote) => Promise<boolean>) | undefined;
    enabled: () => Promise<boolean>;
    changed: (owner: string, pool: ReturnType<typeof projection>) => void;
    ownerDirectory: (session: string) => Promise<string>;
    usageOf?: UsageOf | undefined;
    events?: PoolEvents | undefined;
}
type Remote = Claim & {
    captured?: ReturnType<typeof captureArtifacts> | undefined;
    reportId?: string | undefined;
};
type Store = ReturnType<typeof createPoolStore>;
type Summary = ReturnType<typeof projection>;
type Shown<T extends { poolId: string }> = ReturnType<typeof shown<T>>;
export type SquadAnswer = SquadAccess | { accepted: boolean } | Shown<Summary> | Shown<ReturnType<Store['owned']>[number]>[];
export type SquadInput = {
    squad?: unknown;
    squadId?: unknown;
    poolFence?: unknown;
    poolReportId?: unknown;
};
export declare function createPoolRuntime(options: Options): {
    list: Store['owned'];
    work: (owner: string, requested: string[]) => WorkSnapshot;
    openStatuses: (owner: string) => ReturnType<typeof poolStatus>[];
    squads: (owner: string, id?: string) => {
        squads: Squad[];
        unread: string[];
        followUps: Set<string>;
        closedTasks: number;
    };
    executeAction: (action: string, input: SquadInput, owner?: string | null, bindWake?: (id: string) => void) => Promise<SquadAnswer>;
    receiveAgentTurn: (turn: DeliveredTurn) => Promise<boolean>;
    wake: () => void;
    shutdown: () => void;
    nodes: () => string[];
    workerAction: (session: string, id: string, action: string, raw: JsonValue, remote?: Remote, poolFence?: string, poolReportId?: string) =>
        SquadAccess | { accepted: boolean } | Promise<SquadAccess>;
    executing: (poolId: string) => {
        sessionId: string | undefined;
        machine: {
            nodeId: string;
            name: string;
            directory: string;
        } | undefined;
    }[];
    recordOutput: (id: string, session: string, jobId: string, at: number, remote?: Remote) => void;
    observeRemote: (id: string, session: string, next: 'active' | 'idle' | 'job', remote: Remote) => void;
    coordinating: (id: string, session: string) => boolean | null | undefined;
    details: Store['details'];
};
export {};
