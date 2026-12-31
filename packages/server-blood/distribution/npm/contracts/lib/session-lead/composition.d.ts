import { createSessionLeadServer } from './server.js';
import { createManagedSessionKnowledgeRuntime } from '../session-knowledge/managed-runtime.js';
import { type SessionWarmingRuntimeOptions } from '../session-warming/runtime.js';
import type { createSessionIndexRuntime } from '../session-index/runtime.js';
import type { createDispatchResultsRuntime } from '../dispatch-results/runtime.js';
import type { createPoolServer } from '../pools/server.js';
import type { GlobalMessageStreamHub } from '../event-stream/global-hub.js';
import type { QuietCompaction } from '../event-stream/quiet-compaction.js';
import type { SessionMetadata, MetadataDecider } from '../openchamber-sessions/session-metadata-store.js';
type Knowledge = Parameters<typeof createManagedSessionKnowledgeRuntime>[0];
type Lead = Parameters<typeof createSessionLeadServer>[0];
type Index = ReturnType<typeof createSessionIndexRuntime>;
type Context = Pick<Knowledge, 'hasProjectActions' | 'isManagedOpenCode' | 'readExternalBridgeToken' | 'readSettings' | 'projectContextRuntime' | 'agentMemoryRuntime' | 'resolveProjectId' | 'isAgentMemoryEnabled' | 'isWorkflowToolEnabled' | 'hasMachinesForAgents' | 'openCodeSessionClient'>;
export type LeadPools = Pick<ReturnType<typeof createPoolServer>, 'list' | 'details' | 'executing' | 'openStatuses' | 'squads'>;
export type LeadResults = Pick<ReturnType<typeof createDispatchResultsRuntime>, 'load' | 'pending' | 'register'>;
interface Options extends Pick<Lead, 'dataDir' | 'readArchiveOverlay' | 'runInArchiveQueue' | 'readWorkflowSettings' | 'readInstanceSettings' | 'readOverviewLocale' | 'buildOpenCodeUrl' | 'getOpenCodeAuthHeaders' | 'resolveSessionDirectory' | 'executeControl' | 'readRuns' | 'readWatch' | 'pendingRequests' | 'hide' | 'notifyReply' | 'recoveredReply' | 'queuedMessages'> {
    pools: () => LeadPools;
    dispatchResults: () => LeadResults;
    context: Context;
    index: () => Index;
    quiet: QuietCompaction;
    broadcast: NonNullable<SessionWarmingRuntimeOptions['broadcast']> & NonNullable<Lead['broadcast']>;
    readStoredSessionMetadata: (id: string, options?: {
        directory: string;
    }) => Promise<SessionMetadata | undefined>;
    updateSessionMetadataWith: (id: string, decide: MetadataDecider, options: {
        directory: string;
    }) => Promise<{
        changed: boolean;
    }>;
    persistSessionMetadataPatch: (id: string, patch: SessionMetadata, options: {
        directory: string;
    }) => Promise<SessionMetadata>;
}
export declare const createSessionContext: ({ context, index, pools, dispatchResults, broadcast, readStoredSessionMetadata, updateSessionMetadataWith, persistSessionMetadataPatch, ...lead }: Options) => {
    guestInstructions: {
        set: (guestId: string, directory: string | null, text: string) => Promise<void>;
        remove: (guestId: string) => Promise<void>;
        forDirectory: (directory: string | null, guestIds: Set<string>) => Promise<{
            guestId: string;
            text: string;
        }[]>;
    };
    guestAgentContext: {
        instructionText: (directory: string | null) => Promise<string | null>;
        skillDirectories: () => Promise<string[]>;
        pluginDirectories: () => Promise<string[]>;
        pluginEntries: () => Promise<import("../opencode/managed-plugin-config.js").ManagedPluginEntry[]>;
    };
    sessionLead: {
        observeReview: (value: import("../shared/json-values.js").JsonValue) => void;
        alarmSources: {
            readTeam: (owner: string) => Promise<{
                at: number;
                complete: boolean;
                totals: {
                    members: number;
                    working: number;
                    waiting: number;
                    idle: number;
                    needsDecision: number;
                    blocked: number;
                    done: number;
                    failed: number;
                    unknown: number;
                    tokens: number | null;
                    cost: number | null;
                    missingTokens: number;
                    missingCost: number;
                    lead: {
                        tokens: number | null;
                        cost: number | null;
                    };
                };
                members: {
                    sessionId: string;
                    title: string | null;
                    machine: string | null;
                    model: string | null;
                    machineId?: string | undefined;
                    state: "blocked" | "done" | "failed" | "idle" | "needs-decision" | "unknown" | "waiting" | "working";
                    stateSince: number | null;
                    lastProgressAt: number | null;
                    providerStall?: { since: number; at: number; error?: string | undefined; continuation?: string | undefined } | undefined;
                    lastReport: {
                        state: string;
                        at: number;
                        summary: string;
                    } | null;
                    wait: {
                        for: string;
                        since: number;
                        ageMinutes: number;
                        firstEstimate: number | null;
                        estimate: number | null;
                        reports: number;
                        on: {
                            kind: "job" | "session" | "shell" | "subagent" | "wait" | "workflow";
                            id: string;
                            lastOutputAt?: number | undefined;
                            ended?: true | undefined;
                            label: string;
                        }[];
                        lastOutputAt: number | null;
                        running: string[];
                    } | {
                        for: null;
                        since: number | null;
                        ageMinutes: number | null;
                        firstEstimate: null;
                        estimate: null;
                        reports: null;
                        running: never[];
                        on: never[];
                        lastOutputAt: null;
                    } | undefined;
                    idle: boolean;
                    assignmentId: string | null;
                    assignedAt: number | null;
                    assignments: number;
                    trackId: string | null;
                    tokens: number | null;
                    cost: number | null;
                    subtree: {
                        agents: number;
                        active: number;
                        tokens: number | null;
                        cost: number | null;
                    };
                }[];
                squads: {
                    squadId: string;
                    goal: string;
                    state: "done" | "paused" | "running" | "stopped" | "stopping";
                    total: number;
                    done: number;
                    running: number;
                    blocked: number;
                    queued: number;
                    limit: number;
                    free: number;
                    claimable: number;
                    oldestQueuedAt: number | null;
                    tokens: number;
                    cost: number;
                    spendMissing: boolean;
                    waiting: {
                        key: string;
                        reasons: import("../pools/queue.js").Blocker[];
                    }[];
                    waitingOmitted: number;
                }[];
            }>;
            readSquads: (owner: string, id?: string) => {
                squads: import("../work-board/squad-items.js").Squad[];
                closedTasks: number;
                followUps: ReadonlySet<string>;
            };
        };
        observeDelegations: (read: import("../nodes/delegations.js").Delegations['team'], load?: import("../nodes/delegations.js").Delegations['load']) => void;
        readTeamRules: (owner: string) => Promise<string | null>;
        remoteRuleRecipients: (owner: string) => Promise<{
            nodeId: string;
            sessionId: string;
            owner: string;
        }[]>;
        isLead: (id: string) => Promise<boolean>;
        watchWork: (notify: NonNullable<((owner: string, started: boolean, ownResult?: boolean) => void) | undefined>) => void;
        teamWorking: (owner: string) => {
            busy: boolean;
            jobs: boolean;
        } | null;
        overviewChanged: (sessionId: string) => void | undefined;
        readRemoteTeam: (owner: string) => Promise<import("../dispatch-results/team-standing.js").AgentStanding[] | null>;
        inventoryChanged: (change?: import("../session-index/index.js").SessionIndexChange) => void;
        usageChanged: (entry: import("../session-index/index.js").IndexedSession) => void;
        job: (payload: Parameters<(value: import("../event-stream/contracts.js").JsonValue, node?: string) => void>[0], node?: string) => void;
        waitingPage: (change: Parameters<({ sessionId, callId, type }: import("../opencode/session-runtime.js").WaitingPageChange) => void>[0]) => void;
        workflow: (run: Parameters<(owner: string, run: ReturnType<typeof import("../workflows/runtime.js").summarizeRun>, identity?: {
            id: string;
        }) => void>[1], identity?: Parameters<(owner: string, run: ReturnType<typeof import("../workflows/runtime.js").summarizeRun>, identity?: {
            id: string;
        }) => void>[2]) => void;
        readBriefForEntry: (id: string) => Promise<string>;
        poolChanged: (owner: string, pool?: Parameters<(parent: string, delta?: Parameters<(owner: string, update?: import("./overview.js").LeadPool) => {
            pools: {
                poolId: string;
                goal: string;
                state: string;
                revision: number;
                closedAt?: number | undefined;
                total: number;
                done: number;
                running: number;
                blocked: number;
                queued?: number | undefined;
                issues?: number | undefined;
                updatedAt?: number | undefined;
                startedAt?: number | undefined;
                tokens?: number | undefined;
                title?: string | undefined;
                summary?: string | undefined;
                accepted?: number | undefined;
                outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                followUps?: {
                    key: string;
                    title?: string | undefined;
                    followUp: {
                        squadId: string;
                        key: string;
                        attempt: number;
                        findingId: string;
                    };
                }[] | undefined;
            }[];
            changed: boolean;
        }>[1]) => string | null>[1]) => void;
        recordReport: (owner: string, id: string, message: import("../dispatch-results/message.js").DispatchResultMessage) => void;
        onInbox: (value: Parameters<(value: import("../event-stream/contracts.js").JsonValue, node?: string) => void>[0], node?: string) => void;
        indexChanged: (id?: string, previousParent?: string | null) => void;
        observeRemote: (event: import("../event-stream/translate-v2.js").TranslatedEvent, id: string, parent: string | null) => void;
        remoteAncestor: (nodeId: string, sessionId: string, parent: string | null) => void;
        dropNode: (id: string) => void;
        connectedNode: (id: string) => void;
        remotePending: (id: string) => void;
        needsRemoteStatus: (node: string, id: string) => boolean;
        stop: () => void;
        actions: {
            execute: ((action: 'lead.wake', input: { item: string; wakeOnDone: boolean | { note?: string | undefined } }, contextSessionId: string | null, anchor: string | undefined, wakes: import('../work-board/wakes.js').Wakes) => Promise<{ item: string; wakeOnDone: boolean }>) & ((action: string, input: {
                wakeOnDone?: boolean | { note?: string | undefined };
                poolId?: unknown;
                selectedKey?: unknown;
                messageId?: unknown;
                before?: unknown;
                compact?: unknown;
                locale?: unknown;
                item?: unknown;
                lists?: unknown;
                judged?: unknown;
                topic?: unknown;
                decision?: unknown;
                supersedes?: unknown;
                directionId?: unknown;
                reply?: unknown;
                confirm?: unknown;
                tracks?: unknown;
                questions?: unknown;
                news?: unknown;
                suggestions?: unknown;
                leadId?: unknown;
                add?: unknown;
                at?: unknown;
                icon?: unknown;
                color?: unknown;
                remove?: unknown;
                text?: unknown;
                key?: unknown;
                reason?: unknown;
                sessionId?: unknown;
            }, contextSessionId: string | null, anchor?: string, wakes?: import('../work-board/wakes.js').Wakes) => Promise<{
                sessionId: string;
                saved: true;
                questions: string[];
                answeredRemoved?: string[];
                droppedFromSuggestions?: string[];
                note?: string;
            } | {
                directionId?: string | undefined;
                id: string;
                at: number;
                topic: string;
                decision: string;
                reason: string | null;
                authority: "lead" | "user";
                supersedes?: string | undefined;
                messageId?: string | undefined;
                questionRevision?: string | undefined;
                question?: string | undefined;
                note?: string | undefined;
            } | {
                id: string;
                name: string;
                mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
                base64: string;
            } | {
                sessionId: string;
                poolId: string;
                revision: number;
                messages: {
                    id: number;
                    at: number;
                    from: string;
                    to: {
                        agent: string;
                    } | {
                        task: string;
                    } | {
                        role: string;
                    } | {
                        group: string;
                    } | {
                        tasks: string[];
                    };
                    text: string;
                    recipients: string[];
                }[];
                messageCount?: undefined;
                tasks?: undefined;
                details?: undefined;
            } | {
                title: string | undefined;
                accepted: boolean | undefined;
                dependsOn: string[];
                verifies: string | undefined;
                followUp: {
                    squadId: string;
                    key: string;
                    attempt: number;
                    findingId: string;
                } | undefined;
                spent: {
                    tokens: number;
                    cost: number;
                    missing: boolean;
                } | undefined;
                worker: string | undefined;
                reworks: number | undefined;
                reason: string | undefined;
                dependencyConditions: Record<string, "accepted" | "pass" | "result"> | undefined;
                escalated: boolean | undefined;
                outcome: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                summary: string | undefined;
                intervals: {
                    requestedHelp?: true | undefined;
                    attempt: number;
                    worker?: string | undefined;
                    model: string;
                    startedAt?: number | undefined;
                    finishedAt?: number | undefined;
                    sessionId?: string | undefined;
                    machine?: string | undefined;
                    machineId?: string | undefined;
                    phase?: string | undefined;
                    reason?: string | undefined;
                    spent?: {
                        tokens: number;
                        cost: number;
                        missing: boolean;
                    } | undefined;
                    outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                    context?: string | undefined;
                }[] | undefined;
                key: string;
                brief: string;
                authority: string | undefined;
                acceptance: string | undefined;
                resources: string[];
                phases: {
                    name: string;
                    brief: string;
                    resources: string[];
                }[] | undefined;
                question: string | undefined;
                answer: string | undefined;
                decisions: {
                    at: number;
                    by: string;
                    reason: string;
                    attempt: number;
                    action: string;
                }[] | undefined;
                evidence: string[] | undefined;
                findings: {
                    id: string;
                    title: string;
                    detail: string;
                }[] | undefined;
                artifacts: {
                    kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
                    label: string;
                    pair?: string | undefined;
                    id: string;
                    name: string;
                    size: number;
                    mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
                }[] | undefined;
                updates: {
                    state: "done" | "failed" | "needs-decision" | "progress" | "waiting" | undefined;
                    summary: string;
                    evidence: string[];
                    outcome: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                    findings: {
                        id: string;
                        title: string;
                        detail: string;
                    }[] | undefined;
                    artifacts: {
                        kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
                        label: string;
                        pair?: string | undefined;
                        id: string;
                        name: string;
                        size: number;
                        mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
                    }[] | undefined;
                    waitingFor: string | undefined;
                    waitingOn: string[] | undefined;
                    minutes: number | undefined;
                    waitOver: boolean | undefined;
                }[] | undefined;
                history: {
                    requestedHelp?: true | undefined;
                    attempt: number;
                    worker?: string | undefined;
                    model: string;
                    startedAt?: number | undefined;
                    finishedAt?: number | undefined;
                    sessionId?: string | undefined;
                    machine?: string | undefined;
                    machineId?: string | undefined;
                    phase?: string | undefined;
                    reason?: string | undefined;
                    spent?: {
                        tokens: number;
                        cost: number;
                        missing: boolean;
                    } | undefined;
                    outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                    context?: string | undefined;
                    updates: {
                        state: "done" | "failed" | "needs-decision" | "progress" | "waiting" | undefined;
                        summary: string;
                        evidence: string[];
                        outcome: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                        findings: {
                            id: string;
                            title: string;
                            detail: string;
                        }[] | undefined;
                        artifacts: {
                            kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
                            label: string;
                            pair?: string | undefined;
                            id: string;
                            name: string;
                            size: number;
                            mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
                        }[] | undefined;
                        waitingFor: string | undefined;
                        waitingOn: string[] | undefined;
                        minutes: number | undefined;
                        waitOver: boolean | undefined;
                    }[] | undefined;
                    report: {
                        state: "done" | "failed" | "needs-decision" | "progress" | "waiting" | undefined;
                        summary: string;
                        evidence: string[];
                        outcome: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                        findings: {
                            id: string;
                            title: string;
                            detail: string;
                        }[] | undefined;
                        artifacts: {
                            kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
                            label: string;
                            pair?: string | undefined;
                            id: string;
                            name: string;
                            size: number;
                            mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
                        }[] | undefined;
                        waitingFor: string | undefined;
                        waitingOn: string[] | undefined;
                        minutes: number | undefined;
                        waitOver: boolean | undefined;
                    } | undefined;
                }[] | undefined;
                sessionId: string;
                poolId: string;
                revision: number;
            } | {
                messages?: undefined;
                sessionId: string;
                poolId: string;
                revision: number;
                messageCount: number | undefined;
                tasks: {
                    key: string;
                    role: string;
                    dependsOn: string[];
                    dependencyConditions?: Record<string, "accepted" | "pass" | "result"> | undefined;
                    title?: string | undefined;
                    worker?: string | undefined;
                    verifies?: string | undefined;
                    followUp?: {
                        squadId: string;
                        key: string;
                        attempt: number;
                        findingId: string;
                    } | undefined;
                    state: "blocked" | "cancelled" | "done" | "queued" | "running";
                    sessionId?: string | undefined;
                    model?: string | undefined;
                    attempts: number;
                    startedAt?: number | undefined;
                    finishedAt?: number | undefined;
                    spent?: {
                        tokens: number;
                        cost: number;
                        missing: boolean;
                    } | undefined;
                    accepted?: boolean | undefined;
                    outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                    reworks?: number | undefined;
                    escalated?: boolean | undefined;
                    reason?: string | undefined;
                    dependencies: string[];
                    intervals?: {
                        requestedHelp?: true | undefined;
                        attempt: number;
                        worker?: string | undefined;
                        model: string;
                        startedAt?: number | undefined;
                        finishedAt?: number | undefined;
                        sessionId?: string | undefined;
                        machine?: string | undefined;
                        machineId?: string | undefined;
                        phase?: string | undefined;
                        reason?: string | undefined;
                        spent?: {
                            tokens: number;
                            cost: number;
                            missing: boolean;
                        } | undefined;
                        outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                        context?: string | undefined;
                    }[] | undefined;
                    summary?: string | undefined;
                    brief: string;
                    question?: string | undefined;
                    waiting: string[];
                    machine?: string | undefined;
                    machineId?: string | undefined;
                }[];
                details: {
                    title: string | undefined;
                    accepted: boolean | undefined;
                    dependsOn: string[];
                    verifies: string | undefined;
                    followUp: {
                        squadId: string;
                        key: string;
                        attempt: number;
                        findingId: string;
                    } | undefined;
                    spent: {
                        tokens: number;
                        cost: number;
                        missing: boolean;
                    } | undefined;
                    worker: string | undefined;
                    reworks: number | undefined;
                    reason: string | undefined;
                    dependencyConditions: Record<string, "accepted" | "pass" | "result"> | undefined;
                    escalated: boolean | undefined;
                    outcome: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                    summary: string | undefined;
                    intervals: {
                        requestedHelp?: true | undefined;
                        attempt: number;
                        worker?: string | undefined;
                        model: string;
                        startedAt?: number | undefined;
                        finishedAt?: number | undefined;
                        sessionId?: string | undefined;
                        machine?: string | undefined;
                        machineId?: string | undefined;
                        phase?: string | undefined;
                        reason?: string | undefined;
                        spent?: {
                            tokens: number;
                            cost: number;
                            missing: boolean;
                        } | undefined;
                        outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                        context?: string | undefined;
                    }[] | undefined;
                    key: string;
                    brief: string;
                    authority: string | undefined;
                    acceptance: string | undefined;
                    resources: string[];
                    phases: {
                        name: string;
                        brief: string;
                        resources: string[];
                    }[] | undefined;
                    question: string | undefined;
                    answer: string | undefined;
                    decisions: {
                        at: number;
                        by: string;
                        reason: string;
                        attempt: number;
                        action: string;
                    }[] | undefined;
                    evidence: string[] | undefined;
                    findings: {
                        id: string;
                        title: string;
                        detail: string;
                    }[] | undefined;
                    artifacts: {
                        kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
                        label: string;
                        pair?: string | undefined;
                        id: string;
                        name: string;
                        size: number;
                        mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
                    }[] | undefined;
                    updates: {
                        state: "done" | "failed" | "needs-decision" | "progress" | "waiting" | undefined;
                        summary: string;
                        evidence: string[];
                        outcome: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                        findings: {
                            id: string;
                            title: string;
                            detail: string;
                        }[] | undefined;
                        artifacts: {
                            kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
                            label: string;
                            pair?: string | undefined;
                            id: string;
                            name: string;
                            size: number;
                            mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
                        }[] | undefined;
                        waitingFor: string | undefined;
                        waitingOn: string[] | undefined;
                        minutes: number | undefined;
                        waitOver: boolean | undefined;
                    }[] | undefined;
                    history: {
                        requestedHelp?: true | undefined;
                        attempt: number;
                        worker?: string | undefined;
                        model: string;
                        startedAt?: number | undefined;
                        finishedAt?: number | undefined;
                        sessionId?: string | undefined;
                        machine?: string | undefined;
                        machineId?: string | undefined;
                        phase?: string | undefined;
                        reason?: string | undefined;
                        spent?: {
                            tokens: number;
                            cost: number;
                            missing: boolean;
                        } | undefined;
                        outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                        context?: string | undefined;
                        updates: {
                            state: "done" | "failed" | "needs-decision" | "progress" | "waiting" | undefined;
                            summary: string;
                            evidence: string[];
                            outcome: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                            findings: {
                                id: string;
                                title: string;
                                detail: string;
                            }[] | undefined;
                            artifacts: {
                                kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
                                label: string;
                                pair?: string | undefined;
                                id: string;
                                name: string;
                                size: number;
                                mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
                            }[] | undefined;
                            waitingFor: string | undefined;
                            waitingOn: string[] | undefined;
                            minutes: number | undefined;
                            waitOver: boolean | undefined;
                        }[] | undefined;
                        report: {
                            state: "done" | "failed" | "needs-decision" | "progress" | "waiting" | undefined;
                            summary: string;
                            evidence: string[];
                            outcome: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
                            findings: {
                                id: string;
                                title: string;
                                detail: string;
                            }[] | undefined;
                            artifacts: {
                                kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
                                label: string;
                                pair?: string | undefined;
                                id: string;
                                name: string;
                                size: number;
                                mime: "application/octet-stream" | "image/jpeg" | "image/png" | "image/webp" | "text/plain";
                            }[] | undefined;
                            waitingFor: string | undefined;
                            waitingOn: string[] | undefined;
                            minutes: number | undefined;
                            waitOver: boolean | undefined;
                        } | undefined;
                    }[] | undefined;
                    sessionId: string;
                    poolId: string;
                    revision: number;
                } | undefined;
            } | {
                decisions: {
                    directionId?: string | undefined;
                    id: string;
                    at: number;
                    topic: string;
                    decision: string;
                    reason: string | null;
                    authority: "lead" | "user";
                    supersedes?: string | undefined;
                    messageId?: string | undefined;
                    questionRevision?: string | undefined;
                    question?: string | undefined;
                    note?: string | undefined;
                    sequence: number;
                    supersededBy: string | undefined;
                }[];
                nextBefore: number | null;
            } | {
                at: number;
                complete: boolean;
                totals: {
                    members: number;
                    working: number;
                    waiting: number;
                    idle: number;
                    needsDecision: number;
                    blocked: number;
                    done: number;
                    failed: number;
                    unknown: number;
                    tokens: number | null;
                    cost: number | null;
                    missingTokens: number;
                    missingCost: number;
                    lead: {
                        tokens: number | null;
                        cost: number | null;
                    };
                };
                members: {
                    sessionId: string;
                    title: string | null;
                    machine: string | null;
                    model: string | null;
                    machineId?: string | undefined;
                    state: "blocked" | "done" | "failed" | "idle" | "needs-decision" | "unknown" | "waiting" | "working";
                    stateSince: number | null;
                    lastProgressAt: number | null;
                    providerStall?: { since: number; at: number; error?: string | undefined; continuation?: string | undefined } | undefined;
                    lastReport: {
                        state: string;
                        at: number;
                        summary: string;
                    } | null;
                    wait: {
                        for: string;
                        since: number;
                        ageMinutes: number;
                        firstEstimate: number | null;
                        estimate: number | null;
                        reports: number;
                        on: {
                            kind: "job" | "session" | "shell" | "subagent" | "wait" | "workflow";
                            id: string;
                            lastOutputAt?: number | undefined;
                            ended?: true | undefined;
                            label: string;
                        }[];
                        lastOutputAt: number | null;
                        running: string[];
                    } | {
                        for: null;
                        since: number | null;
                        ageMinutes: number | null;
                        firstEstimate: null;
                        estimate: null;
                        reports: null;
                        running: never[];
                        on: never[];
                        lastOutputAt: null;
                    } | undefined;
                    idle: boolean;
                    assignmentId: string | null;
                    assignedAt: number | null;
                    assignments: number;
                    trackId: string | null;
                    tokens: number | null;
                    cost: number | null;
                    subtree: {
                        agents: number;
                        active: number;
                        tokens: number | null;
                        cost: number | null;
                    };
                }[];
                squads: {
                    squadId: string;
                    goal: string;
                    state: "done" | "paused" | "running" | "stopped" | "stopping";
                    total: number;
                    done: number;
                    running: number;
                    blocked: number;
                    queued: number;
                    limit: number;
                    free: number;
                    claimable: number;
                    oldestQueuedAt: number | null;
                    tokens: number;
                    cost: number;
                    spendMissing: boolean;
                    waiting: {
                        key: string;
                        reasons: import("../pools/queue.js").Blocker[];
                    }[];
                    waitingOmitted: number;
                }[];
            } | {
                item: string;
                board?: undefined;
            } | {
                item?: undefined;
                board: string;
            } | {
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
                            cause: import("../work-board/contracts.js").Cause | null;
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
                            cause: import("../work-board/contracts.js").Cause | null;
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
                            cause: import("../work-board/contracts.js").Cause | null;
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
                            cause: import("../work-board/contracts.js").Cause | null;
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
                spend: import("../work-board/contracts.js").Spend;
                asking: number;
            } | {
                direction: unknown;
            } | {
                sessionId: string;
                leadId: string;
            } | {
                length: number;
                limit: number;
                excess: number;
                warning?: string;
                sessionId: string;
                file: string;
                empty: boolean;
            } | {
                sessionId: string;
                note: string;
            } | {
                sessionId: string;
                empty: boolean;
                digest: {
                    questions: {
                        directionId?: string | undefined;
                        id: string;
                        title: string;
                        about: string;
                        question: string;
                        options: {
                            label: string;
                            effect?: string | undefined;
                        }[];
                        recommended?: string | undefined;
                        sessionId?: string | undefined;
                        at: number;
                    }[];
                    suggestions: string[];
                    updatedAt: number;
                } | null;
            } | {
                sessionId: string;
                confirmed: boolean;
                answered?: undefined;
            } | {
                confirmed?: undefined;
                sessionId: string;
                answered: string[];
            } | {
                sessionId: string;
                avatar: {
                    icon: string;
                    color: string | null;
                };
            } | {
                sessionId: string;
                review: {
                    at: number;
                    model: string;
                    variant: string | null;
                    recommendations: {
                        action: string;
                        reason: string;
                        check: string;
                        sources: ({
                            kind: "board" | "question" | "reply" | "squad";
                            text: string | undefined;
                            title?: undefined;
                            sessionId?: undefined;
                            nodeId?: undefined;
                        } | {
                            kind: string;
                            text: string;
                            title: string | undefined;
                            sessionId: string | undefined;
                            nodeId: string | undefined;
                        } | {
                            title?: undefined;
                            sessionId?: undefined;
                            nodeId?: undefined;
                            kind: string;
                            text: string;
                        } | {
                            title?: undefined;
                            sessionId?: undefined;
                            nodeId?: undefined;
                            text?: undefined;
                            kind: string;
                        })[];
                    }[];
                } | null;
                brief?: undefined;
            } | {
                review?: undefined;
                sessionId: string;
                brief: string | null;
            } | {
                published: boolean;
                instruction: string;
                messages?: undefined;
                pending?: undefined;
                messageId?: undefined;
            } | {
                pending: boolean;
                instruction: string;
                messages?: undefined;
                published?: undefined;
                messageId?: undefined;
            } | {
                published: boolean;
                messages: {
                    id: string;
                    text: string;
                }[];
                instruction: string;
                pending?: undefined;
                messageId?: undefined;
            } | {
                messages?: undefined;
                pending: boolean;
                messageId: string;
                instruction: string;
                published?: undefined;
            } | {
                messages?: undefined;
                pending?: undefined;
                instruction?: undefined;
                published: boolean;
                messageId: string;
            }>);
            assign: (owner: string, id: string, member: string, direction: string | null, sent: number) => void;
            eligible: (id: string) => boolean;
        };
        chatReplies: {
            publish: (owner: string, directory: string, mark: number, anchor: string, text?: string) => Promise<{
                published: boolean;
                instruction: string;
                messages?: undefined;
                pending?: undefined;
                messageId?: undefined;
            } | {
                pending: boolean;
                instruction: string;
                messages?: undefined;
                published?: undefined;
                messageId?: undefined;
            } | {
                published: boolean;
                messages: {
                    id: string;
                    text: string;
                }[];
                instruction: string;
                pending?: undefined;
                messageId?: undefined;
            } | {
                messages?: undefined;
                pending: boolean;
                messageId: string;
                instruction: string;
                published?: undefined;
            } | {
                messages?: undefined;
                pending?: undefined;
                instruction?: undefined;
                published: boolean;
                messageId: string;
            }>;
            get: (owner: string, id: string) => {
                agent: string;
                model: {
                    id: string;
                    providerID: string;
                    variant?: undefined;
                } | {
                    id: string;
                    providerID: string;
                    variant: string;
                };
                id: string;
                type: "assistant";
                finish: "stop";
                time: {
                    created: number;
                    completed: number;
                };
                content: [{
                    type: "text";
                    text: string;
                }];
            } | undefined;
            has: (owner: string) => boolean;
            page: (owner: string, payload: {
                data: unknown[];
            }, query: {
                order?: unknown;
                cursor?: unknown;
            }) => {
                data: unknown[];
            };
            replay: (owner: string, directory: string) => Promise<boolean>;
            deferIdle: (owner: string, resume: () => void) => boolean;
            cancelIdle: (owner: string) => boolean;
        };
        processPayload: (event: import("../event-stream/translate-v2.js").TranslatedEvent, directory: string) => void;
        onStreamStatus: (status: import("../event-stream/global-hub.js").GlobalStreamStatus) => void;
        pauseResume: () => void;
        startsWorkflowWithoutApproval: (sessionId: string) => Promise<boolean>;
        registerRoutes: (app: import("../shared/http-contracts.js").Application, express: Pick<import("../shared/http-contracts.js").ExpressFactory, 'json'>, authorize: (req: Pick<import("../shared/http-contracts.js").Request, 'socket' | 'headers'>) => boolean) => void;
    };
    sessionKnowledgeRuntime: {
        collect: (directory: string, pins?: import("../session-knowledge/contracts.js").SessionPins | null, send?: {
            sessionId: string;
            nextAgent?: string | undefined;
        }) => Promise<{
            notes: import("../session-knowledge/contracts.js").KnowledgeNote[] | undefined;
            plans: import("../session-knowledge/contracts.js").KnowledgePlan[] | undefined;
            memory: import("../session-knowledge/contracts.js").MemoryIndex;
            linking: boolean;
            naming: boolean;
            rendering: boolean;
            secrets: boolean;
            workflows: boolean;
            projectActions: boolean;
            machines: boolean;
            checkout: {
                directory: string;
                branch: string;
                placeholder: boolean;
            } | null;
            toolHost: boolean | null;
        }>;
        collectSummary: (directory: string, pins?: import("../session-knowledge/contracts.js").SessionPins) => Promise<import("../session-knowledge/contracts.js").KnowledgeSummary>;
        collectSummaryForSession: (sessionId: string, directory: string) => Promise<import("../session-knowledge/contracts.js").KnowledgeSummary>;
        sync: (sessionId: string, directory: string, responseStyleInstruction?: string | null, nextAgent?: string) => Promise<boolean>;
        syncTeam: (sessionId: string, directory: string, update: {
            owner: string;
            hub?: string;
            rules?: string | undefined;
            authority?: string | undefined;
        }) => Promise<boolean>;
        syncLeadBrief: (sessionId: string, directory: string, decisions?: string) => Promise<boolean>;
        readPins: (session?: {
            metadata?: unknown;
        } | null) => import("../session-knowledge/contracts.js").SessionPins;
        setPin: (sessionId: string, directory: string, kind: 'note' | 'plan', id: string, pinned: boolean, copy?: Pick<import("../session-knowledge/contracts.js").PinCopy, 'body' | 'title'>) => Promise<import("../session-knowledge/contracts.js").SessionPins>;
        isToolHost: (directory: string) => Promise<boolean | null>;
    };
    contextObligatoryRuntime: {
        processPayload: (payload: import("../context-obligatory/runtime.js").ContextObligatoryEvent | null | undefined, directoryHint?: string) => Promise<void> | undefined;
        stop: () => void;
    };
    sessionWarmingRuntime: {
        start: () => void;
        processPayload: (payload: import("../event-stream/translate-v2.js").TranslatedEvent) => void;
        snapshot: () => import("../session-warming/contracts.js").SessionWarmingSnapshot;
        setEnabled: (next: boolean) => import("../session-warming/contracts.js").SessionWarmingSnapshot;
        setMinutes: (next: number) => import("../session-warming/contracts.js").SessionWarmingSnapshot;
        setSessionWarm: (sessionId: string, directory: string, warm: boolean) => import("../session-warming/contracts.js").SessionWarmingSnapshot | {
            error: string;
        };
        isSessionWarm: (sessionId: string, cacheLifetimeMs: number) => boolean;
        stop: () => Promise<void>;
    };
    subagentContext: {
        registerRoutes: (app: import("../shared/http-contracts.js").Application, express: Pick<import("../shared/http-contracts.js").ExpressFactory, 'json'>, authorize: (req: Pick<import("../shared/http-contracts.js").Request, 'socket' | 'headers'>) => boolean) => void;
    };
    observeTeam: (hub: GlobalMessageStreamHub, parent: (nodeId: string, id: string) => string | null, read: () => {
        sessionId: string;
        nodeId: string;
        parentSessionId: string;
        recipient: {
            kind: "session";
            sessionId: string;
        } | {
            kind: "workflow-agent";
            runId: string;
            agentKey: string;
        };
        title?: string | undefined;
        createdAt: string;
        closedAt: string | null;
        owned?: false | undefined;
        returnResult?: false | undefined;
    }[], load?: (() => Promise<void>) | undefined) => () => void;
};
export {};
