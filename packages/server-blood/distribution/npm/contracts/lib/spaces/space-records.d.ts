import { z } from 'zod';
export declare const domainSchema: z.ZodString;
export declare const networkSchema: z.ZodObject<{
    mode: z.ZodEnum<{
        allowlist: "allowlist";
        open: "open";
    }>;
    domains: z.ZodDefault<z.ZodArray<z.ZodString>>;
}, z.core.$strip>;
export declare const providerIdSchema: z.ZodString;
export declare const secretSourceSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{
    kind: z.ZodLiteral<"env">;
    name: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"typed">;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"stored">;
    integration: z.ZodString;
}, z.core.$strict>], "kind">;
export declare const grantSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{
    kind: z.ZodLiteral<"model">;
    id: z.ZodString;
    provider: z.ZodString;
    upstream: z.ZodString;
    header: z.ZodString;
    source: z.ZodDiscriminatedUnion<[z.ZodObject<{
        kind: z.ZodLiteral<"env">;
        name: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"typed">;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"stored">;
        integration: z.ZodString;
    }, z.core.$strict>], "kind">;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"domain">;
    id: z.ZodString;
    upstream: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"login">;
    id: z.ZodString;
    provider: z.ZodString;
    method: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"custom">;
    id: z.ZodString;
    provider: z.ZodString;
}, z.core.$strict>], "kind">;
declare const recordSchema: z.ZodObject<{
    version: z.ZodLiteral<1>;
    placeId: z.ZodDefault<z.ZodString>;
    name: z.ZodDefault<z.ZodNullable<z.ZodString>>;
    taskTitle: z.ZodDefault<z.ZodNullable<z.ZodObject<{
        title: z.ZodString;
        by: z.ZodEnum<{
            agent: "agent";
            user: "user";
        }>;
    }, z.core.$strip>>>;
    created: z.ZodDefault<z.ZodNullable<z.ZodString>>;
    network: z.ZodObject<{
        mode: z.ZodEnum<{
            allowlist: "allowlist";
            open: "open";
        }>;
        domains: z.ZodDefault<z.ZodArray<z.ZodString>>;
    }, z.core.$strip>;
    repository: z.ZodDefault<z.ZodNullable<z.ZodString>>;
    spacePath: z.ZodDefault<z.ZodNullable<z.ZodString>>;
    projectPath: z.ZodDefault<z.ZodNullable<z.ZodString>>;
    base: z.ZodDefault<z.ZodNullable<z.ZodString>>;
    history: z.ZodDefault<z.ZodEnum<{
        already_complete: "already_complete";
        failed: "failed";
        host_shallow: "host_shallow";
        pending: "pending";
        sent: "sent";
    }>>;
    grants: z.ZodDefault<z.ZodArray<z.ZodDiscriminatedUnion<[z.ZodObject<{
        kind: z.ZodLiteral<"model">;
        id: z.ZodString;
        provider: z.ZodString;
        upstream: z.ZodString;
        header: z.ZodString;
        source: z.ZodDiscriminatedUnion<[z.ZodObject<{
            kind: z.ZodLiteral<"env">;
            name: z.ZodString;
        }, z.core.$strict>, z.ZodObject<{
            kind: z.ZodLiteral<"typed">;
        }, z.core.$strict>, z.ZodObject<{
            kind: z.ZodLiteral<"stored">;
            integration: z.ZodString;
        }, z.core.$strict>], "kind">;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"domain">;
        id: z.ZodString;
        upstream: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"login">;
        id: z.ZodString;
        provider: z.ZodString;
        method: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"custom">;
        id: z.ZodString;
        provider: z.ZodString;
    }, z.core.$strict>], "kind">>>;
    setup: z.ZodDefault<z.ZodNullable<z.ZodDiscriminatedUnion<[z.ZodObject<{
        state: z.ZodLiteral<"running">;
        total: z.ZodNumber;
        startedAt: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        state: z.ZodLiteral<"done">;
        total: z.ZodNumber;
        finishedAt: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        state: z.ZodLiteral<"failed">;
        total: z.ZodNumber;
        index: z.ZodNumber;
        command: z.ZodString;
        exitCode: z.ZodNullable<z.ZodNumber>;
        timedOut: z.ZodBoolean;
        output: z.ZodString;
        startedAt: z.ZodOptional<z.ZodString>;
        finishedAt: z.ZodString;
    }, z.core.$strict>], "state">>>;
}, z.core.$strip>;
export type SpaceRecord = z.infer<typeof recordSchema>;
export type SpaceGrant = z.infer<typeof grantSchema>;
export type SecretSource = z.infer<typeof secretSourceSchema>;
export type SpaceNetwork = z.infer<typeof networkSchema>;
export type SpaceRecordRead = {
    status: 'ok';
    record: SpaceRecord;
} | {
    status: 'missing' | 'unreadable';
    record: null;
};
export declare function createSpaceRecords({ dataDir, logger }: {
    dataDir: string;
    logger?: Pick<Console, 'warn'>;
}): {
    read: (spaceId: string) => SpaceRecordRead;
    write: (spaceId: string, record: Omit<z.input<typeof recordSchema>, 'version'> & {
        version?: 1;
    }) => {
        version: 1;
        placeId: string;
        name: string | null;
        taskTitle: {
            title: string;
            by: "agent" | "user";
        } | null;
        created: string | null;
        network: {
            mode: "allowlist" | "open";
            domains: string[];
        };
        repository: string | null;
        spacePath: string | null;
        projectPath: string | null;
        base: string | null;
        history: "already_complete" | "failed" | "host_shallow" | "pending" | "sent";
        grants: ({
            kind: "model";
            id: string;
            provider: string;
            upstream: string;
            header: string;
            source: {
                kind: "env";
                name: string;
            } | {
                kind: "typed";
            } | {
                kind: "stored";
                integration: string;
            };
        } | {
            kind: "domain";
            id: string;
            upstream: string;
        } | {
            kind: "login";
            id: string;
            provider: string;
            method: string;
        } | {
            kind: "custom";
            id: string;
            provider: string;
        })[];
        setup: {
            state: "running";
            total: number;
            startedAt: string;
        } | {
            state: "done";
            total: number;
            finishedAt: string;
        } | {
            state: "failed";
            total: number;
            index: number;
            command: string;
            exitCode: number | null;
            timedOut: boolean;
            output: string;
            startedAt?: string | undefined;
            finishedAt: string;
        } | null;
    };
    update: (spaceId: string, changes: Partial<z.input<typeof recordSchema>>) => SpaceRecordRead;
    remove: (spaceId: string) => void;
    list: () => {
        id: string;
        record: {
            version: 1;
            placeId: string;
            name: string | null;
            taskTitle: {
                title: string;
                by: "agent" | "user";
            } | null;
            created: string | null;
            network: {
                mode: "allowlist" | "open";
                domains: string[];
            };
            repository: string | null;
            spacePath: string | null;
            projectPath: string | null;
            base: string | null;
            history: "already_complete" | "failed" | "host_shallow" | "pending" | "sent";
            grants: ({
                kind: "model";
                id: string;
                provider: string;
                upstream: string;
                header: string;
                source: {
                    kind: "env";
                    name: string;
                } | {
                    kind: "typed";
                } | {
                    kind: "stored";
                    integration: string;
                };
            } | {
                kind: "domain";
                id: string;
                upstream: string;
            } | {
                kind: "login";
                id: string;
                provider: string;
                method: string;
            } | {
                kind: "custom";
                id: string;
                provider: string;
            })[];
            setup: {
                state: "running";
                total: number;
                startedAt: string;
            } | {
                state: "done";
                total: number;
                finishedAt: string;
            } | {
                state: "failed";
                total: number;
                index: number;
                command: string;
                exitCode: number | null;
                timedOut: boolean;
                output: string;
                startedAt?: string | undefined;
                finishedAt: string;
            } | null;
        };
    }[];
    setTaskTitle: (spaceId: string, { title: rawTitle, by }: {
        title: unknown;
        by: 'user' | 'agent';
    }) => {
        applied: boolean;
        taskTitle: {
            title: string;
            by: "agent" | "user";
        } | null;
    };
};
export {};
