import type { createDirections } from './directions.js';
import type { MetadataDecider, SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import type { ControlInput } from '../openchamber-control/contracts.js';
import type { LeadBriefStore } from './brief-store.js';
import { type LeadJournal } from './journal.js';
import type { createChatReplies } from './chat-replies.js';
import type { createLeadOverview, OverviewLocale } from './overview.js';
import type { createStrategy } from './strategy.js';
import type { createTeamStatus } from './team-status.js';
import type { UserBoard } from '../work-board/user-board.js';
import type { WorkBoard } from '../work-board/board.js';
import type { createPoolStore } from '../pools/store.js';
type Projection = (ReturnType<ReturnType<typeof createLeadOverview>['overview']> & {
    strategy: ReturnType<ReturnType<typeof createStrategy>['state']>;
}) | {
    direction: unknown;
};
interface LeadSession {
    parentID?: string | null | undefined;
    id: string;
    metadata: SessionMetadata | null | undefined;
    directory: string;
}
export interface LeadActionDependencies {
    publish: ReturnType<typeof createChatReplies>['publish'];
    board: WorkBoard | import('../work-board/wakes.js').WorkBoard;
    userBoard: UserBoard;
    readPool: ReturnType<typeof createPoolStore>['details'];
    readTeam: ReturnType<typeof createTeamStatus>;
    journal: LeadJournal;
    directions: ReturnType<typeof createDirections>;
    changedOverview: (owner: string) => void;
    answerAdmitted: (sessionId: string, directory: string, messageId: string) => Promise<boolean>;
    overview: (sessionId: string, metadata: LeadSession['metadata'], before?: number, compact?: boolean, directionId?: string, locale?: OverviewLocale) => Projection | Promise<Projection>;
    refreshOverview: (sessionId: string, directory: string, metadata: LeadSession['metadata'], compact?: boolean, locale?: OverviewLocale) => Promise<Projection>;
    strategy: (sessionId: string, directory: string, enabled: boolean, metadata: LeadSession['metadata'], compact?: boolean, locale?: OverviewLocale) => Promise<Projection>;
    getSession: (sessionId: string) => Promise<LeadSession | null>;
    updateMetadata: (sessionId: string, decide: MetadataDecider, directory: string) => Promise<{
        changed: boolean;
    }>;
    hasAvailableIcon: (extensionId: string, packId: string, iconId: string) => Promise<boolean>;
    briefs: Pick<LeadBriefStore, 'pathOf' | 'read' | 'readRaw'>;
    handOver: (sessionId: string, leadId: string) => Promise<{
        sessionId: string;
        leadId: string;
    }>;
    createError: (message: string, status: number) => Error;
    now?: () => number;
}
type LeadActionInput = { wakeOnDone?: boolean | { note?: string | undefined } } & Pick<ControlInput, 'text' | 'lists' | 'item' | 'judged' | 'compact' | 'locale' | 'poolId' | 'key' | 'selectedKey' | 'tracks' | 'questions' | 'news' | 'suggestions' | 'sessionId' | 'leadId' | 'add' | 'remove' | 'at' | 'icon' | 'color' | 'topic' | 'decision' | 'reason' | 'supersedes' | 'directionId' | 'before' | 'messageId' | 'reply' | 'confirm'>;
type SavedDigest = {
    sessionId: string;
    saved: true;
    questions: string[];
    answeredRemoved?: string[];
    droppedFromSuggestions?: string[];
    note?: string;
};
export declare const leadFieldError: (action: string, input: LeadActionInput, internal?: boolean) => string | null;
export declare const createLeadActions: ({ publish, board, userBoard, getSession, updateMetadata, hasAvailableIcon, briefs, handOver, createError, journal, answerAdmitted, overview, readPool, readTeam, refreshOverview, strategy, directions, changedOverview, now }: LeadActionDependencies) => {
    execute: ((action: 'lead.wake', input: { item: string; wakeOnDone: boolean | { note?: string | undefined } }, contextSessionId: string | null, anchor: string | undefined, wakes: import('../work-board/wakes.js').Wakes) => Promise<{ item: string; wakeOnDone: boolean }>) & ((action: string, input: LeadActionInput, contextSessionId: string | null, anchor?: string, wakes?: import('../work-board/wakes.js').Wakes) => Promise<SavedDigest | {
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
};
export {};
