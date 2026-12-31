import type { NodeLiveStatus, NodeProjectEntry, NodeReach } from './host.js';
import type { NodeRecord, NodeRoute } from './registry.js';
import type { Resources, headroom } from '../node-self/resources.js';
type AutoCandidate = {
    kind: 'local';
    free: number;
} | {
    kind: 'node';
    node: NodeRecord;
    free: number;
    route: NodeRoute['kind'];
};
export interface PassedOver {
    name: string;
    reason: string;
}
export interface AutoLive {
    reach: NodeReach;
    route: NodeRoute['kind'] | null;
    status: (NodeLiveStatus & { running?: number; resources?: Resources }) | null;
    projects: NodeProjectEntry[] | null;
    checkedAt: number | null;
}
export interface AutoSources {
    nodes: () => Promise<NodeRecord[]>;
    liveOf: (nodeId: string) => AutoLive;
    askStatus: (nodeId: string, timeoutMs: number) => Promise<NodeLiveStatus | null>;
    local: () => Promise<{
        included: boolean;
        free: number;
        total: number;
        models: string[] | null;
    }>;
    satelliteStateOf?: (nodeId: string, identity: string) => string | null;
    agentsOf?: () => Promise<string | null>;
    now?: () => number;
}
export declare const refusesAgentsOf: (status: NodeLiveStatus | null, hub: string | null | undefined) => boolean;
type DraftSources = Omit<AutoSources, 'askStatus' | 'local'> & {
    local(confirm?: boolean): Promise<{ included: boolean; unavailableReason?: string; running: number; resources?: Resources | undefined; models: string[] | null }>;
};
type DraftQuery = { identity: string | null; model: string | null; localName: string };
type Confirmation = { id: string; directory: string; read(node: NodeRecord): Promise<AutoLive | null> };
type Choice = { running: number; health: ReturnType<typeof headroom> } & ({ kind: 'local' } |
    { kind: 'node'; node: NodeRecord; route: NodeRoute['kind']; folder: string; stale: boolean });
type Reason = 'pressure' | 'only' | 'unknown' | 'fewer' | 'headroom' | null;
export declare function draftChoice(sources: DraftSources, project: string, query: DraftQuery, confirm?: Confirmation): Promise<
    { target: null; passed: PassedOver[] } | { target: { kind: 'local' } | { kind: 'node'; nodeId: string; name: string };
      directory: string; reason: Reason; passed: PassedOver[] }>;
export declare function autoCandidates(sources: DraftSources, query: DraftQuery, confirm?: Confirmation): Promise<{
    candidates: Choice[]; passed: PassedOver[]; reason: Reason;
}>;
export declare function autoCandidates(sources: AutoSources, { identity, model, localName, caller, requiredCapability }: {
    identity: string | null;
    model: string | null;
    localName: string;
    caller: 'agent' | 'person';
    requiredCapability?: string | undefined;
}): Promise<{
    candidates: AutoCandidate[];
    passed: PassedOver[];
}>;
export declare const passedOverText: (passed: readonly PassedOver[]) => string;
export {};
