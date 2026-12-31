import type { SourceControlMutationTarget } from '@openchamber/sdk';
import type { AuditRuntime, createSourceControlAuditStore } from './audit-storage.js';
import type { MutationClaim, MutationCompletionInput, MutationRecord, createMutationStore } from './mutation-storage.js';
export declare function digestMutationInput<Value>(value: Value): string;
export declare const mutationReceipt: (record: MutationRecord, replayed: boolean, providerAccountId: string) => {
    status: 'succeeded';
    actor: {
        provider: string;
        instance: string;
        providerAccountId: string;
    };
    target: SourceControlMutationTarget;
    replayed: boolean;
    result: import("./mutation-storage.js").MutationResult | undefined;
};
interface ExecutorOptions {
    store: ReturnType<typeof createMutationStore>;
    auditStore?: ReturnType<typeof createSourceControlAuditStore> | undefined;
    runtimeIdentity?: AuditRuntime | undefined;
}
export interface MutationExecution {
    record: MutationClaim;
    providerAccountId?: string;
    perform(record: MutationRecord): Promise<MutationCompletionInput['result']>;
    reconcile?(record: MutationRecord): MutationReconciliation | Promise<MutationReconciliation>;
    classifyError?(cause: unknown): string | Promise<string>;
}
type MutationReconciliation = {
    state: string;
    result?: MutationCompletionInput['result'];
};
export declare function createMutationExecutor({ store, auditStore, runtimeIdentity }: ExecutorOptions): {
    read(key: string): Promise<MutationRecord | null>;
    execute(input: MutationExecution): Promise<{
        record: MutationRecord;
        replayed: boolean;
    }>;
};
export {};
