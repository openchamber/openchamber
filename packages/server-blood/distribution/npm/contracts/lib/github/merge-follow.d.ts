import { z } from 'zod';
import type { ServerTrackedItemState, TrackedThread } from '../tracked-items/contracts.js';
import type { createTrackedItemsService } from '../tracked-items/service.js';
import type { MutationRecord } from '../source-control/mutation-storage.js';
import type { ResolvedMutationTarget, ProviderMutationContext } from '../source-control/provider-contract.js';
type MergeSnapshot = z.infer<typeof snapshotSchema>;
type MergeEvent = 'merged' | 'closed' | 'removed' | 'checks-failed';
export interface MergeNotification {
    item: TrackedThread;
    event: MergeEvent;
    url: string;
    directory: string | null;
}
interface MergeFollowOptions {
    dataDir: string;
    notify: (notification: MergeNotification) => void | Promise<void>;
    resolveProjectDirectory?: (directory: string) => Promise<string | null | undefined>;
    now?: () => number;
}
interface MergeMutation {
    context: Pick<ProviderMutationContext, 'provider' | 'instance' | 'accountId'> & {
        directory?: string | undefined;
    };
    kind: string;
    input: {
        cancel?: unknown;
        method?: unknown;
    };
}
type SucceededMutation = MergeMutation & {
    replayed: boolean;
    record: MutationRecord;
};
type TrackedService = Pick<ReturnType<typeof createTrackedItemsService>, 'setServerInterest' | 'subscribe' | 'refresh'>;
declare const snapshotSchema: z.ZodObject<{
    state: z.ZodEnum<{
        closed: "closed";
        merged: "merged";
        open: "open";
    }>;
    headSha: z.ZodOptional<z.ZodString>;
    checks: z.ZodOptional<z.ZodNullable<z.ZodObject<{
        state: z.ZodString;
    }, z.core.$strip>>>;
    isInMergeQueue: z.ZodOptional<z.ZodBoolean>;
    autoMergeRequest: z.ZodOptional<z.ZodNullable<z.ZodObject<{
        enabledAt: z.ZodString;
        mergeMethod: z.ZodString;
    }, z.core.$strip>>>;
}, z.core.$strip>;
export declare function mergeFollowEvents(previous: MergeSnapshot, next: MergeSnapshot): MergeEvent[];
export declare function createMergeFollowRuntime({ dataDir, notify, resolveProjectDirectory, now }: MergeFollowOptions): {
    attach(service: TrackedService): Promise<void>;
    onMutationStarting({ context, kind, input, target }: MergeMutation & {
        target?: ResolvedMutationTarget;
    }): (() => void) | null;
    onMutationSucceeded({ context, kind, input, record, replayed }: SucceededMutation): Promise<void>;
    stop(): Promise<void>;
    accept: (states: ServerTrackedItemState[]) => Promise<void>;
};
export {};
