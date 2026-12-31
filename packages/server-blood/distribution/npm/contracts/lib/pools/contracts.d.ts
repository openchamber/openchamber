import { z } from 'zod';
import type { JsonValue } from '../shared/json-values.js';
declare const profile: z.ZodObject<{
    name: z.ZodString;
    model: z.ZodString;
    worker: z.ZodOptional<z.ZodString>;
    target: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
        kind: z.ZodLiteral<"local">;
    }, z.core.$strip>, z.ZodObject<{
        kind: z.ZodLiteral<"auto">;
    }, z.core.$strip>, z.ZodObject<{
        kind: z.ZodLiteral<"node">;
        node: z.ZodString;
    }, z.core.$strip>], "kind">>;
    instructions: z.ZodOptional<z.ZodString>;
    limit: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>;
declare const task: z.ZodObject<{
    key: z.ZodString;
    brief: z.ZodString;
    authority: z.ZodOptional<z.ZodString>;
    role: z.ZodDefault<z.ZodString>;
    dependsOn: z.ZodDefault<z.ZodArray<z.ZodString>>;
    dependencyConditions: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodEnum<{
        accepted: "accepted";
        pass: "pass";
        result: "result";
    }>>>;
    title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    worker: z.ZodOptional<z.ZodString>;
    resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
    acceptance: z.ZodOptional<z.ZodString>;
    requireAcceptance: z.ZodOptional<z.ZodBoolean>;
    phases: z.ZodOptional<z.ZodArray<z.ZodObject<{
        name: z.ZodString;
        brief: z.ZodString;
        resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
    }, z.core.$strict>>>;
    verifies: z.ZodOptional<z.ZodString>;
    maxRework: z.ZodOptional<z.ZodNumber>;
    followUp: z.ZodOptional<z.ZodObject<{
        squadId: z.ZodString;
        key: z.ZodString;
        attempt: z.ZodNumber;
        findingId: z.ZodString;
    }, z.core.$strict>>;
}, z.core.$strict>;
export declare const taskDefinition: z.ZodObject<{
    key: z.ZodString;
    brief: z.ZodString;
    authority: z.ZodOptional<z.ZodString>;
    role: z.ZodDefault<z.ZodString>;
    dependsOn: z.ZodDefault<z.ZodArray<z.ZodString>>;
    dependencyConditions: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodEnum<{
        accepted: "accepted";
        pass: "pass";
        result: "result";
    }>>>;
    title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    worker: z.ZodOptional<z.ZodString>;
    resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
    acceptance: z.ZodOptional<z.ZodString>;
    requireAcceptance: z.ZodOptional<z.ZodBoolean>;
    phases: z.ZodOptional<z.ZodArray<z.ZodObject<{
        name: z.ZodString;
        brief: z.ZodString;
        resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
    }, z.core.$strict>>>;
    verifies: z.ZodOptional<z.ZodString>;
    maxRework: z.ZodOptional<z.ZodNumber>;
    followUp: z.ZodOptional<z.ZodObject<{
        squadId: z.ZodString;
        key: z.ZodString;
        attempt: z.ZodNumber;
        findingId: z.ZodString;
    }, z.core.$strict>>;
}, z.core.$strip>;
export declare const poolState: z.ZodEnum<{
    done: "done";
    paused: "paused";
    running: "running";
    stopped: "stopped";
    stopping: "stopping";
}>;
export declare const createInput: z.ZodObject<{
    approvedModels: z.ZodArray<z.ZodString>;
    title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    goal: z.ZodString;
    authority: z.ZodOptional<z.ZodString>;
    roles: z.ZodDefault<z.ZodArray<z.ZodObject<{
        name: z.ZodString;
        model: z.ZodString;
        worker: z.ZodOptional<z.ZodString>;
        instructions: z.ZodOptional<z.ZodString>;
        limit: z.ZodOptional<z.ZodNumber>;
        target: z.ZodPreprocess<z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
            kind: z.ZodLiteral<"local">;
        }, z.core.$strip>, z.ZodObject<{
            kind: z.ZodLiteral<"node">;
            node: z.ZodString;
        }, z.core.$strip>], "kind">>, unknown>;
    }, z.core.$strict>>>;
    limit: z.ZodDefault<z.ZodNumber>;
    tasks: z.ZodDefault<z.ZodArray<z.ZodObject<{
        key: z.ZodString;
        brief: z.ZodString;
        authority: z.ZodOptional<z.ZodString>;
        role: z.ZodDefault<z.ZodString>;
        dependsOn: z.ZodDefault<z.ZodArray<z.ZodString>>;
        dependencyConditions: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodEnum<{
            accepted: "accepted";
            pass: "pass";
            result: "result";
        }>>>;
        title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
        worker: z.ZodOptional<z.ZodString>;
        resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
        acceptance: z.ZodOptional<z.ZodString>;
        requireAcceptance: z.ZodOptional<z.ZodBoolean>;
        phases: z.ZodOptional<z.ZodArray<z.ZodObject<{
            name: z.ZodString;
            brief: z.ZodString;
            resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
        }, z.core.$strict>>>;
        verifies: z.ZodOptional<z.ZodString>;
        maxRework: z.ZodOptional<z.ZodNumber>;
        followUp: z.ZodOptional<z.ZodObject<{
            squadId: z.ZodString;
            key: z.ZodString;
            attempt: z.ZodNumber;
            findingId: z.ZodString;
        }, z.core.$strict>>;
    }, z.core.$strict>>>;
}, z.core.$strict>;
export declare const assignment: z.ZodObject<{
    outcome: z.ZodString;
    authority: z.ZodString;
}, z.core.$strict>;
export declare const changes: z.ZodObject<{
    approvedModels: z.ZodOptional<z.ZodArray<z.ZodString>>;
    roles: z.ZodOptional<z.ZodArray<z.ZodObject<{
        name: z.ZodString;
        model: z.ZodString;
        worker: z.ZodOptional<z.ZodString>;
        instructions: z.ZodOptional<z.ZodString>;
        limit: z.ZodOptional<z.ZodNumber>;
        target: z.ZodPreprocess<z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
            kind: z.ZodLiteral<"local">;
        }, z.core.$strip>, z.ZodObject<{
            kind: z.ZodLiteral<"node">;
            node: z.ZodString;
        }, z.core.$strip>], "kind">>, unknown>;
    }, z.core.$strict>>>;
    limit: z.ZodOptional<z.ZodNumber>;
    title: z.ZodOptional<z.ZodCatch<z.ZodOptional<z.ZodString>>>;
    outcome: z.ZodOptional<z.ZodString>;
    authority: z.ZodOptional<z.ZodString>;
    expectedRevision: z.ZodOptional<z.ZodNumber>;
    tasks: z.ZodOptional<z.ZodArray<z.ZodObject<{
        brief: z.ZodOptional<z.ZodString>;
        authority: z.ZodOptional<z.ZodOptional<z.ZodString>>;
        role: z.ZodOptional<z.ZodDefault<z.ZodString>>;
        dependsOn: z.ZodOptional<z.ZodDefault<z.ZodArray<z.ZodString>>>;
        dependencyConditions: z.ZodOptional<z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodEnum<{
            accepted: "accepted";
            pass: "pass";
            result: "result";
        }>>>>;
        title: z.ZodOptional<z.ZodCatch<z.ZodOptional<z.ZodString>>>;
        worker: z.ZodOptional<z.ZodOptional<z.ZodString>>;
        resources: z.ZodOptional<z.ZodDefault<z.ZodArray<z.ZodString>>>;
        acceptance: z.ZodOptional<z.ZodOptional<z.ZodString>>;
        requireAcceptance: z.ZodOptional<z.ZodOptional<z.ZodBoolean>>;
        phases: z.ZodOptional<z.ZodOptional<z.ZodArray<z.ZodObject<{
            name: z.ZodString;
            brief: z.ZodString;
            resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
        }, z.core.$strict>>>>;
        verifies: z.ZodOptional<z.ZodOptional<z.ZodString>>;
        maxRework: z.ZodOptional<z.ZodOptional<z.ZodNumber>>;
        followUp: z.ZodOptional<z.ZodOptional<z.ZodObject<{
            squadId: z.ZodString;
            key: z.ZodString;
            attempt: z.ZodNumber;
            findingId: z.ZodString;
        }, z.core.$strict>>>;
        key: z.ZodString;
    }, z.core.$strict>>>;
    removeRoles: z.ZodOptional<z.ZodArray<z.ZodString>>;
}, z.core.$strict>;
export declare const enqueueInput: z.ZodObject<{
    tasks: z.ZodArray<z.ZodObject<{
        key: z.ZodString;
        brief: z.ZodString;
        authority: z.ZodOptional<z.ZodString>;
        role: z.ZodDefault<z.ZodString>;
        dependsOn: z.ZodDefault<z.ZodArray<z.ZodString>>;
        dependencyConditions: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodEnum<{
            accepted: "accepted";
            pass: "pass";
            result: "result";
        }>>>;
        title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
        worker: z.ZodOptional<z.ZodString>;
        resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
        acceptance: z.ZodOptional<z.ZodString>;
        requireAcceptance: z.ZodOptional<z.ZodBoolean>;
        phases: z.ZodOptional<z.ZodArray<z.ZodObject<{
            name: z.ZodString;
            brief: z.ZodString;
            resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
        }, z.core.$strict>>>;
        verifies: z.ZodOptional<z.ZodString>;
        maxRework: z.ZodOptional<z.ZodNumber>;
        followUp: z.ZodOptional<z.ZodObject<{
            squadId: z.ZodString;
            key: z.ZodString;
            attempt: z.ZodNumber;
            findingId: z.ZodString;
        }, z.core.$strict>>;
    }, z.core.$strict>>;
}, z.core.$strict>;
export declare const knowledgeInput: z.ZodObject<{
    team: z.ZodOptional<z.ZodLiteral<true>>;
    key: z.ZodOptional<z.ZodString>;
    knowledge: z.ZodDefault<z.ZodArray<z.ZodString>>;
    query: z.ZodDefault<z.ZodString>;
    after: z.ZodDefault<z.ZodNumber>;
    limit: z.ZodDefault<z.ZodNumber>;
}, z.core.$strict>;
export declare const publication: z.ZodObject<{
    source: z.ZodString;
    text: z.ZodString;
    sessionId: z.ZodOptional<z.ZodString>;
    attempt: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>;
export declare const answerInput: z.ZodUnion<readonly [z.ZodObject<{
    key: z.ZodString;
    answer: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    key: z.ZodString;
    attempt: z.ZodOptional<z.ZodNumber>;
    reason: z.ZodString;
    decision: z.ZodLiteral<"decline">;
}, z.core.$strict>, z.ZodObject<{
    key: z.ZodString;
    attempt: z.ZodOptional<z.ZodNumber>;
    reason: z.ZodString;
    decision: z.ZodLiteral<"approve">;
    title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    helper: z.ZodOptional<z.ZodObject<{
        key: z.ZodString;
        brief: z.ZodString;
        authority: z.ZodOptional<z.ZodString>;
        role: z.ZodDefault<z.ZodString>;
        title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
        resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
        acceptance: z.ZodOptional<z.ZodString>;
    }, z.core.$strict>>;
}, z.core.$strict>]>;
export declare const decisionInput: z.ZodObject<{
    key: z.ZodString;
    reason: z.ZodString;
}, z.core.$strict>;
export declare const resolutionInput: z.ZodObject<{
    key: z.ZodString;
    reason: z.ZodString;
    decision: z.ZodEnum<{
        cancel: "cancel";
        close: "close";
        finish: "finish";
        retry: "retry";
    }>;
    attempt: z.ZodDefault<z.ZodNumber>;
    dependents: z.ZodOptional<z.ZodEnum<{
        cancel: "cancel";
        start: "start";
    }>>;
}, z.core.$strict>;
export declare const outcome: z.ZodEnum<{
    blocked: "blocked";
    fail: "fail";
    partial: "partial";
    pass: "pass";
    ready: "ready";
}>;
export declare const unitResult: z.ZodObject<{
    conclusion: z.ZodEnum<{
        met: "met";
        "not met": "not met";
        partly: "partly";
    }>;
    remaining: z.ZodOptional<z.ZodString>;
    decision: z.ZodOptional<z.ZodString>;
    closures: z.ZodOptional<z.ZodArray<z.ZodObject<{
        key: z.ZodString;
        reason: z.ZodString;
    }, z.core.$strip>>>;
    summary: z.ZodString;
    evidence: z.ZodArray<z.ZodString>;
    at: z.ZodNumber;
    source: z.ZodEnum<{
        coordinator: "coordinator";
        records: "records";
    }>;
}, z.core.$strict>;
export declare const report: z.ZodObject<{
    decisions: z.ZodOptional<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
        key: z.ZodString;
        answer: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        key: z.ZodString;
        attempt: z.ZodNumber;
        reason: z.ZodString;
        decision: z.ZodLiteral<"approve">;
        title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    }, z.core.$strict>, z.ZodObject<{
        key: z.ZodString;
        attempt: z.ZodNumber;
        reason: z.ZodString;
        decision: z.ZodLiteral<"decline">;
    }, z.core.$strict>, z.ZodObject<{
        key: z.ZodString;
        reason: z.ZodString;
        decision: z.ZodEnum<{
            accept: "accept";
            cancel: "cancel";
            close: "close";
            retry: "retry";
            rework: "rework";
        }>;
        dependents: z.ZodOptional<z.ZodEnum<{
            cancel: "cancel";
            start: "start";
        }>>;
    }, z.core.$strict>]>>>;
    result: z.ZodOptional<z.ZodObject<{
        conclusion: z.ZodEnum<{
            met: "met";
            "not met": "not met";
            partly: "partly";
        }>;
        remaining: z.ZodOptional<z.ZodString>;
        decision: z.ZodOptional<z.ZodString>;
    }, z.core.$strict>>;
    summary: z.ZodString;
    evidence: z.ZodDefault<z.ZodArray<z.ZodString>>;
    knowledge: z.ZodDefault<z.ZodArray<z.ZodString>>;
    tasks: z.ZodDefault<z.ZodArray<z.ZodObject<{
        key: z.ZodString;
        brief: z.ZodString;
        authority: z.ZodOptional<z.ZodString>;
        role: z.ZodDefault<z.ZodString>;
        dependsOn: z.ZodDefault<z.ZodArray<z.ZodString>>;
        dependencyConditions: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodEnum<{
            accepted: "accepted";
            pass: "pass";
            result: "result";
        }>>>;
        title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
        worker: z.ZodOptional<z.ZodString>;
        resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
        acceptance: z.ZodOptional<z.ZodString>;
        requireAcceptance: z.ZodOptional<z.ZodBoolean>;
        phases: z.ZodOptional<z.ZodArray<z.ZodObject<{
            name: z.ZodString;
            brief: z.ZodString;
            resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
        }, z.core.$strict>>>;
        verifies: z.ZodOptional<z.ZodString>;
        maxRework: z.ZodOptional<z.ZodNumber>;
        followUp: z.ZodOptional<z.ZodObject<{
            squadId: z.ZodString;
            key: z.ZodString;
            attempt: z.ZodNumber;
            findingId: z.ZodString;
        }, z.core.$strict>>;
    }, z.core.$strict>>>;
    question: z.ZodOptional<z.ZodString>;
    target: z.ZodOptional<z.ZodString>;
    outcome: z.ZodOptional<z.ZodEnum<{
        blocked: "blocked";
        fail: "fail";
        partial: "partial";
        pass: "pass";
        ready: "ready";
    }>>;
    findings: z.ZodOptional<z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        title: z.ZodString;
        detail: z.ZodString;
    }, z.core.$strict>>>;
    state: z.ZodOptional<z.ZodEnum<{
        done: "done";
        failed: "failed";
        "needs-decision": "needs-decision";
        progress: "progress";
        waiting: "waiting";
    }>>;
    waitingFor: z.ZodOptional<z.ZodString>;
    waitingOn: z.ZodOptional<z.ZodArray<z.ZodString>>;
    minutes: z.ZodOptional<z.ZodNumber>;
    waitOver: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strict>;
