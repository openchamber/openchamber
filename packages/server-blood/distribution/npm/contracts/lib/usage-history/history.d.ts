import { z } from 'zod';
export declare const HISTORY_FILE_VERSION = 1;
export declare const nonnegativeCount: (value: number) => number;
declare const tokensSchema: z.ZodObject<{
    input: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
    output: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
    reasoning: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
    cacheRead: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
    cacheWrite: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
}, z.core.$strip>;
export type UsageTokens = z.infer<typeof tokensSchema>;
declare const modelUsageSchema: z.ZodObject<{
    providerID: z.ZodString;
    modelID: z.ZodString;
    variant: z.ZodNullable<z.ZodString>;
    steps: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
    tokens: z.ZodObject<{
        input: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
        output: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
        reasoning: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
        cacheRead: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
        cacheWrite: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
    }, z.core.$strip>;
    cost: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
}, z.core.$strip>;
export type ModelUsage = z.infer<typeof modelUsageSchema>;
declare const unattributedSchema: z.ZodObject<{
    tokens: z.ZodObject<{
        input: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
        output: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
        reasoning: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
        cacheRead: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
        cacheWrite: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
    }, z.core.$strip>;
    cost: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
}, z.core.$strip>;
export type UnattributedUsage = z.infer<typeof unattributedSchema>;
declare const projectDaySchema: z.ZodObject<{
    sessions: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
    subagents: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
    prompts: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
    steps: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
    models: z.ZodArray<z.ZodObject<{
        providerID: z.ZodString;
        modelID: z.ZodString;
        variant: z.ZodNullable<z.ZodString>;
        steps: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
        tokens: z.ZodObject<{
            input: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
            output: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
            reasoning: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
            cacheRead: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
            cacheWrite: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
        }, z.core.$strip>;
        cost: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
    }, z.core.$strip>>;
    unattributed: z.ZodObject<{
        tokens: z.ZodObject<{
            input: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
            output: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
            reasoning: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
            cacheRead: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
            cacheWrite: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
        }, z.core.$strip>;
        cost: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
    }, z.core.$strip>;
}, z.core.$strip>;
export type ProjectDay = z.infer<typeof projectDaySchema>;
declare const projectStateSchema: z.ZodObject<{
    canonical: z.ZodString;
    name: z.ZodNullable<z.ZodString>;
    cursor: z.ZodNullable<z.ZodNumber>;
    read: z.ZodOptional<z.ZodObject<{
        to: z.ZodNumber;
        answeredAt: z.ZodRecord<z.ZodString, z.ZodNumber>;
    }, z.core.$strip>>;
}, z.core.$strip>;
declare const sessionBoundsSchema: z.ZodObject<{
    from: z.ZodOptional<z.ZodNumber>;
    through: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>;
export type ProjectState = z.infer<typeof projectStateSchema>;
export type SessionBounds = z.infer<typeof sessionBoundsSchema>;
export declare const historyFileSchema: z.ZodObject<{
    version: z.ZodLiteral<1>;
    timeZone: z.ZodString;
    projects: z.ZodRecord<z.ZodString, z.ZodObject<{
        canonical: z.ZodString;
        name: z.ZodNullable<z.ZodString>;
        cursor: z.ZodNullable<z.ZodNumber>;
        read: z.ZodOptional<z.ZodObject<{
            to: z.ZodNumber;
            answeredAt: z.ZodRecord<z.ZodString, z.ZodNumber>;
        }, z.core.$strip>>;
    }, z.core.$strip>>;
    days: z.ZodRecord<z.ZodString, z.ZodRecord<z.ZodString, z.ZodObject<{
        sessions: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
        subagents: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
        prompts: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
        steps: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
        models: z.ZodArray<z.ZodObject<{
            providerID: z.ZodString;
            modelID: z.ZodString;
            variant: z.ZodNullable<z.ZodString>;
            steps: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
            tokens: z.ZodObject<{
                input: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
                output: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
                reasoning: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
                cacheRead: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
                cacheWrite: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
            }, z.core.$strip>;
            cost: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
        }, z.core.$strip>>;
        unattributed: z.ZodObject<{
            tokens: z.ZodObject<{
                input: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
                output: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
                reasoning: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
                cacheRead: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
                cacheWrite: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
            }, z.core.$strip>;
            cost: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
        }, z.core.$strip>;
    }, z.core.$strip>>>;
    baselines: z.ZodRecord<z.ZodString, z.ZodRecord<z.ZodString, z.ZodObject<{
        sessions: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
        subagents: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
        prompts: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
        steps: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
        models: z.ZodArray<z.ZodObject<{
            providerID: z.ZodString;
            modelID: z.ZodString;
            variant: z.ZodNullable<z.ZodString>;
            steps: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
            tokens: z.ZodObject<{
                input: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
                output: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
                reasoning: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
                cacheRead: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
                cacheWrite: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
            }, z.core.$strip>;
            cost: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
        }, z.core.$strip>>;
        unattributed: z.ZodObject<{
            tokens: z.ZodObject<{
                input: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
                output: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
                reasoning: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
                cacheRead: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
                cacheWrite: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
            }, z.core.$strip>;
            cost: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
        }, z.core.$strip>;
    }, z.core.$strip>>>;
    sessionProjects: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
    sessionBounds: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodObject<{
        from: z.ZodOptional<z.ZodNumber>;
        through: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>>;
}, z.core.$strip>;
export type HistoryFile = z.infer<typeof historyFileSchema>;
export declare const emptyHistory: (timeZone: string) => HistoryFile;
export declare const emptyProjectDay: () => ProjectDay;
export declare const isEmptyProjectDay: (day: ProjectDay) => boolean;
export declare const tokenTotal: (tokens: UsageTokens) => number;
export declare function accumulateProjectDay(kept: ProjectDay | undefined, baseline: ProjectDay | undefined, read: ProjectDay): ProjectDay;
export declare const hasProjectDayUsage: (day: ProjectDay) => boolean;
export declare const addProjectDays: (a: ProjectDay, b: ProjectDay) => ProjectDay;
export declare const subtractProjectDay: (kept: ProjectDay, minus: ProjectDay) => ProjectDay;
export interface HistoryProject {
    key: string;
    path: string;
    name: string | null;
    opencodeProjectIDs: string[];
}
export interface HistoryDay extends ProjectDay {
    date: string;
    project: string;
}
export interface HistoryRange {
    from?: string | undefined;
    to?: string | undefined;
}
export interface HistoryRangeResult {
    timeZone: string;
    projects: HistoryProject[];
    days: HistoryDay[];
}
export declare function readHistoryRange(history: HistoryFile, range: HistoryRange, chatRoots: readonly string[], storageIdOf?: (projectId: string) => string): HistoryRangeResult;
export {};
