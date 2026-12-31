import type { IndexedSession } from '../session-index/index.js';
import type { MachineAgentPort } from '../workflows/machine-agents.js';
import type { createSessionKnowledgeRuntime } from './runtime.js';
type Recipient = {
    owner: string;
    sessionId: string;
};
export declare function createTeamRules({ readTeamRules, local, remote, machines, syncTeam, }: {
    readTeamRules: (owner: string) => Promise<string | null>;
    local: (owner: string) => Iterable<IndexedSession>;
    remote: (owner: string) => Promise<Array<Recipient & {
        nodeId: string;
    }>>;
    machines: () => MachineAgentPort | null;
    syncTeam: ReturnType<typeof createSessionKnowledgeRuntime>['syncTeam'];
}): (owner: string, reconnect?: string) => Promise<void>;
export {};