export declare const helpPrefix = "[squad-help]";
export declare const workerReport: z.ZodObject<{
    decisions: z.ZodOptional<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
        key: z.ZodString;
        answer: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        key: z.ZodString;
        attempt: z.ZodNumber;
        reason: z.ZodString;
        decision: z.ZodLiteral<"approve">;
        title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    }, z.core.$strict>, z.ZodObject<{
        key: z.ZodString;
        attempt: z.ZodNumber;
        reason: z.ZodString;
        decision: z.ZodLiteral<"decline">;
    }, z.core.$strict>, z.ZodObject<{
        key: z.ZodString;
        reason: z.ZodString;
        decision: z.ZodEnum<{
            accept: "accept";
            cancel: "cancel";
            close: "close";
            retry: "retry";
            rework: "rework";
        }>;
        dependents: z.ZodOptional<z.ZodEnum<{
            cancel: "cancel";
            start: "start";
        }>>;
    }, z.core.$strict>]>>>;
    result: z.ZodOptional<z.ZodObject<{
        conclusion: z.ZodEnum<{
            met: "met";
            "not met": "not met";
            partly: "partly";
        }>;
        remaining: z.ZodOptional<z.ZodString>;
        decision: z.ZodOptional<z.ZodString>;
    }, z.core.$strict>>;
    summary: z.ZodString;
    evidence: z.ZodDefault<z.ZodArray<z.ZodString>>;
    question: z.ZodOptional<z.ZodString>;
    target: z.ZodOptional<z.ZodString>;
    outcome: z.ZodOptional<z.ZodEnum<{
        blocked: "blocked";
        fail: "fail";
        partial: "partial";
        pass: "pass";
        ready: "ready";
    }>>;
    findings: z.ZodOptional<z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        title: z.ZodString;
        detail: z.ZodString;
    }, z.core.$strict>>>;
    state: z.ZodOptional<z.ZodEnum<{
        done: "done";
        failed: "failed";
        "needs-decision": "needs-decision";
        progress: "progress";
        waiting: "waiting";
    }>>;
    waitingFor: z.ZodOptional<z.ZodString>;
    waitingOn: z.ZodOptional<z.ZodArray<z.ZodString>>;
    minutes: z.ZodOptional<z.ZodNumber>;
    waitOver: z.ZodOptional<z.ZodBoolean>;
    help: z.ZodOptional<z.ZodObject<{
        task: z.ZodString;
        title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
        reason: z.ZodString;
    }, z.core.$strict>>;
    artifacts: z.ZodOptional<z.ZodArray<z.ZodObject<{
        kind: z.ZodEnum<{
            after: "after";
            before: "before";
            file: "file";
            measurement: "measurement";
            screenshot: "screenshot";
            test: "test";
        }>;
        label: z.ZodString;
        pair: z.ZodOptional<z.ZodString>;
        name: z.ZodOptional<z.ZodString>;
        text: z.ZodOptional<z.ZodString>;
    }, z.core.$strict>>>;
    knowledge: z.ZodOptional<z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
        team: z.ZodLiteral<true>;
        key: z.ZodString;
        text: z.ZodString;
    }, z.core.$strict>]>>>;
    tasks: z.ZodOptional<z.ZodArray<z.ZodObject<{
        key: z.ZodString;
        brief: z.ZodString;
        authority: z.ZodOptional<z.ZodString>;
        role: z.ZodDefault<z.ZodString>;
        dependsOn: z.ZodDefault<z.ZodArray<z.ZodString>>;
        dependencyConditions: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodEnum<{
            accepted: "accepted";
            pass: "pass";
            result: "result";
        }>>>;
        title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
        worker: z.ZodOptional<z.ZodString>;
        resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
        acceptance: z.ZodOptional<z.ZodString>;
        requireAcceptance: z.ZodOptional<z.ZodBoolean>;
        phases: z.ZodOptional<z.ZodArray<z.ZodObject<{
            name: z.ZodString;
            brief: z.ZodString;
            resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
        }, z.core.$strict>>>;
        verifies: z.ZodOptional<z.ZodString>;
        maxRework: z.ZodOptional<z.ZodNumber>;
        followUp: z.ZodOptional<z.ZodObject<{
            squadId: z.ZodString;
            key: z.ZodString;
            attempt: z.ZodNumber;
            findingId: z.ZodString;
        }, z.core.$strict>>;
    }, z.core.$strict>>>;
}, z.core.$strict>;
export declare const readWorkerReport: (raw: JsonValue) => {
    decisions?: ({
        key: string;
        answer: string;
    } | {
        key: string;
        attempt: number;
        reason: string;
        decision: "approve";
        title?: string | undefined;
    } | {
        key: string;
        attempt: number;
        reason: string;
        decision: "decline";
    } | {
        key: string;
        reason: string;
        decision: "accept" | "cancel" | "close" | "retry" | "rework";
        dependents?: "cancel" | "start" | undefined;
    })[] | undefined;
    result?: {
        conclusion: "met" | "not met" | "partly";
        remaining?: string | undefined;
        decision?: string | undefined;
    } | undefined;
    summary: string;
    evidence: string[];
    question?: string | undefined;
    target?: string | undefined;
    outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
    findings?: {
        id: string;
        title: string;
        detail: string;
    }[] | undefined;
    state?: "done" | "failed" | "needs-decision" | "progress" | "waiting" | undefined;
    waitingFor?: string | undefined;
    waitingOn?: string[] | undefined;
    minutes?: number | undefined;
    waitOver?: boolean | undefined;
    help?: {
        task: string;
        title?: string | undefined;
        reason: string;
    } | undefined;
    artifacts?: {
        kind: "after" | "before" | "file" | "measurement" | "screenshot" | "test";
        label: string;
        pair?: string | undefined;
        name?: string | undefined;
        text?: string | undefined;
    }[] | undefined;
    knowledge?: (string | {
        team: true;
        key: string;
        text: string;
    })[] | undefined;
    tasks?: {
        key: string;
        brief: string;
        authority?: string | undefined;
        role: string;
        dependsOn: string[];
        dependencyConditions?: Record<string, "accepted" | "pass" | "result"> | undefined;
        title?: string | undefined;
        worker?: string | undefined;
        resources: string[];
        acceptance?: string | undefined;
        requireAcceptance?: boolean | undefined;
        phases?: {
            name: string;
            brief: string;
            resources: string[];
        }[] | undefined;
        verifies?: string | undefined;
        maxRework?: number | undefined;
        followUp?: {
            squadId: string;
            key: string;
            attempt: number;
            findingId: string;
        } | undefined;
    }[] | undefined;
};
export declare const readReport: (answer: string) => z.ZodSafeParseResult<{
    decisions?: ({
        key: string;
        answer: string;
    } | {
        key: string;
        attempt: number;
        reason: string;
        decision: "approve";
        title?: string | undefined;
    } | {
        key: string;
        attempt: number;
        reason: string;
        decision: "decline";
    } | {
        key: string;
        reason: string;
        decision: "accept" | "cancel" | "close" | "retry" | "rework";
        dependents?: "cancel" | "start" | undefined;
    })[] | undefined;
    result?: {
        conclusion: "met" | "not met" | "partly";
        remaining?: string | undefined;
        decision?: string | undefined;
    } | undefined;
    summary: string;
    evidence: string[];
    knowledge: string[];
    tasks: {
        key: string;
        brief: string;
        authority?: string | undefined;
        role: string;
        dependsOn: string[];
        dependencyConditions?: Record<string, "accepted" | "pass" | "result"> | undefined;
        title?: string | undefined;
        worker?: string | undefined;
        resources: string[];
        acceptance?: string | undefined;
        requireAcceptance?: boolean | undefined;
        phases?: {
            name: string;
            brief: string;
            resources: string[];
        }[] | undefined;
        verifies?: string | undefined;
        maxRework?: number | undefined;
        followUp?: {
            squadId: string;
            key: string;
            attempt: number;
            findingId: string;
        } | undefined;
    }[];
    question?: string | undefined;
    target?: string | undefined;
    outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
    findings?: {
        id: string;
        title: string;
        detail: string;
    }[] | undefined;
    state?: "done" | "failed" | "needs-decision" | "progress" | "waiting" | undefined;
    waitingFor?: string | undefined;
    waitingOn?: string[] | undefined;
    minutes?: number | undefined;
    waitOver?: boolean | undefined;
}>;
declare const saved: z.ZodObject<{
    decisions: z.ZodOptional<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
        key: z.ZodString;
        answer: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        key: z.ZodString;
        attempt: z.ZodNumber;
        reason: z.ZodString;
        decision: z.ZodLiteral<"approve">;
        title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    }, z.core.$strict>, z.ZodObject<{
        key: z.ZodString;
        attempt: z.ZodNumber;
        reason: z.ZodString;
        decision: z.ZodLiteral<"decline">;
    }, z.core.$strict>, z.ZodObject<{
        key: z.ZodString;
        reason: z.ZodString;
        decision: z.ZodEnum<{
            accept: "accept";
            cancel: "cancel";
            close: "close";
            retry: "retry";
            rework: "rework";
        }>;
        dependents: z.ZodOptional<z.ZodEnum<{
            cancel: "cancel";
            start: "start";
        }>>;
    }, z.core.$strict>]>>>;
    result: z.ZodOptional<z.ZodObject<{
        conclusion: z.ZodEnum<{
            met: "met";
            "not met": "not met";
            partly: "partly";
        }>;
        remaining: z.ZodOptional<z.ZodString>;
        decision: z.ZodOptional<z.ZodString>;
    }, z.core.$strict>>;
    summary: z.ZodString;
    evidence: z.ZodDefault<z.ZodArray<z.ZodString>>;
    knowledge: z.ZodDefault<z.ZodArray<z.ZodString>>;
    tasks: z.ZodDefault<z.ZodArray<z.ZodObject<{
        key: z.ZodString;
        brief: z.ZodString;
        authority: z.ZodOptional<z.ZodString>;
        role: z.ZodDefault<z.ZodString>;
        dependsOn: z.ZodDefault<z.ZodArray<z.ZodString>>;
        dependencyConditions: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodEnum<{
            accepted: "accepted";
            pass: "pass";
            result: "result";
        }>>>;
        title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
        worker: z.ZodOptional<z.ZodString>;
        resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
        acceptance: z.ZodOptional<z.ZodString>;
        requireAcceptance: z.ZodOptional<z.ZodBoolean>;
        phases: z.ZodOptional<z.ZodArray<z.ZodObject<{
            name: z.ZodString;
            brief: z.ZodString;
            resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
        }, z.core.$strict>>>;
        verifies: z.ZodOptional<z.ZodString>;
        maxRework: z.ZodOptional<z.ZodNumber>;
        followUp: z.ZodOptional<z.ZodObject<{
            squadId: z.ZodString;
            key: z.ZodString;
            attempt: z.ZodNumber;
            findingId: z.ZodString;
        }, z.core.$strict>>;
    }, z.core.$strict>>>;
    question: z.ZodOptional<z.ZodString>;
    target: z.ZodOptional<z.ZodString>;
    outcome: z.ZodOptional<z.ZodEnum<{
        blocked: "blocked";
        fail: "fail";
        partial: "partial";
        pass: "pass";
        ready: "ready";
    }>>;
    findings: z.ZodOptional<z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        title: z.ZodString;
        detail: z.ZodString;
    }, z.core.$strict>>>;
    state: z.ZodOptional<z.ZodEnum<{
        done: "done";
        failed: "failed";
        "needs-decision": "needs-decision";
        progress: "progress";
        waiting: "waiting";
    }>>;
    waitingFor: z.ZodOptional<z.ZodString>;
    waitingOn: z.ZodOptional<z.ZodArray<z.ZodString>>;
    minutes: z.ZodOptional<z.ZodNumber>;
    waitOver: z.ZodOptional<z.ZodBoolean>;
    leftRunning: z.ZodOptional<z.ZodArray<z.ZodString>>;
    artifacts: z.ZodOptional<z.ZodArray<z.ZodObject<{
        kind: z.ZodEnum<{
            after: "after";
            before: "before";
            file: "file";
            measurement: "measurement";
            screenshot: "screenshot";
            test: "test";
        }>;
        label: z.ZodString;
        pair: z.ZodOptional<z.ZodString>;
        id: z.ZodUUID;
        name: z.ZodString;
        size: z.ZodNumber;
        mime: z.ZodEnum<{
            "application/octet-stream": "application/octet-stream";
            "image/jpeg": "image/jpeg";
            "image/png": "image/png";
            "image/webp": "image/webp";
            "text/plain": "text/plain";
        }>;
    }, z.core.$strict>>>;
    requestedTask: z.ZodOptional<z.ZodString>;
    requestedTitle: z.ZodCatch<z.ZodOptional<z.ZodString>>;
}, z.core.$strict>;
declare const usage: z.ZodObject<{
    cost: z.ZodNumber;
    input: z.ZodNumber;
    output: z.ZodNumber;
    reasoning: z.ZodNumber;
    cacheRead: z.ZodNumber;
    cacheWrite: z.ZodNumber;
}, z.core.$strip>;
declare const spent: z.ZodObject<{
    tokens: z.ZodNumber;
    cost: z.ZodNumber;
    missing: z.ZodBoolean;
}, z.core.$strip>;
export declare const intervalSchema: z.ZodObject<{
    requestedHelp: z.ZodOptional<z.ZodLiteral<true>>;
    attempt: z.ZodNumber;
    worker: z.ZodOptional<z.ZodString>;
    model: z.ZodString;
    startedAt: z.ZodOptional<z.ZodNumber>;
    finishedAt: z.ZodOptional<z.ZodNumber>;
    sessionId: z.ZodOptional<z.ZodString>;
    machine: z.ZodOptional<z.ZodString>;
    machineId: z.ZodOptional<z.ZodString>;
    phase: z.ZodOptional<z.ZodString>;
    reason: z.ZodOptional<z.ZodString>;
    spent: z.ZodOptional<z.ZodObject<{
        tokens: z.ZodNumber;
        cost: z.ZodNumber;
        missing: z.ZodBoolean;
    }, z.core.$strip>>;
    outcome: z.ZodOptional<z.ZodEnum<{
        blocked: "blocked";
        fail: "fail";
        partial: "partial";
        pass: "pass";
        ready: "ready";
    }>>;
    context: z.ZodCatch<z.ZodOptional<z.ZodString>>;
}, z.core.$strip>;
declare const attempt: z.ZodObject<{
    report: z.ZodOptional<z.ZodObject<{
        decisions: z.ZodOptional<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
            key: z.ZodString;
            answer: z.ZodString;
        }, z.core.$strict>, z.ZodObject<{
            key: z.ZodString;
            attempt: z.ZodNumber;
            reason: z.ZodString;
            decision: z.ZodLiteral<"approve">;
            title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
        }, z.core.$strict>, z.ZodObject<{
            key: z.ZodString;
            attempt: z.ZodNumber;
            reason: z.ZodString;
            decision: z.ZodLiteral<"decline">;
        }, z.core.$strict>, z.ZodObject<{
            key: z.ZodString;
            reason: z.ZodString;
            decision: z.ZodEnum<{
                accept: "accept";
                cancel: "cancel";
                close: "close";
                retry: "retry";
                rework: "rework";
            }>;
            dependents: z.ZodOptional<z.ZodEnum<{
                cancel: "cancel";
                start: "start";
            }>>;
        }, z.core.$strict>]>>>;
        result: z.ZodOptional<z.ZodObject<{
            conclusion: z.ZodEnum<{
                met: "met";
                "not met": "not met";
                partly: "partly";
            }>;
            remaining: z.ZodOptional<z.ZodString>;
            decision: z.ZodOptional<z.ZodString>;
        }, z.core.$strict>>;
        summary: z.ZodString;
        evidence: z.ZodDefault<z.ZodArray<z.ZodString>>;
        knowledge: z.ZodDefault<z.ZodArray<z.ZodString>>;
        tasks: z.ZodDefault<z.ZodArray<z.ZodObject<{
            key: z.ZodString;
            brief: z.ZodString;
            authority: z.ZodOptional<z.ZodString>;
            role: z.ZodDefault<z.ZodString>;
            dependsOn: z.ZodDefault<z.ZodArray<z.ZodString>>;
            dependencyConditions: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodEnum<{
                accepted: "accepted";
                pass: "pass";
                result: "result";
            }>>>;
            title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
            worker: z.ZodOptional<z.ZodString>;
            resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
            acceptance: z.ZodOptional<z.ZodString>;
            requireAcceptance: z.ZodOptional<z.ZodBoolean>;
            phases: z.ZodOptional<z.ZodArray<z.ZodObject<{
                name: z.ZodString;
                brief: z.ZodString;
                resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
            }, z.core.$strict>>>;
            verifies: z.ZodOptional<z.ZodString>;
            maxRework: z.ZodOptional<z.ZodNumber>;
            followUp: z.ZodOptional<z.ZodObject<{
                squadId: z.ZodString;
                key: z.ZodString;
                attempt: z.ZodNumber;
                findingId: z.ZodString;
            }, z.core.$strict>>;
        }, z.core.$strict>>>;
        question: z.ZodOptional<z.ZodString>;
        target: z.ZodOptional<z.ZodString>;
        outcome: z.ZodOptional<z.ZodEnum<{
            blocked: "blocked";
            fail: "fail";
            partial: "partial";
            pass: "pass";
            ready: "ready";
        }>>;
        findings: z.ZodOptional<z.ZodArray<z.ZodObject<{
            id: z.ZodString;
            title: z.ZodString;
            detail: z.ZodString;
        }, z.core.$strict>>>;
        state: z.ZodOptional<z.ZodEnum<{
            done: "done";
            failed: "failed";
            "needs-decision": "needs-decision";
            progress: "progress";
            waiting: "waiting";
        }>>;
        waitingFor: z.ZodOptional<z.ZodString>;
        waitingOn: z.ZodOptional<z.ZodArray<z.ZodString>>;
        minutes: z.ZodOptional<z.ZodNumber>;
        waitOver: z.ZodOptional<z.ZodBoolean>;
        leftRunning: z.ZodOptional<z.ZodArray<z.ZodString>>;
        artifacts: z.ZodOptional<z.ZodArray<z.ZodObject<{
            kind: z.ZodEnum<{
                after: "after";
                before: "before";
                file: "file";
                measurement: "measurement";
                screenshot: "screenshot";
                test: "test";
            }>;
            label: z.ZodString;
            pair: z.ZodOptional<z.ZodString>;
            id: z.ZodUUID;
            name: z.ZodString;
            size: z.ZodNumber;
            mime: z.ZodEnum<{
                "application/octet-stream": "application/octet-stream";
                "image/jpeg": "image/jpeg";
                "image/png": "image/png";
                "image/webp": "image/webp";
                "text/plain": "text/plain";
            }>;
        }, z.core.$strict>>>;
        requestedTask: z.ZodOptional<z.ZodString>;
        requestedTitle: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    }, z.core.$strict>>;
    updates: z.ZodOptional<z.ZodArray<z.ZodObject<{
        decisions: z.ZodOptional<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
            key: z.ZodString;
            answer: z.ZodString;
        }, z.core.$strict>, z.ZodObject<{
            key: z.ZodString;
            attempt: z.ZodNumber;
            reason: z.ZodString;
            decision: z.ZodLiteral<"approve">;
            title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
        }, z.core.$strict>, z.ZodObject<{
            key: z.ZodString;
            attempt: z.ZodNumber;
            reason: z.ZodString;
            decision: z.ZodLiteral<"decline">;
        }, z.core.$strict>, z.ZodObject<{
            key: z.ZodString;
            reason: z.ZodString;
            decision: z.ZodEnum<{
                accept: "accept";
                cancel: "cancel";
                close: "close";
                retry: "retry";
                rework: "rework";
            }>;
            dependents: z.ZodOptional<z.ZodEnum<{
                cancel: "cancel";
                start: "start";
            }>>;
        }, z.core.$strict>]>>>;
        result: z.ZodOptional<z.ZodObject<{
            conclusion: z.ZodEnum<{
                met: "met";
                "not met": "not met";
                partly: "partly";
            }>;
            remaining: z.ZodOptional<z.ZodString>;
            decision: z.ZodOptional<z.ZodString>;
        }, z.core.$strict>>;
        summary: z.ZodString;
        evidence: z.ZodDefault<z.ZodArray<z.ZodString>>;
        knowledge: z.ZodDefault<z.ZodArray<z.ZodString>>;
        tasks: z.ZodDefault<z.ZodArray<z.ZodObject<{
            key: z.ZodString;
            brief: z.ZodString;
            authority: z.ZodOptional<z.ZodString>;
            role: z.ZodDefault<z.ZodString>;
            dependsOn: z.ZodDefault<z.ZodArray<z.ZodString>>;
            dependencyConditions: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodEnum<{
                accepted: "accepted";
                pass: "pass";
                result: "result";
            }>>>;
            title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
            worker: z.ZodOptional<z.ZodString>;
            resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
            acceptance: z.ZodOptional<z.ZodString>;
            requireAcceptance: z.ZodOptional<z.ZodBoolean>;
            phases: z.ZodOptional<z.ZodArray<z.ZodObject<{
                name: z.ZodString;
                brief: z.ZodString;
                resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
            }, z.core.$strict>>>;
            verifies: z.ZodOptional<z.ZodString>;
            maxRework: z.ZodOptional<z.ZodNumber>;
            followUp: z.ZodOptional<z.ZodObject<{
                squadId: z.ZodString;
                key: z.ZodString;
                attempt: z.ZodNumber;
                findingId: z.ZodString;
            }, z.core.$strict>>;
        }, z.core.$strict>>>;
        question: z.ZodOptional<z.ZodString>;
        target: z.ZodOptional<z.ZodString>;
        outcome: z.ZodOptional<z.ZodEnum<{
            blocked: "blocked";
            fail: "fail";
            partial: "partial";
            pass: "pass";
            ready: "ready";
        }>>;
        findings: z.ZodOptional<z.ZodArray<z.ZodObject<{
            id: z.ZodString;
            title: z.ZodString;
            detail: z.ZodString;
        }, z.core.$strict>>>;
        state: z.ZodOptional<z.ZodEnum<{
            done: "done";
            failed: "failed";
            "needs-decision": "needs-decision";
            progress: "progress";
            waiting: "waiting";
        }>>;
        waitingFor: z.ZodOptional<z.ZodString>;
        waitingOn: z.ZodOptional<z.ZodArray<z.ZodString>>;
        minutes: z.ZodOptional<z.ZodNumber>;
        waitOver: z.ZodOptional<z.ZodBoolean>;
        leftRunning: z.ZodOptional<z.ZodArray<z.ZodString>>;
        artifacts: z.ZodOptional<z.ZodArray<z.ZodObject<{
            kind: z.ZodEnum<{
                after: "after";
                before: "before";
                file: "file";
                measurement: "measurement";
                screenshot: "screenshot";
                test: "test";
            }>;
            label: z.ZodString;
            pair: z.ZodOptional<z.ZodString>;
            id: z.ZodUUID;
            name: z.ZodString;
            size: z.ZodNumber;
            mime: z.ZodEnum<{
                "application/octet-stream": "application/octet-stream";
                "image/jpeg": "image/jpeg";
                "image/png": "image/png";
                "image/webp": "image/webp";
                "text/plain": "text/plain";
            }>;
        }, z.core.$strict>>>;
        requestedTask: z.ZodOptional<z.ZodString>;
        requestedTitle: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    }, z.core.$strict>>>;
    idleSince: z.ZodOptional<z.ZodNumber>;
    parked: z.ZodOptional<z.ZodBoolean>;
    jobRunning: z.ZodOptional<z.ZodBoolean>;
    questionAnswered: z.ZodOptional<z.ZodLiteral<true>>;
    providerStall: z.ZodOptional<z.ZodObject<{
        since: z.ZodNumber;
        at: z.ZodNumber;
        error: z.ZodOptional<z.ZodString>;
        continuation: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>;
    requestedHelp: z.ZodOptional<z.ZodLiteral<true>>;
    fence: z.ZodString;
    profile: z.ZodObject<{
        name: z.ZodString;
        model: z.ZodString;
        worker: z.ZodOptional<z.ZodString>;
        target: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
            kind: z.ZodLiteral<"local">;
        }, z.core.$strip>, z.ZodObject<{
            kind: z.ZodLiteral<"auto">;
        }, z.core.$strip>, z.ZodObject<{
            kind: z.ZodLiteral<"node">;
            node: z.ZodString;
        }, z.core.$strip>], "kind">>;
        instructions: z.ZodOptional<z.ZodString>;
        limit: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strict>;
    prompt: z.ZodString;
    sessionId: z.ZodOptional<z.ZodString>;
    placed: z.ZodOptional<z.ZodObject<{
        nodeId: z.ZodString;
        directory: z.ZodString;
        name: z.ZodString;
    }, z.core.$strip>>;
    worker: z.ZodOptional<z.ZodString>;
    afterIdleId: z.ZodOptional<z.ZodString>;
    baseline: z.ZodOptional<z.ZodObject<{
        tokens: z.ZodNumber;
        cost: z.ZodNumber;
        missing: z.ZodBoolean;
    }, z.core.$strip>>;
    reportRequired: z.ZodOptional<z.ZodBoolean>;
    reportIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
    admitted: z.ZodDefault<z.ZodBoolean>;
    knowledgeAfter: z.ZodOptional<z.ZodNumber>;
    delivered: z.ZodOptional<z.ZodObject<{
        turn: z.ZodString;
        outcome: z.ZodObject<{
            state: z.ZodEnum<{
                cancelled: "cancelled";
                completed: "completed";
                error: "error";
            }>;
            text: z.ZodString;
            errorMessage: z.ZodString;
            idleId: z.ZodOptional<z.ZodString>;
            context: z.ZodCatch<z.ZodOptional<z.ZodString>>;
            leftRunning: z.ZodOptional<z.ZodArray<z.ZodString>>;
        }, z.core.$strip>;
        usage: z.ZodOptional<z.ZodNullable<z.ZodObject<{
            cost: z.ZodNumber;
            input: z.ZodNumber;
            output: z.ZodNumber;
            reasoning: z.ZodNumber;
            cacheRead: z.ZodNumber;
            cacheWrite: z.ZodNumber;
        }, z.core.$strip>>>;
    }, z.core.$strip>>;
    claimedAt: z.ZodOptional<z.ZodNumber>;
    progressAt: z.ZodOptional<z.ZodNumber>;
    waitSince: z.ZodOptional<z.ZodNumber>;
    lastOutputAt: z.ZodOptional<z.ZodNumber>;
    stallAt: z.ZodOptional<z.ZodNumber>;
    stalls: z.ZodOptional<z.ZodNumber>;
    resolution: z.ZodOptional<z.ZodObject<{
        decision: z.ZodPreprocess<z.ZodEnum<{
            cancel: "cancel";
            close: "close";
            finish: "finish";
            retry: "retry";
        }>, unknown>;
        reason: z.ZodString;
    }, z.core.$strip>>;
}, z.core.$strip>;
export declare const itemSchema: z.ZodObject<{
    key: z.ZodString;
    brief: z.ZodString;
    authority: z.ZodOptional<z.ZodString>;
    role: z.ZodDefault<z.ZodString>;
    dependsOn: z.ZodDefault<z.ZodArray<z.ZodString>>;
    dependencyConditions: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodEnum<{
        accepted: "accepted";
        pass: "pass";
        result: "result";
    }>>>;
    title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    worker: z.ZodOptional<z.ZodString>;
    resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
    acceptance: z.ZodOptional<z.ZodString>;
    requireAcceptance: z.ZodOptional<z.ZodBoolean>;
    phases: z.ZodOptional<z.ZodArray<z.ZodObject<{
        name: z.ZodString;
        brief: z.ZodString;
        resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
    }, z.core.$strict>>>;
    verifies: z.ZodOptional<z.ZodString>;
    maxRework: z.ZodOptional<z.ZodNumber>;
    followUp: z.ZodOptional<z.ZodObject<{
        squadId: z.ZodString;
        key: z.ZodString;
        attempt: z.ZodNumber;
        findingId: z.ZodString;
    }, z.core.$strict>>;
    providerRetry: z.ZodOptional<z.ZodEnum<{
        fresh: "fresh";
        resume: "resume";
    }>>;
    continuation: z.ZodOptional<z.ZodString>;
    batch: z.ZodOptional<z.ZodNumber>;
    firstEnding: z.ZodOptional<z.ZodObject<{
        state: z.ZodEnum<{
            blocked: "blocked";
            failed: "failed";
            finished: "finished";
            partial: "partial";
            silent: "silent";
            stopped: "stopped";
        }>;
        reason: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>;
    extraCorrections: z.ZodOptional<z.ZodNumber>;
    messageDepth: z.ZodOptional<z.ZodNumber>;
    replyTo: z.ZodOptional<z.ZodString>;
    replyAttempt: z.ZodOptional<z.ZodNumber>;
    state: z.ZodEnum<{
        blocked: "blocked";
        cancelled: "cancelled";
        done: "done";
        queued: "queued";
        running: "running";
    }>;
    attempt: z.ZodOptional<z.ZodObject<{
        report: z.ZodOptional<z.ZodObject<{
            decisions: z.ZodOptional<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
                key: z.ZodString;
                answer: z.ZodString;
            }, z.core.$strict>, z.ZodObject<{
                key: z.ZodString;
                attempt: z.ZodNumber;
                reason: z.ZodString;
                decision: z.ZodLiteral<"approve">;
                title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
            }, z.core.$strict>, z.ZodObject<{
                key: z.ZodString;
                attempt: z.ZodNumber;
                reason: z.ZodString;
                decision: z.ZodLiteral<"decline">;
            }, z.core.$strict>, z.ZodObject<{
                key: z.ZodString;
                reason: z.ZodString;
                decision: z.ZodEnum<{
                    accept: "accept";
                    cancel: "cancel";
                    close: "close";
                    retry: "retry";
                    rework: "rework";
                }>;
                dependents: z.ZodOptional<z.ZodEnum<{
                    cancel: "cancel";
                    start: "start";
                }>>;
            }, z.core.$strict>]>>>;
            result: z.ZodOptional<z.ZodObject<{
                conclusion: z.ZodEnum<{
                    met: "met";
                    "not met": "not met";
                    partly: "partly";
                }>;
                remaining: z.ZodOptional<z.ZodString>;
                decision: z.ZodOptional<z.ZodString>;
            }, z.core.$strict>>;
            summary: z.ZodString;
            evidence: z.ZodDefault<z.ZodArray<z.ZodString>>;
            knowledge: z.ZodDefault<z.ZodArray<z.ZodString>>;
            tasks: z.ZodDefault<z.ZodArray<z.ZodObject<{
                key: z.ZodString;
                brief: z.ZodString;
                authority: z.ZodOptional<z.ZodString>;
                role: z.ZodDefault<z.ZodString>;
                dependsOn: z.ZodDefault<z.ZodArray<z.ZodString>>;
                dependencyConditions: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodEnum<{
                    accepted: "accepted";
                    pass: "pass";
                    result: "result";
                }>>>;
                title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
                worker: z.ZodOptional<z.ZodString>;
                resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
                acceptance: z.ZodOptional<z.ZodString>;
                requireAcceptance: z.ZodOptional<z.ZodBoolean>;
                phases: z.ZodOptional<z.ZodArray<z.ZodObject<{
                    name: z.ZodString;
                    brief: z.ZodString;
                    resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
                }, z.core.$strict>>>;
                verifies: z.ZodOptional<z.ZodString>;
                maxRework: z.ZodOptional<z.ZodNumber>;
                followUp: z.ZodOptional<z.ZodObject<{
                    squadId: z.ZodString;
                    key: z.ZodString;
                    attempt: z.ZodNumber;
                    findingId: z.ZodString;
                }, z.core.$strict>>;
            }, z.core.$strict>>>;
            question: z.ZodOptional<z.ZodString>;
            target: z.ZodOptional<z.ZodString>;
            outcome: z.ZodOptional<z.ZodEnum<{
                blocked: "blocked";
                fail: "fail";
                partial: "partial";
                pass: "pass";
                ready: "ready";
            }>>;
            findings: z.ZodOptional<z.ZodArray<z.ZodObject<{
                id: z.ZodString;
                title: z.ZodString;
                detail: z.ZodString;
            }, z.core.$strict>>>;
            state: z.ZodOptional<z.ZodEnum<{
                done: "done";
                failed: "failed";
                "needs-decision": "needs-decision";
                progress: "progress";
                waiting: "waiting";
            }>>;
            waitingFor: z.ZodOptional<z.ZodString>;
            waitingOn: z.ZodOptional<z.ZodArray<z.ZodString>>;
            minutes: z.ZodOptional<z.ZodNumber>;
            waitOver: z.ZodOptional<z.ZodBoolean>;
            leftRunning: z.ZodOptional<z.ZodArray<z.ZodString>>;
            artifacts: z.ZodOptional<z.ZodArray<z.ZodObject<{
                kind: z.ZodEnum<{
                    after: "after";
                    before: "before";
                    file: "file";
                    measurement: "measurement";
                    screenshot: "screenshot";
                    test: "test";
                }>;
                label: z.ZodString;
                pair: z.ZodOptional<z.ZodString>;
                id: z.ZodUUID;
                name: z.ZodString;
                size: z.ZodNumber;
                mime: z.ZodEnum<{
                    "application/octet-stream": "application/octet-stream";
                    "image/jpeg": "image/jpeg";
                    "image/png": "image/png";
                    "image/webp": "image/webp";
                    "text/plain": "text/plain";
                }>;
            }, z.core.$strict>>>;
            requestedTask: z.ZodOptional<z.ZodString>;
            requestedTitle: z.ZodCatch<z.ZodOptional<z.ZodString>>;
        }, z.core.$strict>>;
        updates: z.ZodOptional<z.ZodArray<z.ZodObject<{
            decisions: z.ZodOptional<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
                key: z.ZodString;
                answer: z.ZodString;
            }, z.core.$strict>, z.ZodObject<{
                key: z.ZodString;
                attempt: z.ZodNumber;
                reason: z.ZodString;
                decision: z.ZodLiteral<"approve">;
                title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
            }, z.core.$strict>, z.ZodObject<{
                key: z.ZodString;
                attempt: z.ZodNumber;
                reason: z.ZodString;
                decision: z.ZodLiteral<"decline">;
            }, z.core.$strict>, z.ZodObject<{
                key: z.ZodString;
                reason: z.ZodString;
                decision: z.ZodEnum<{
                    accept: "accept";
                    cancel: "cancel";
                    close: "close";
                    retry: "retry";
                    rework: "rework";
                }>;
                dependents: z.ZodOptional<z.ZodEnum<{
                    cancel: "cancel";
                    start: "start";
                }>>;
            }, z.core.$strict>]>>>;
            result: z.ZodOptional<z.ZodObject<{
                conclusion: z.ZodEnum<{
                    met: "met";
                    "not met": "not met";
                    partly: "partly";
                }>;
                remaining: z.ZodOptional<z.ZodString>;
                decision: z.ZodOptional<z.ZodString>;
            }, z.core.$strict>>;
            summary: z.ZodString;
            evidence: z.ZodDefault<z.ZodArray<z.ZodString>>;
            knowledge: z.ZodDefault<z.ZodArray<z.ZodString>>;
            tasks: z.ZodDefault<z.ZodArray<z.ZodObject<{
                key: z.ZodString;
                brief: z.ZodString;
                authority: z.ZodOptional<z.ZodString>;
                role: z.ZodDefault<z.ZodString>;
                dependsOn: z.ZodDefault<z.ZodArray<z.ZodString>>;
                dependencyConditions: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodEnum<{
                    accepted: "accepted";
                    pass: "pass";
                    result: "result";
                }>>>;
                title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
                worker: z.ZodOptional<z.ZodString>;
                resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
                acceptance: z.ZodOptional<z.ZodString>;
                requireAcceptance: z.ZodOptional<z.ZodBoolean>;
                phases: z.ZodOptional<z.ZodArray<z.ZodObject<{
                    name: z.ZodString;
                    brief: z.ZodString;
                    resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
                }, z.core.$strict>>>;
                verifies: z.ZodOptional<z.ZodString>;
                maxRework: z.ZodOptional<z.ZodNumber>;
                followUp: z.ZodOptional<z.ZodObject<{
                    squadId: z.ZodString;
                    key: z.ZodString;
                    attempt: z.ZodNumber;
                    findingId: z.ZodString;
                }, z.core.$strict>>;
            }, z.core.$strict>>>;
            question: z.ZodOptional<z.ZodString>;
            target: z.ZodOptional<z.ZodString>;
            outcome: z.ZodOptional<z.ZodEnum<{
                blocked: "blocked";
                fail: "fail";
                partial: "partial";
                pass: "pass";
                ready: "ready";
            }>>;
            findings: z.ZodOptional<z.ZodArray<z.ZodObject<{
                id: z.ZodString;
                title: z.ZodString;
                detail: z.ZodString;
            }, z.core.$strict>>>;
            state: z.ZodOptional<z.ZodEnum<{
                done: "done";
                failed: "failed";
                "needs-decision": "needs-decision";
                progress: "progress";
                waiting: "waiting";
            }>>;
            waitingFor: z.ZodOptional<z.ZodString>;
            waitingOn: z.ZodOptional<z.ZodArray<z.ZodString>>;
            minutes: z.ZodOptional<z.ZodNumber>;
            waitOver: z.ZodOptional<z.ZodBoolean>;
            leftRunning: z.ZodOptional<z.ZodArray<z.ZodString>>;
            artifacts: z.ZodOptional<z.ZodArray<z.ZodObject<{
                kind: z.ZodEnum<{
                    after: "after";
                    before: "before";
                    file: "file";
                    measurement: "measurement";
                    screenshot: "screenshot";
                    test: "test";
                }>;
                label: z.ZodString;
                pair: z.ZodOptional<z.ZodString>;
                id: z.ZodUUID;
                name: z.ZodString;
                size: z.ZodNumber;
                mime: z.ZodEnum<{
                    "application/octet-stream": "application/octet-stream";
                    "image/jpeg": "image/jpeg";
                    "image/png": "image/png";
                    "image/webp": "image/webp";
                    "text/plain": "text/plain";
                }>;
            }, z.core.$strict>>>;
            requestedTask: z.ZodOptional<z.ZodString>;
            requestedTitle: z.ZodCatch<z.ZodOptional<z.ZodString>>;
        }, z.core.$strict>>>;
        idleSince: z.ZodOptional<z.ZodNumber>;
        parked: z.ZodOptional<z.ZodBoolean>;
        jobRunning: z.ZodOptional<z.ZodBoolean>;
        questionAnswered: z.ZodOptional<z.ZodLiteral<true>>;
        providerStall: z.ZodOptional<z.ZodObject<{
            since: z.ZodNumber;
            at: z.ZodNumber;
            error: z.ZodOptional<z.ZodString>;
            continuation: z.ZodOptional<z.ZodString>;
        }, z.core.$strip>>;
        requestedHelp: z.ZodOptional<z.ZodLiteral<true>>;
        fence: z.ZodString;
        profile: z.ZodObject<{
            name: z.ZodString;
            model: z.ZodString;
            worker: z.ZodOptional<z.ZodString>;
            target: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
                kind: z.ZodLiteral<"local">;
            }, z.core.$strip>, z.ZodObject<{
                kind: z.ZodLiteral<"auto">;
            }, z.core.$strip>, z.ZodObject<{
                kind: z.ZodLiteral<"node">;
                node: z.ZodString;
            }, z.core.$strip>], "kind">>;
            instructions: z.ZodOptional<z.ZodString>;
            limit: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strict>;
        prompt: z.ZodString;
        sessionId: z.ZodOptional<z.ZodString>;
        placed: z.ZodOptional<z.ZodObject<{
            nodeId: z.ZodString;
            directory: z.ZodString;
            name: z.ZodString;
        }, z.core.$strip>>;
        worker: z.ZodOptional<z.ZodString>;
        afterIdleId: z.ZodOptional<z.ZodString>;
        baseline: z.ZodOptional<z.ZodObject<{
            tokens: z.ZodNumber;
            cost: z.ZodNumber;
            missing: z.ZodBoolean;
        }, z.core.$strip>>;
        reportRequired: z.ZodOptional<z.ZodBoolean>;
        reportIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
        admitted: z.ZodDefault<z.ZodBoolean>;
        knowledgeAfter: z.ZodOptional<z.ZodNumber>;
        delivered: z.ZodOptional<z.ZodObject<{
            turn: z.ZodString;
            outcome: z.ZodObject<{
                state: z.ZodEnum<{
                    cancelled: "cancelled";
                    completed: "completed";
                    error: "error";
                }>;
                text: z.ZodString;
                errorMessage: z.ZodString;
                idleId: z.ZodOptional<z.ZodString>;
                context: z.ZodCatch<z.ZodOptional<z.ZodString>>;
                leftRunning: z.ZodOptional<z.ZodArray<z.ZodString>>;
            }, z.core.$strip>;
            usage: z.ZodOptional<z.ZodNullable<z.ZodObject<{
                cost: z.ZodNumber;
                input: z.ZodNumber;
                output: z.ZodNumber;
                reasoning: z.ZodNumber;
                cacheRead: z.ZodNumber;
                cacheWrite: z.ZodNumber;
            }, z.core.$strip>>>;
        }, z.core.$strip>>;
        claimedAt: z.ZodOptional<z.ZodNumber>;
        progressAt: z.ZodOptional<z.ZodNumber>;
        waitSince: z.ZodOptional<z.ZodNumber>;
        lastOutputAt: z.ZodOptional<z.ZodNumber>;
        stallAt: z.ZodOptional<z.ZodNumber>;
        stalls: z.ZodOptional<z.ZodNumber>;
        resolution: z.ZodOptional<z.ZodObject<{
            decision: z.ZodPreprocess<z.ZodEnum<{
                cancel: "cancel";
                close: "close";
                finish: "finish";
                retry: "retry";
            }>, unknown>;
            reason: z.ZodString;
        }, z.core.$strip>>;
    }, z.core.$strip>>;
    question: z.ZodOptional<z.ZodString>;
    answer: z.ZodOptional<z.ZodString>;
    summary: z.ZodOptional<z.ZodString>;
    evidence: z.ZodOptional<z.ZodArray<z.ZodString>>;
    source: z.ZodOptional<z.ZodString>;
    machine: z.ZodOptional<z.ZodNullable<z.ZodObject<{
        nodeId: z.ZodString;
        name: z.ZodString;
    }, z.core.$strip>>>;
    sessionId: z.ZodOptional<z.ZodString>;
    model: z.ZodOptional<z.ZodString>;
    attempts: z.ZodDefault<z.ZodNumber>;
    queuedAt: z.ZodOptional<z.ZodNumber>;
    startedAt: z.ZodOptional<z.ZodNumber>;
    finishedAt: z.ZodOptional<z.ZodNumber>;
    spent: z.ZodOptional<z.ZodObject<{
        tokens: z.ZodNumber;
        cost: z.ZodNumber;
        missing: z.ZodBoolean;
    }, z.core.$strip>>;
    accepted: z.ZodOptional<z.ZodBoolean>;
    closed: z.ZodOptional<z.ZodString>;
    outcome: z.ZodOptional<z.ZodEnum<{
        blocked: "blocked";
        fail: "fail";
        partial: "partial";
        pass: "pass";
        ready: "ready";
    }>>;
    findings: z.ZodOptional<z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        title: z.ZodString;
        detail: z.ZodString;
    }, z.core.$strict>>>;
    artifacts: z.ZodOptional<z.ZodArray<z.ZodObject<{
        kind: z.ZodEnum<{
            after: "after";
            before: "before";
            file: "file";
            measurement: "measurement";
            screenshot: "screenshot";
            test: "test";
        }>;
        label: z.ZodString;
        pair: z.ZodOptional<z.ZodString>;
        id: z.ZodUUID;
        name: z.ZodString;
        size: z.ZodNumber;
        mime: z.ZodEnum<{
            "application/octet-stream": "application/octet-stream";
            "image/jpeg": "image/jpeg";
            "image/png": "image/png";
            "image/webp": "image/webp";
            "text/plain": "text/plain";
        }>;
    }, z.core.$strict>>>;
    linkedFinding: z.ZodOptional<z.ZodObject<{
        id: z.ZodString;
        title: z.ZodString;
        detail: z.ZodString;
    }, z.core.$strict>>;
    history: z.ZodOptional<z.ZodArray<z.ZodObject<{
        requestedHelp: z.ZodOptional<z.ZodLiteral<true>>;
        attempt: z.ZodNumber;
        worker: z.ZodOptional<z.ZodString>;
        model: z.ZodString;
        startedAt: z.ZodOptional<z.ZodNumber>;
        finishedAt: z.ZodOptional<z.ZodNumber>;
        sessionId: z.ZodOptional<z.ZodString>;
        machine: z.ZodOptional<z.ZodString>;
        machineId: z.ZodOptional<z.ZodString>;
        phase: z.ZodOptional<z.ZodString>;
        reason: z.ZodOptional<z.ZodString>;
        spent: z.ZodOptional<z.ZodObject<{
            tokens: z.ZodNumber;
            cost: z.ZodNumber;
            missing: z.ZodBoolean;
        }, z.core.$strip>>;
        outcome: z.ZodOptional<z.ZodEnum<{
            blocked: "blocked";
            fail: "fail";
            partial: "partial";
            pass: "pass";
            ready: "ready";
        }>>;
        context: z.ZodCatch<z.ZodOptional<z.ZodString>>;
        report: z.ZodOptional<z.ZodObject<{
            decisions: z.ZodOptional<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
                key: z.ZodString;
                answer: z.ZodString;
            }, z.core.$strict>, z.ZodObject<{
                key: z.ZodString;
                attempt: z.ZodNumber;
                reason: z.ZodString;
                decision: z.ZodLiteral<"approve">;
                title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
            }, z.core.$strict>, z.ZodObject<{
                key: z.ZodString;
                attempt: z.ZodNumber;
                reason: z.ZodString;
                decision: z.ZodLiteral<"decline">;
            }, z.core.$strict>, z.ZodObject<{
                key: z.ZodString;
                reason: z.ZodString;
                decision: z.ZodEnum<{
                    accept: "accept";
                    cancel: "cancel";
                    close: "close";
                    retry: "retry";
                    rework: "rework";
                }>;
                dependents: z.ZodOptional<z.ZodEnum<{
                    cancel: "cancel";
                    start: "start";
                }>>;
            }, z.core.$strict>]>>>;
            result: z.ZodOptional<z.ZodObject<{
                conclusion: z.ZodEnum<{
                    met: "met";
                    "not met": "not met";
                    partly: "partly";
                }>;
                remaining: z.ZodOptional<z.ZodString>;
                decision: z.ZodOptional<z.ZodString>;
            }, z.core.$strict>>;
            summary: z.ZodString;
            evidence: z.ZodDefault<z.ZodArray<z.ZodString>>;
            knowledge: z.ZodDefault<z.ZodArray<z.ZodString>>;
            tasks: z.ZodDefault<z.ZodArray<z.ZodObject<{
                key: z.ZodString;
                brief: z.ZodString;
                authority: z.ZodOptional<z.ZodString>;
                role: z.ZodDefault<z.ZodString>;
                dependsOn: z.ZodDefault<z.ZodArray<z.ZodString>>;
                dependencyConditions: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodEnum<{
                    accepted: "accepted";
                    pass: "pass";
                    result: "result";
                }>>>;
                title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
                worker: z.ZodOptional<z.ZodString>;
                resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
                acceptance: z.ZodOptional<z.ZodString>;
                requireAcceptance: z.ZodOptional<z.ZodBoolean>;
                phases: z.ZodOptional<z.ZodArray<z.ZodObject<{
                    name: z.ZodString;
                    brief: z.ZodString;
                    resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
                }, z.core.$strict>>>;
                verifies: z.ZodOptional<z.ZodString>;
                maxRework: z.ZodOptional<z.ZodNumber>;
                followUp: z.ZodOptional<z.ZodObject<{
                    squadId: z.ZodString;
                    key: z.ZodString;
                    attempt: z.ZodNumber;
                    findingId: z.ZodString;
                }, z.core.$strict>>;
            }, z.core.$strict>>>;
            question: z.ZodOptional<z.ZodString>;
            target: z.ZodOptional<z.ZodString>;
            outcome: z.ZodOptional<z.ZodEnum<{
                blocked: "blocked";
                fail: "fail";
                partial: "partial";
                pass: "pass";
                ready: "ready";
            }>>;
            findings: z.ZodOptional<z.ZodArray<z.ZodObject<{
                id: z.ZodString;
                title: z.ZodString;
                detail: z.ZodString;
            }, z.core.$strict>>>;
            state: z.ZodOptional<z.ZodEnum<{
                done: "done";
                failed: "failed";
                "needs-decision": "needs-decision";
                progress: "progress";
                waiting: "waiting";
            }>>;
            waitingFor: z.ZodOptional<z.ZodString>;
            waitingOn: z.ZodOptional<z.ZodArray<z.ZodString>>;
            minutes: z.ZodOptional<z.ZodNumber>;
            waitOver: z.ZodOptional<z.ZodBoolean>;
            leftRunning: z.ZodOptional<z.ZodArray<z.ZodString>>;
            artifacts: z.ZodOptional<z.ZodArray<z.ZodObject<{
                kind: z.ZodEnum<{
                    after: "after";
                    before: "before";
                    file: "file";
                    measurement: "measurement";
                    screenshot: "screenshot";
                    test: "test";
                }>;
                label: z.ZodString;
                pair: z.ZodOptional<z.ZodString>;
                id: z.ZodUUID;
                name: z.ZodString;
                size: z.ZodNumber;
                mime: z.ZodEnum<{
                    "application/octet-stream": "application/octet-stream";
                    "image/jpeg": "image/jpeg";
                    "image/png": "image/png";
                    "image/webp": "image/webp";
                    "text/plain": "text/plain";
                }>;
            }, z.core.$strict>>>;
            requestedTask: z.ZodOptional<z.ZodString>;
            requestedTitle: z.ZodCatch<z.ZodOptional<z.ZodString>>;
        }, z.core.$strict>>;
        updates: z.ZodOptional<z.ZodArray<z.ZodObject<{
            decisions: z.ZodOptional<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
                key: z.ZodString;
                answer: z.ZodString;
            }, z.core.$strict>, z.ZodObject<{
                key: z.ZodString;
                attempt: z.ZodNumber;
                reason: z.ZodString;
                decision: z.ZodLiteral<"approve">;
                title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
            }, z.core.$strict>, z.ZodObject<{
                key: z.ZodString;
                attempt: z.ZodNumber;
                reason: z.ZodString;
                decision: z.ZodLiteral<"decline">;
            }, z.core.$strict>, z.ZodObject<{
                key: z.ZodString;
                reason: z.ZodString;
                decision: z.ZodEnum<{
                    accept: "accept";
                    cancel: "cancel";
                    close: "close";
                    retry: "retry";
                    rework: "rework";
                }>;
                dependents: z.ZodOptional<z.ZodEnum<{
                    cancel: "cancel";
                    start: "start";
                }>>;
            }, z.core.$strict>]>>>;
            result: z.ZodOptional<z.ZodObject<{
                conclusion: z.ZodEnum<{
                    met: "met";
                    "not met": "not met";
                    partly: "partly";
                }>;
                remaining: z.ZodOptional<z.ZodString>;
                decision: z.ZodOptional<z.ZodString>;
            }, z.core.$strict>>;
            summary: z.ZodString;
            evidence: z.ZodDefault<z.ZodArray<z.ZodString>>;
            knowledge: z.ZodDefault<z.ZodArray<z.ZodString>>;
            tasks: z.ZodDefault<z.ZodArray<z.ZodObject<{
                key: z.ZodString;
                brief: z.ZodString;
                authority: z.ZodOptional<z.ZodString>;
                role: z.ZodDefault<z.ZodString>;
                dependsOn: z.ZodDefault<z.ZodArray<z.ZodString>>;
                dependencyConditions: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodEnum<{
                    accepted: "accepted";
                    pass: "pass";
                    result: "result";
                }>>>;
                title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
                worker: z.ZodOptional<z.ZodString>;
                resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
                acceptance: z.ZodOptional<z.ZodString>;
                requireAcceptance: z.ZodOptional<z.ZodBoolean>;
                phases: z.ZodOptional<z.ZodArray<z.ZodObject<{
                    name: z.ZodString;
                    brief: z.ZodString;
                    resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
                }, z.core.$strict>>>;
                verifies: z.ZodOptional<z.ZodString>;
                maxRework: z.ZodOptional<z.ZodNumber>;
                followUp: z.ZodOptional<z.ZodObject<{
                    squadId: z.ZodString;
                    key: z.ZodString;
                    attempt: z.ZodNumber;
                    findingId: z.ZodString;
                }, z.core.$strict>>;
            }, z.core.$strict>>>;
            question: z.ZodOptional<z.ZodString>;
            target: z.ZodOptional<z.ZodString>;
            outcome: z.ZodOptional<z.ZodEnum<{
                blocked: "blocked";
                fail: "fail";
                partial: "partial";
                pass: "pass";
                ready: "ready";
            }>>;
            findings: z.ZodOptional<z.ZodArray<z.ZodObject<{
                id: z.ZodString;
                title: z.ZodString;
                detail: z.ZodString;
            }, z.core.$strict>>>;
            state: z.ZodOptional<z.ZodEnum<{
                done: "done";
                failed: "failed";
                "needs-decision": "needs-decision";
                progress: "progress";
                waiting: "waiting";
            }>>;
            waitingFor: z.ZodOptional<z.ZodString>;
            waitingOn: z.ZodOptional<z.ZodArray<z.ZodString>>;
            minutes: z.ZodOptional<z.ZodNumber>;
            waitOver: z.ZodOptional<z.ZodBoolean>;
            leftRunning: z.ZodOptional<z.ZodArray<z.ZodString>>;
            artifacts: z.ZodOptional<z.ZodArray<z.ZodObject<{
                kind: z.ZodEnum<{
                    after: "after";
                    before: "before";
                    file: "file";
                    measurement: "measurement";
                    screenshot: "screenshot";
                    test: "test";
                }>;
                label: z.ZodString;
                pair: z.ZodOptional<z.ZodString>;
                id: z.ZodUUID;
                name: z.ZodString;
                size: z.ZodNumber;
                mime: z.ZodEnum<{
                    "application/octet-stream": "application/octet-stream";
                    "image/jpeg": "image/jpeg";
                    "image/png": "image/png";
                    "image/webp": "image/webp";
                    "text/plain": "text/plain";
                }>;
            }, z.core.$strict>>>;
            requestedTask: z.ZodOptional<z.ZodString>;
            requestedTitle: z.ZodCatch<z.ZodOptional<z.ZodString>>;
        }, z.core.$strict>>>;
        lastReply: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>>;
    phaseIndex: z.ZodOptional<z.ZodNumber>;
    reworks: z.ZodOptional<z.ZodNumber>;
    escalated: z.ZodOptional<z.ZodBoolean>;
    continueAfterQuestion: z.ZodOptional<z.ZodBoolean>;
    legacyVerify: z.ZodOptional<z.ZodBoolean>;
    reason: z.ZodOptional<z.ZodString>;
    decisions: z.ZodOptional<z.ZodArray<z.ZodObject<{
        at: z.ZodNumber;
        by: z.ZodString;
        reason: z.ZodString;
        attempt: z.ZodNumber;
        action: z.ZodString;
    }, z.core.$strip>>>;
}, z.core.$strip>;
export declare const messageInput: z.ZodObject<{
    to: z.ZodUnion<readonly [z.ZodObject<{
        agent: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        task: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        role: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        group: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        tasks: z.ZodArray<z.ZodString>;
    }, z.core.$strict>]>;
    text: z.ZodString;
}, z.core.$strict>;
export declare const poolMessage: z.ZodObject<{
    to: z.ZodUnion<readonly [z.ZodObject<{
        agent: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        task: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        role: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        group: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        tasks: z.ZodArray<z.ZodString>;
    }, z.core.$strict>]>;
    text: z.ZodString;
    peer: z.ZodOptional<z.ZodObject<{
        squadId: z.ZodString;
        title: z.ZodString;
        incoming: z.ZodBoolean;
        answered: z.ZodOptional<z.ZodBoolean>;
        seen: z.ZodOptional<z.ZodBoolean>;
        sourceId: z.ZodOptional<z.ZodNumber>;
        leadReceipt: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>;
    id: z.ZodNumber;
    at: z.ZodNumber;
    from: z.ZodString;
    recipients: z.ZodArray<z.ZodString>;
    senderTask: z.ZodOptional<z.ZodString>;
    senderAttempt: z.ZodOptional<z.ZodNumber>;
    pending: z.ZodArray<z.ZodString>;
    addressed: z.ZodOptional<z.ZodArray<z.ZodObject<{
        key: z.ZodString;
        attempt: z.ZodNumber;
    }, z.core.$strip>>>;
    wakeDepth: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>;
export declare const poolMessages: z.ZodDefault<z.ZodArray<z.ZodObject<{
    to: z.ZodUnion<readonly [z.ZodObject<{
        agent: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        task: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        role: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        group: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        tasks: z.ZodArray<z.ZodString>;
    }, z.core.$strict>]>;
    text: z.ZodString;
    peer: z.ZodOptional<z.ZodObject<{
        squadId: z.ZodString;
        title: z.ZodString;
        incoming: z.ZodBoolean;
        answered: z.ZodOptional<z.ZodBoolean>;
        seen: z.ZodOptional<z.ZodBoolean>;
        sourceId: z.ZodOptional<z.ZodNumber>;
        leadReceipt: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>;
    id: z.ZodNumber;
    at: z.ZodNumber;
    from: z.ZodString;
    recipients: z.ZodArray<z.ZodString>;
    senderTask: z.ZodOptional<z.ZodString>;
    senderAttempt: z.ZodOptional<z.ZodNumber>;
    pending: z.ZodArray<z.ZodString>;
    addressed: z.ZodOptional<z.ZodArray<z.ZodObject<{
        key: z.ZodString;
        attempt: z.ZodNumber;
    }, z.core.$strip>>>;
    wakeDepth: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>>>;
export declare const poolSchema: z.ZodObject<{
    approvedModels: z.ZodArray<z.ZodString>;
    limit: z.ZodNumber;
    title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
    roles: z.ZodArray<z.ZodObject<{
        name: z.ZodString;
        model: z.ZodString;
        worker: z.ZodOptional<z.ZodString>;
        target: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
            kind: z.ZodLiteral<"local">;
        }, z.core.$strip>, z.ZodObject<{
            kind: z.ZodLiteral<"auto">;
        }, z.core.$strip>, z.ZodObject<{
            kind: z.ZodLiteral<"node">;
            node: z.ZodString;
        }, z.core.$strip>], "kind">>;
        instructions: z.ZodOptional<z.ZodString>;
        limit: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strict>>;
    authority: z.ZodOptional<z.ZodString>;
    instructions: z.ZodOptional<z.ZodArray<z.ZodString>>;
    requests: z.ZodOptional<z.ZodArray<z.ZodObject<{
        outcome: z.ZodString;
        authority: z.ZodString;
        batch: z.ZodNumber;
        result: z.ZodOptional<z.ZodObject<{
            conclusion: z.ZodEnum<{
                met: "met";
                "not met": "not met";
                partly: "partly";
            }>;
            remaining: z.ZodOptional<z.ZodString>;
            decision: z.ZodOptional<z.ZodString>;
            closures: z.ZodOptional<z.ZodArray<z.ZodObject<{
                key: z.ZodString;
                reason: z.ZodString;
            }, z.core.$strip>>>;
            summary: z.ZodString;
            evidence: z.ZodArray<z.ZodString>;
            at: z.ZodNumber;
            source: z.ZodEnum<{
                coordinator: "coordinator";
                records: "records";
            }>;
        }, z.core.$strict>>;
        emptyPasses: z.ZodOptional<z.ZodNumber>;
        passPending: z.ZodOptional<z.ZodBoolean>;
        demand: z.ZodOptional<z.ZodString>;
        passMessage: z.ZodOptional<z.ZodNumber>;
        instruction: z.ZodOptional<z.ZodString>;
        memberEvent: z.ZodOptional<z.ZodBoolean>;
        rejected: z.ZodOptional<z.ZodNumber>;
        passes: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strict>>>;
    batches: z.ZodOptional<z.ZodArray<z.ZodObject<{
        batch: z.ZodNumber;
        outcome: z.ZodString;
        authority: z.ZodOptional<z.ZodString>;
        result: z.ZodOptional<z.ZodObject<{
            conclusion: z.ZodEnum<{
                met: "met";
                "not met": "not met";
                partly: "partly";
            }>;
            remaining: z.ZodOptional<z.ZodString>;
            decision: z.ZodOptional<z.ZodString>;
            closures: z.ZodOptional<z.ZodArray<z.ZodObject<{
                key: z.ZodString;
                reason: z.ZodString;
            }, z.core.$strip>>>;
            summary: z.ZodString;
            evidence: z.ZodArray<z.ZodString>;
            at: z.ZodNumber;
            source: z.ZodEnum<{
                coordinator: "coordinator";
                records: "records";
            }>;
        }, z.core.$strict>>;
    }, z.core.$strip>>>;
    result: z.ZodOptional<z.ZodObject<{
        conclusion: z.ZodEnum<{
            met: "met";
            "not met": "not met";
            partly: "partly";
        }>;
        remaining: z.ZodOptional<z.ZodString>;
        decision: z.ZodOptional<z.ZodString>;
        closures: z.ZodOptional<z.ZodArray<z.ZodObject<{
            key: z.ZodString;
            reason: z.ZodString;
        }, z.core.$strip>>>;
        summary: z.ZodString;
        evidence: z.ZodArray<z.ZodString>;
        at: z.ZodNumber;
        source: z.ZodEnum<{
            coordinator: "coordinator";
            records: "records";
        }>;
    }, z.core.$strict>>;
    changedInstructions: z.ZodOptional<z.ZodBoolean>;
    roster: z.ZodOptional<z.ZodString>;
    questionAttempt: z.ZodOptional<z.ZodNumber>;
    peerQuestion: z.ZodOptional<z.ZodBoolean>;
    messageRevision: z.ZodOptional<z.ZodNumber>;
    inheritedRoles: z.ZodOptional<z.ZodArray<z.ZodString>>;
    stoppedTasks: z.ZodOptional<z.ZodArray<z.ZodObject<{
        key: z.ZodString;
        question: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>>;
    version: z.ZodLiteral<1>;
    poolId: z.ZodString;
    owner: z.ZodString;
    directory: z.ZodString;
    pid: z.ZodOptional<z.ZodNumber>;
    goal: z.ZodString;
    state: z.ZodEnum<{
        done: "done";
        paused: "paused";
        running: "running";
        stopped: "stopped";
        stopping: "stopping";
    }>;
    closedAt: z.ZodOptional<z.ZodNumber>;
    explicitVerification: z.ZodOptional<z.ZodLiteral<true>>;
    bindings: z.ZodOptional<z.ZodArray<z.ZodObject<{
        sessionId: z.ZodString;
        placed: z.ZodOptional<z.ZodObject<{
            nodeId: z.ZodString;
            directory: z.ZodString;
            name: z.ZodString;
        }, z.core.$strip>>;
        model: z.ZodString;
        idleId: z.ZodString;
        baseline: z.ZodOptional<z.ZodObject<{
            tokens: z.ZodNumber;
            cost: z.ZodNumber;
            missing: z.ZodBoolean;
        }, z.core.$strip>>;
        target: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
            kind: z.ZodLiteral<"local">;
        }, z.core.$strip>, z.ZodObject<{
            kind: z.ZodLiteral<"auto">;
        }, z.core.$strip>, z.ZodObject<{
            kind: z.ZodLiteral<"node">;
            node: z.ZodString;
        }, z.core.$strip>], "kind">>;
        name: z.ZodString;
    }, z.core.$strip>>>;
    revision: z.ZodNumber;
    tasks: z.ZodArray<z.ZodObject<{
        key: z.ZodString;
        brief: z.ZodString;
        authority: z.ZodOptional<z.ZodString>;
        role: z.ZodDefault<z.ZodString>;
        dependsOn: z.ZodDefault<z.ZodArray<z.ZodString>>;
        dependencyConditions: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodEnum<{
            accepted: "accepted";
            pass: "pass";
            result: "result";
        }>>>;
        title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
        worker: z.ZodOptional<z.ZodString>;
        resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
        acceptance: z.ZodOptional<z.ZodString>;
        requireAcceptance: z.ZodOptional<z.ZodBoolean>;
        phases: z.ZodOptional<z.ZodArray<z.ZodObject<{
            name: z.ZodString;
            brief: z.ZodString;
            resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
        }, z.core.$strict>>>;
        verifies: z.ZodOptional<z.ZodString>;
        maxRework: z.ZodOptional<z.ZodNumber>;
        followUp: z.ZodOptional<z.ZodObject<{
            squadId: z.ZodString;
            key: z.ZodString;
            attempt: z.ZodNumber;
            findingId: z.ZodString;
        }, z.core.$strict>>;
        providerRetry: z.ZodOptional<z.ZodEnum<{
            fresh: "fresh";
            resume: "resume";
        }>>;
        continuation: z.ZodOptional<z.ZodString>;
        batch: z.ZodOptional<z.ZodNumber>;
        firstEnding: z.ZodOptional<z.ZodObject<{
            state: z.ZodEnum<{
                blocked: "blocked";
                failed: "failed";
                finished: "finished";
                partial: "partial";
                silent: "silent";
                stopped: "stopped";
            }>;
            reason: z.ZodOptional<z.ZodString>;
        }, z.core.$strip>>;
        extraCorrections: z.ZodOptional<z.ZodNumber>;
        messageDepth: z.ZodOptional<z.ZodNumber>;
        replyTo: z.ZodOptional<z.ZodString>;
        replyAttempt: z.ZodOptional<z.ZodNumber>;
        state: z.ZodEnum<{
            blocked: "blocked";
            cancelled: "cancelled";
            done: "done";
            queued: "queued";
            running: "running";
        }>;
        attempt: z.ZodOptional<z.ZodObject<{
            report: z.ZodOptional<z.ZodObject<{
                decisions: z.ZodOptional<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
                    key: z.ZodString;
                    answer: z.ZodString;
                }, z.core.$strict>, z.ZodObject<{
                    key: z.ZodString;
                    attempt: z.ZodNumber;
                    reason: z.ZodString;
                    decision: z.ZodLiteral<"approve">;
                    title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
                }, z.core.$strict>, z.ZodObject<{
                    key: z.ZodString;
                    attempt: z.ZodNumber;
                    reason: z.ZodString;
                    decision: z.ZodLiteral<"decline">;
                }, z.core.$strict>, z.ZodObject<{
                    key: z.ZodString;
                    reason: z.ZodString;
                    decision: z.ZodEnum<{
                        accept: "accept";
                        cancel: "cancel";
                        close: "close";
                        retry: "retry";
                        rework: "rework";
                    }>;
                    dependents: z.ZodOptional<z.ZodEnum<{
                        cancel: "cancel";
                        start: "start";
                    }>>;
                }, z.core.$strict>]>>>;
                result: z.ZodOptional<z.ZodObject<{
                    conclusion: z.ZodEnum<{
                        met: "met";
                        "not met": "not met";
                        partly: "partly";
                    }>;
                    remaining: z.ZodOptional<z.ZodString>;
                    decision: z.ZodOptional<z.ZodString>;
                }, z.core.$strict>>;
                summary: z.ZodString;
                evidence: z.ZodDefault<z.ZodArray<z.ZodString>>;
                knowledge: z.ZodDefault<z.ZodArray<z.ZodString>>;
                tasks: z.ZodDefault<z.ZodArray<z.ZodObject<{
                    key: z.ZodString;
                    brief: z.ZodString;
                    authority: z.ZodOptional<z.ZodString>;
                    role: z.ZodDefault<z.ZodString>;
                    dependsOn: z.ZodDefault<z.ZodArray<z.ZodString>>;
                    dependencyConditions: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodEnum<{
                        accepted: "accepted";
                        pass: "pass";
                        result: "result";
                    }>>>;
                    title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
                    worker: z.ZodOptional<z.ZodString>;
                    resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
                    acceptance: z.ZodOptional<z.ZodString>;
                    requireAcceptance: z.ZodOptional<z.ZodBoolean>;
                    phases: z.ZodOptional<z.ZodArray<z.ZodObject<{
                        name: z.ZodString;
                        brief: z.ZodString;
                        resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
                    }, z.core.$strict>>>;
                    verifies: z.ZodOptional<z.ZodString>;
                    maxRework: z.ZodOptional<z.ZodNumber>;
                    followUp: z.ZodOptional<z.ZodObject<{
                        squadId: z.ZodString;
                        key: z.ZodString;
                        attempt: z.ZodNumber;
                        findingId: z.ZodString;
                    }, z.core.$strict>>;
                }, z.core.$strict>>>;
                question: z.ZodOptional<z.ZodString>;
                target: z.ZodOptional<z.ZodString>;
                outcome: z.ZodOptional<z.ZodEnum<{
                    blocked: "blocked";
                    fail: "fail";
                    partial: "partial";
                    pass: "pass";
                    ready: "ready";
                }>>;
                findings: z.ZodOptional<z.ZodArray<z.ZodObject<{
                    id: z.ZodString;
                    title: z.ZodString;
                    detail: z.ZodString;
                }, z.core.$strict>>>;
                state: z.ZodOptional<z.ZodEnum<{
                    done: "done";
                    failed: "failed";
                    "needs-decision": "needs-decision";
                    progress: "progress";
                    waiting: "waiting";
                }>>;
                waitingFor: z.ZodOptional<z.ZodString>;
                waitingOn: z.ZodOptional<z.ZodArray<z.ZodString>>;
                minutes: z.ZodOptional<z.ZodNumber>;
                waitOver: z.ZodOptional<z.ZodBoolean>;
                leftRunning: z.ZodOptional<z.ZodArray<z.ZodString>>;
                artifacts: z.ZodOptional<z.ZodArray<z.ZodObject<{
                    kind: z.ZodEnum<{
                        after: "after";
                        before: "before";
                        file: "file";
                        measurement: "measurement";
                        screenshot: "screenshot";
                        test: "test";
                    }>;
                    label: z.ZodString;
                    pair: z.ZodOptional<z.ZodString>;
                    id: z.ZodUUID;
                    name: z.ZodString;
                    size: z.ZodNumber;
                    mime: z.ZodEnum<{
                        "application/octet-stream": "application/octet-stream";
                        "image/jpeg": "image/jpeg";
                        "image/png": "image/png";
                        "image/webp": "image/webp";
                        "text/plain": "text/plain";
                    }>;
                }, z.core.$strict>>>;
                requestedTask: z.ZodOptional<z.ZodString>;
                requestedTitle: z.ZodCatch<z.ZodOptional<z.ZodString>>;
            }, z.core.$strict>>;
            updates: z.ZodOptional<z.ZodArray<z.ZodObject<{
                decisions: z.ZodOptional<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
                    key: z.ZodString;
                    answer: z.ZodString;
                }, z.core.$strict>, z.ZodObject<{
                    key: z.ZodString;
                    attempt: z.ZodNumber;
                    reason: z.ZodString;
                    decision: z.ZodLiteral<"approve">;
                    title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
                }, z.core.$strict>, z.ZodObject<{
                    key: z.ZodString;
                    attempt: z.ZodNumber;
                    reason: z.ZodString;
                    decision: z.ZodLiteral<"decline">;
                }, z.core.$strict>, z.ZodObject<{
                    key: z.ZodString;
                    reason: z.ZodString;
                    decision: z.ZodEnum<{
                        accept: "accept";
                        cancel: "cancel";
                        close: "close";
                        retry: "retry";
                        rework: "rework";
                    }>;
                    dependents: z.ZodOptional<z.ZodEnum<{
                        cancel: "cancel";
                        start: "start";
                    }>>;
                }, z.core.$strict>]>>>;
                result: z.ZodOptional<z.ZodObject<{
                    conclusion: z.ZodEnum<{
                        met: "met";
                        "not met": "not met";
                        partly: "partly";
                    }>;
                    remaining: z.ZodOptional<z.ZodString>;
                    decision: z.ZodOptional<z.ZodString>;
                }, z.core.$strict>>;
                summary: z.ZodString;
                evidence: z.ZodDefault<z.ZodArray<z.ZodString>>;
                knowledge: z.ZodDefault<z.ZodArray<z.ZodString>>;
                tasks: z.ZodDefault<z.ZodArray<z.ZodObject<{
                    key: z.ZodString;
                    brief: z.ZodString;
                    authority: z.ZodOptional<z.ZodString>;
                    role: z.ZodDefault<z.ZodString>;
                    dependsOn: z.ZodDefault<z.ZodArray<z.ZodString>>;
                    dependencyConditions: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodEnum<{
                        accepted: "accepted";
                        pass: "pass";
                        result: "result";
                    }>>>;
                    title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
                    worker: z.ZodOptional<z.ZodString>;
                    resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
                    acceptance: z.ZodOptional<z.ZodString>;
                    requireAcceptance: z.ZodOptional<z.ZodBoolean>;
                    phases: z.ZodOptional<z.ZodArray<z.ZodObject<{
                        name: z.ZodString;
                        brief: z.ZodString;
                        resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
                    }, z.core.$strict>>>;
                    verifies: z.ZodOptional<z.ZodString>;
                    maxRework: z.ZodOptional<z.ZodNumber>;
                    followUp: z.ZodOptional<z.ZodObject<{
                        squadId: z.ZodString;
                        key: z.ZodString;
                        attempt: z.ZodNumber;
                        findingId: z.ZodString;
                    }, z.core.$strict>>;
                }, z.core.$strict>>>;
                question: z.ZodOptional<z.ZodString>;
                target: z.ZodOptional<z.ZodString>;
                outcome: z.ZodOptional<z.ZodEnum<{
                    blocked: "blocked";
                    fail: "fail";
                    partial: "partial";
                    pass: "pass";
                    ready: "ready";
                }>>;
                findings: z.ZodOptional<z.ZodArray<z.ZodObject<{
                    id: z.ZodString;
                    title: z.ZodString;
                    detail: z.ZodString;
                }, z.core.$strict>>>;
                state: z.ZodOptional<z.ZodEnum<{
                    done: "done";
                    failed: "failed";
                    "needs-decision": "needs-decision";
                    progress: "progress";
                    waiting: "waiting";
                }>>;
                waitingFor: z.ZodOptional<z.ZodString>;
                waitingOn: z.ZodOptional<z.ZodArray<z.ZodString>>;
                minutes: z.ZodOptional<z.ZodNumber>;
                waitOver: z.ZodOptional<z.ZodBoolean>;
                leftRunning: z.ZodOptional<z.ZodArray<z.ZodString>>;
                artifacts: z.ZodOptional<z.ZodArray<z.ZodObject<{
                    kind: z.ZodEnum<{
                        after: "after";
                        before: "before";
                        file: "file";
                        measurement: "measurement";
                        screenshot: "screenshot";
                        test: "test";
                    }>;
                    label: z.ZodString;
                    pair: z.ZodOptional<z.ZodString>;
                    id: z.ZodUUID;
                    name: z.ZodString;
                    size: z.ZodNumber;
                    mime: z.ZodEnum<{
                        "application/octet-stream": "application/octet-stream";
                        "image/jpeg": "image/jpeg";
                        "image/png": "image/png";
                        "image/webp": "image/webp";
                        "text/plain": "text/plain";
                    }>;
                }, z.core.$strict>>>;
                requestedTask: z.ZodOptional<z.ZodString>;
                requestedTitle: z.ZodCatch<z.ZodOptional<z.ZodString>>;
            }, z.core.$strict>>>;
            idleSince: z.ZodOptional<z.ZodNumber>;
            parked: z.ZodOptional<z.ZodBoolean>;
            jobRunning: z.ZodOptional<z.ZodBoolean>;
            questionAnswered: z.ZodOptional<z.ZodLiteral<true>>;
            providerStall: z.ZodOptional<z.ZodObject<{
                since: z.ZodNumber;
                at: z.ZodNumber;
                error: z.ZodOptional<z.ZodString>;
                continuation: z.ZodOptional<z.ZodString>;
            }, z.core.$strip>>;
            requestedHelp: z.ZodOptional<z.ZodLiteral<true>>;
            fence: z.ZodString;
            profile: z.ZodObject<{
                name: z.ZodString;
                model: z.ZodString;
                worker: z.ZodOptional<z.ZodString>;
                target: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
                    kind: z.ZodLiteral<"local">;
                }, z.core.$strip>, z.ZodObject<{
                    kind: z.ZodLiteral<"auto">;
                }, z.core.$strip>, z.ZodObject<{
                    kind: z.ZodLiteral<"node">;
                    node: z.ZodString;
                }, z.core.$strip>], "kind">>;
                instructions: z.ZodOptional<z.ZodString>;
                limit: z.ZodOptional<z.ZodNumber>;
            }, z.core.$strict>;
            prompt: z.ZodString;
            sessionId: z.ZodOptional<z.ZodString>;
            placed: z.ZodOptional<z.ZodObject<{
                nodeId: z.ZodString;
                directory: z.ZodString;
                name: z.ZodString;
            }, z.core.$strip>>;
            worker: z.ZodOptional<z.ZodString>;
            afterIdleId: z.ZodOptional<z.ZodString>;
            baseline: z.ZodOptional<z.ZodObject<{
                tokens: z.ZodNumber;
                cost: z.ZodNumber;
                missing: z.ZodBoolean;
            }, z.core.$strip>>;
            reportRequired: z.ZodOptional<z.ZodBoolean>;
            reportIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
            admitted: z.ZodDefault<z.ZodBoolean>;
            knowledgeAfter: z.ZodOptional<z.ZodNumber>;
            delivered: z.ZodOptional<z.ZodObject<{
                turn: z.ZodString;
                outcome: z.ZodObject<{
                    state: z.ZodEnum<{
                        cancelled: "cancelled";
                        completed: "completed";
                        error: "error";
                    }>;
                    text: z.ZodString;
                    errorMessage: z.ZodString;
                    idleId: z.ZodOptional<z.ZodString>;
                    context: z.ZodCatch<z.ZodOptional<z.ZodString>>;
                    leftRunning: z.ZodOptional<z.ZodArray<z.ZodString>>;
                }, z.core.$strip>;
                usage: z.ZodOptional<z.ZodNullable<z.ZodObject<{
                    cost: z.ZodNumber;
                    input: z.ZodNumber;
                    output: z.ZodNumber;
                    reasoning: z.ZodNumber;
                    cacheRead: z.ZodNumber;
                    cacheWrite: z.ZodNumber;
                }, z.core.$strip>>>;
            }, z.core.$strip>>;
            claimedAt: z.ZodOptional<z.ZodNumber>;
            progressAt: z.ZodOptional<z.ZodNumber>;
            waitSince: z.ZodOptional<z.ZodNumber>;
            lastOutputAt: z.ZodOptional<z.ZodNumber>;
            stallAt: z.ZodOptional<z.ZodNumber>;
            stalls: z.ZodOptional<z.ZodNumber>;
            resolution: z.ZodOptional<z.ZodObject<{
                decision: z.ZodPreprocess<z.ZodEnum<{
                    cancel: "cancel";
                    close: "close";
                    finish: "finish";
                    retry: "retry";
                }>, unknown>;
                reason: z.ZodString;
            }, z.core.$strip>>;
        }, z.core.$strip>>;
        question: z.ZodOptional<z.ZodString>;
        answer: z.ZodOptional<z.ZodString>;
        summary: z.ZodOptional<z.ZodString>;
        evidence: z.ZodOptional<z.ZodArray<z.ZodString>>;
        source: z.ZodOptional<z.ZodString>;
        machine: z.ZodOptional<z.ZodNullable<z.ZodObject<{
            nodeId: z.ZodString;
            name: z.ZodString;
        }, z.core.$strip>>>;
        sessionId: z.ZodOptional<z.ZodString>;
        model: z.ZodOptional<z.ZodString>;
        attempts: z.ZodDefault<z.ZodNumber>;
        queuedAt: z.ZodOptional<z.ZodNumber>;
        startedAt: z.ZodOptional<z.ZodNumber>;
        finishedAt: z.ZodOptional<z.ZodNumber>;
        spent: z.ZodOptional<z.ZodObject<{
            tokens: z.ZodNumber;
            cost: z.ZodNumber;
            missing: z.ZodBoolean;
        }, z.core.$strip>>;
        accepted: z.ZodOptional<z.ZodBoolean>;
        closed: z.ZodOptional<z.ZodString>;
        outcome: z.ZodOptional<z.ZodEnum<{
            blocked: "blocked";
            fail: "fail";
            partial: "partial";
            pass: "pass";
            ready: "ready";
        }>>;
        findings: z.ZodOptional<z.ZodArray<z.ZodObject<{
            id: z.ZodString;
            title: z.ZodString;
            detail: z.ZodString;
        }, z.core.$strict>>>;
        artifacts: z.ZodOptional<z.ZodArray<z.ZodObject<{
            kind: z.ZodEnum<{
                after: "after";
                before: "before";
                file: "file";
                measurement: "measurement";
                screenshot: "screenshot";
                test: "test";
            }>;
            label: z.ZodString;
            pair: z.ZodOptional<z.ZodString>;
            id: z.ZodUUID;
            name: z.ZodString;
            size: z.ZodNumber;
            mime: z.ZodEnum<{
                "application/octet-stream": "application/octet-stream";
                "image/jpeg": "image/jpeg";
                "image/png": "image/png";
                "image/webp": "image/webp";
                "text/plain": "text/plain";
            }>;
        }, z.core.$strict>>>;
        linkedFinding: z.ZodOptional<z.ZodObject<{
            id: z.ZodString;
            title: z.ZodString;
            detail: z.ZodString;
        }, z.core.$strict>>;
        history: z.ZodOptional<z.ZodArray<z.ZodObject<{
            requestedHelp: z.ZodOptional<z.ZodLiteral<true>>;
            attempt: z.ZodNumber;
            worker: z.ZodOptional<z.ZodString>;
            model: z.ZodString;
            startedAt: z.ZodOptional<z.ZodNumber>;
            finishedAt: z.ZodOptional<z.ZodNumber>;
            sessionId: z.ZodOptional<z.ZodString>;
            machine: z.ZodOptional<z.ZodString>;
            machineId: z.ZodOptional<z.ZodString>;
            phase: z.ZodOptional<z.ZodString>;
            reason: z.ZodOptional<z.ZodString>;
            spent: z.ZodOptional<z.ZodObject<{
                tokens: z.ZodNumber;
                cost: z.ZodNumber;
                missing: z.ZodBoolean;
            }, z.core.$strip>>;
            outcome: z.ZodOptional<z.ZodEnum<{
                blocked: "blocked";
                fail: "fail";
                partial: "partial";
                pass: "pass";
                ready: "ready";
            }>>;
            context: z.ZodCatch<z.ZodOptional<z.ZodString>>;
            report: z.ZodOptional<z.ZodObject<{
                decisions: z.ZodOptional<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
                    key: z.ZodString;
                    answer: z.ZodString;
                }, z.core.$strict>, z.ZodObject<{
                    key: z.ZodString;
                    attempt: z.ZodNumber;
                    reason: z.ZodString;
                    decision: z.ZodLiteral<"approve">;
                    title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
                }, z.core.$strict>, z.ZodObject<{
                    key: z.ZodString;
                    attempt: z.ZodNumber;
                    reason: z.ZodString;
                    decision: z.ZodLiteral<"decline">;
                }, z.core.$strict>, z.ZodObject<{
                    key: z.ZodString;
                    reason: z.ZodString;
                    decision: z.ZodEnum<{
                        accept: "accept";
                        cancel: "cancel";
                        close: "close";
                        retry: "retry";
                        rework: "rework";
                    }>;
                    dependents: z.ZodOptional<z.ZodEnum<{
                        cancel: "cancel";
                        start: "start";
                    }>>;
                }, z.core.$strict>]>>>;
                result: z.ZodOptional<z.ZodObject<{
                    conclusion: z.ZodEnum<{
                        met: "met";
                        "not met": "not met";
                        partly: "partly";
                    }>;
                    remaining: z.ZodOptional<z.ZodString>;
                    decision: z.ZodOptional<z.ZodString>;
                }, z.core.$strict>>;
                summary: z.ZodString;
                evidence: z.ZodDefault<z.ZodArray<z.ZodString>>;
                knowledge: z.ZodDefault<z.ZodArray<z.ZodString>>;
                tasks: z.ZodDefault<z.ZodArray<z.ZodObject<{
                    key: z.ZodString;
                    brief: z.ZodString;
                    authority: z.ZodOptional<z.ZodString>;
                    role: z.ZodDefault<z.ZodString>;
                    dependsOn: z.ZodDefault<z.ZodArray<z.ZodString>>;
                    dependencyConditions: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodEnum<{
                        accepted: "accepted";
                        pass: "pass";
                        result: "result";
                    }>>>;
                    title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
                    worker: z.ZodOptional<z.ZodString>;
                    resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
                    acceptance: z.ZodOptional<z.ZodString>;
                    requireAcceptance: z.ZodOptional<z.ZodBoolean>;
                    phases: z.ZodOptional<z.ZodArray<z.ZodObject<{
                        name: z.ZodString;
                        brief: z.ZodString;
                        resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
                    }, z.core.$strict>>>;
                    verifies: z.ZodOptional<z.ZodString>;
                    maxRework: z.ZodOptional<z.ZodNumber>;
                    followUp: z.ZodOptional<z.ZodObject<{
                        squadId: z.ZodString;
                        key: z.ZodString;
                        attempt: z.ZodNumber;
                        findingId: z.ZodString;
                    }, z.core.$strict>>;
                }, z.core.$strict>>>;
                question: z.ZodOptional<z.ZodString>;
                target: z.ZodOptional<z.ZodString>;
                outcome: z.ZodOptional<z.ZodEnum<{
                    blocked: "blocked";
                    fail: "fail";
                    partial: "partial";
                    pass: "pass";
                    ready: "ready";
                }>>;
                findings: z.ZodOptional<z.ZodArray<z.ZodObject<{
                    id: z.ZodString;
                    title: z.ZodString;
                    detail: z.ZodString;
                }, z.core.$strict>>>;
                state: z.ZodOptional<z.ZodEnum<{
                    done: "done";
                    failed: "failed";
                    "needs-decision": "needs-decision";
                    progress: "progress";
                    waiting: "waiting";
                }>>;
                waitingFor: z.ZodOptional<z.ZodString>;
                waitingOn: z.ZodOptional<z.ZodArray<z.ZodString>>;
                minutes: z.ZodOptional<z.ZodNumber>;
                waitOver: z.ZodOptional<z.ZodBoolean>;
                leftRunning: z.ZodOptional<z.ZodArray<z.ZodString>>;
                artifacts: z.ZodOptional<z.ZodArray<z.ZodObject<{
                    kind: z.ZodEnum<{
                        after: "after";
                        before: "before";
                        file: "file";
                        measurement: "measurement";
                        screenshot: "screenshot";
                        test: "test";
                    }>;
                    label: z.ZodString;
                    pair: z.ZodOptional<z.ZodString>;
                    id: z.ZodUUID;
                    name: z.ZodString;
                    size: z.ZodNumber;
                    mime: z.ZodEnum<{
                        "application/octet-stream": "application/octet-stream";
                        "image/jpeg": "image/jpeg";
                        "image/png": "image/png";
                        "image/webp": "image/webp";
                        "text/plain": "text/plain";
                    }>;
                }, z.core.$strict>>>;
                requestedTask: z.ZodOptional<z.ZodString>;
                requestedTitle: z.ZodCatch<z.ZodOptional<z.ZodString>>;
            }, z.core.$strict>>;
            updates: z.ZodOptional<z.ZodArray<z.ZodObject<{
                decisions: z.ZodOptional<z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
                    key: z.ZodString;
                    answer: z.ZodString;
                }, z.core.$strict>, z.ZodObject<{
                    key: z.ZodString;
                    attempt: z.ZodNumber;
                    reason: z.ZodString;
                    decision: z.ZodLiteral<"approve">;
                    title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
                }, z.core.$strict>, z.ZodObject<{
                    key: z.ZodString;
                    attempt: z.ZodNumber;
                    reason: z.ZodString;
                    decision: z.ZodLiteral<"decline">;
                }, z.core.$strict>, z.ZodObject<{
                    key: z.ZodString;
                    reason: z.ZodString;
                    decision: z.ZodEnum<{
                        accept: "accept";
                        cancel: "cancel";
                        close: "close";
                        retry: "retry";
                        rework: "rework";
                    }>;
                    dependents: z.ZodOptional<z.ZodEnum<{
                        cancel: "cancel";
                        start: "start";
                    }>>;
                }, z.core.$strict>]>>>;
                result: z.ZodOptional<z.ZodObject<{
                    conclusion: z.ZodEnum<{
                        met: "met";
                        "not met": "not met";
                        partly: "partly";
                    }>;
                    remaining: z.ZodOptional<z.ZodString>;
                    decision: z.ZodOptional<z.ZodString>;
                }, z.core.$strict>>;
                summary: z.ZodString;
                evidence: z.ZodDefault<z.ZodArray<z.ZodString>>;
                knowledge: z.ZodDefault<z.ZodArray<z.ZodString>>;
                tasks: z.ZodDefault<z.ZodArray<z.ZodObject<{
                    key: z.ZodString;
                    brief: z.ZodString;
                    authority: z.ZodOptional<z.ZodString>;
                    role: z.ZodDefault<z.ZodString>;
                    dependsOn: z.ZodDefault<z.ZodArray<z.ZodString>>;
                    dependencyConditions: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodEnum<{
                        accepted: "accepted";
                        pass: "pass";
                        result: "result";
                    }>>>;
                    title: z.ZodCatch<z.ZodOptional<z.ZodString>>;
                    worker: z.ZodOptional<z.ZodString>;
                    resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
                    acceptance: z.ZodOptional<z.ZodString>;
                    requireAcceptance: z.ZodOptional<z.ZodBoolean>;
                    phases: z.ZodOptional<z.ZodArray<z.ZodObject<{
                        name: z.ZodString;
                        brief: z.ZodString;
                        resources: z.ZodDefault<z.ZodArray<z.ZodString>>;
                    }, z.core.$strict>>>;
                    verifies: z.ZodOptional<z.ZodString>;
                    maxRework: z.ZodOptional<z.ZodNumber>;
                    followUp: z.ZodOptional<z.ZodObject<{
                        squadId: z.ZodString;
                        key: z.ZodString;
                        attempt: z.ZodNumber;
                        findingId: z.ZodString;
                    }, z.core.$strict>>;
                }, z.core.$strict>>>;
                question: z.ZodOptional<z.ZodString>;
                target: z.ZodOptional<z.ZodString>;
                outcome: z.ZodOptional<z.ZodEnum<{
                    blocked: "blocked";
                    fail: "fail";
                    partial: "partial";
                    pass: "pass";
                    ready: "ready";
                }>>;
                findings: z.ZodOptional<z.ZodArray<z.ZodObject<{
                    id: z.ZodString;
                    title: z.ZodString;
                    detail: z.ZodString;
                }, z.core.$strict>>>;
                state: z.ZodOptional<z.ZodEnum<{
                    done: "done";
                    failed: "failed";
                    "needs-decision": "needs-decision";
                    progress: "progress";
                    waiting: "waiting";
                }>>;
                waitingFor: z.ZodOptional<z.ZodString>;
                waitingOn: z.ZodOptional<z.ZodArray<z.ZodString>>;
                minutes: z.ZodOptional<z.ZodNumber>;
                waitOver: z.ZodOptional<z.ZodBoolean>;
                leftRunning: z.ZodOptional<z.ZodArray<z.ZodString>>;
                artifacts: z.ZodOptional<z.ZodArray<z.ZodObject<{
                    kind: z.ZodEnum<{
                        after: "after";
                        before: "before";
                        file: "file";
                        measurement: "measurement";
                        screenshot: "screenshot";
                        test: "test";
                    }>;
                    label: z.ZodString;
                    pair: z.ZodOptional<z.ZodString>;
                    id: z.ZodUUID;
                    name: z.ZodString;
                    size: z.ZodNumber;
                    mime: z.ZodEnum<{
                        "application/octet-stream": "application/octet-stream";
                        "image/jpeg": "image/jpeg";
                        "image/png": "image/png";
                        "image/webp": "image/webp";
                        "text/plain": "text/plain";
                    }>;
                }, z.core.$strict>>>;
                requestedTask: z.ZodOptional<z.ZodString>;
                requestedTitle: z.ZodCatch<z.ZodOptional<z.ZodString>>;
            }, z.core.$strict>>>;
            lastReply: z.ZodOptional<z.ZodString>;
        }, z.core.$strip>>>;
        phaseIndex: z.ZodOptional<z.ZodNumber>;
        reworks: z.ZodOptional<z.ZodNumber>;
        escalated: z.ZodOptional<z.ZodBoolean>;
        continueAfterQuestion: z.ZodOptional<z.ZodBoolean>;
        legacyVerify: z.ZodOptional<z.ZodBoolean>;
        reason: z.ZodOptional<z.ZodString>;
        decisions: z.ZodOptional<z.ZodArray<z.ZodObject<{
            at: z.ZodNumber;
            by: z.ZodString;
            reason: z.ZodString;
            attempt: z.ZodNumber;
            action: z.ZodString;
        }, z.core.$strip>>>;
    }, z.core.$strip>>;
    knowledge: z.ZodArray<z.ZodObject<{
        source: z.ZodString;
        text: z.ZodString;
        sessionId: z.ZodOptional<z.ZodString>;
        attempt: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    knowledgeNewest: z.ZodOptional<z.ZodNumber>;
    messages: z.ZodDefault<z.ZodArray<z.ZodObject<{
        to: z.ZodUnion<readonly [z.ZodObject<{
            agent: z.ZodString;
        }, z.core.$strict>, z.ZodObject<{
            task: z.ZodString;
        }, z.core.$strict>, z.ZodObject<{
            role: z.ZodString;
        }, z.core.$strict>, z.ZodObject<{
            group: z.ZodString;
        }, z.core.$strict>, z.ZodObject<{
            tasks: z.ZodArray<z.ZodString>;
        }, z.core.$strict>]>;
        text: z.ZodString;
        peer: z.ZodOptional<z.ZodObject<{
            squadId: z.ZodString;
            title: z.ZodString;
            incoming: z.ZodBoolean;
            answered: z.ZodOptional<z.ZodBoolean>;
            seen: z.ZodOptional<z.ZodBoolean>;
            sourceId: z.ZodOptional<z.ZodNumber>;
            leadReceipt: z.ZodOptional<z.ZodString>;
        }, z.core.$strip>>;
        id: z.ZodNumber;
        at: z.ZodNumber;
        from: z.ZodString;
        recipients: z.ZodArray<z.ZodString>;
        senderTask: z.ZodOptional<z.ZodString>;
        senderAttempt: z.ZodOptional<z.ZodNumber>;
        pending: z.ZodArray<z.ZodString>;
        addressed: z.ZodOptional<z.ZodArray<z.ZodObject<{
            key: z.ZodString;
            attempt: z.ZodNumber;
        }, z.core.$strip>>>;
        wakeDepth: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strict>>>;
    outbox: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        kind: z.ZodEnum<{
            question: "question";
            result: "result";
            stall: "stall";
        }>;
        key: z.ZodOptional<z.ZodString>;
        text: z.ZodString;
        stoppingSquad: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>;
}, z.core.$strict>;
export type Report = z.infer<typeof saved>;
export type Pool = z.infer<typeof poolSchema>;
export type Item = Pool['tasks'][number];
export type Usage = z.infer<typeof usage>;
export type Spent = z.infer<typeof spent>;
export type Attempt = z.infer<typeof attempt>;
export type Task = z.infer<typeof task>;
export type Profile = z.infer<typeof profile>;
export {};
