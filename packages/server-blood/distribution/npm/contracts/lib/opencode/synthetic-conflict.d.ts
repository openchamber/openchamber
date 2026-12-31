export interface SyntheticConflictError {
    status?: number;
    statusCode?: number;
    _tag?: string;
}
export type SyntheticConflictEvent = {
    stage: 'reconcile';
    messageId: string;
    at: number;
} | {
    stage: 'reconciled';
    messageId: string;
    at: number;
} | {
    stage: 'rotate';
    previousMessageId: string;
    messageId: string;
    at: number;
} | {
    stage: 'unresolved';
    messageId: string;
    rotated: boolean;
    at: number;
};
export type SyntheticDeliveryOutcome = 'delivered' | 'reconciled' | 'recovered' | 'aborted';
export interface SyntheticDeliveryOptions {
    send: (messageId: string) => Promise<void | false>;
    isCurrent?: (() => boolean) | undefined;
    rotateId?: ((conflictingId: string) => Promise<string | null>) | undefined;
    onConflict?: ((event: SyntheticConflictEvent) => void) | undefined;
    now?: (() => number) | undefined;
}
export interface SyntheticConflictContext {
    sessionID: string;
    entityId?: string | undefined;
}
export declare const isSyntheticConflictError: (value: unknown) => value is SyntheticConflictError;
export declare const formatSyntheticConflictWarning: (scope: string, { sessionID, entityId }: SyntheticConflictContext, event: SyntheticConflictEvent) => string;
export declare function sendSyntheticWithConflictRecovery(messageId: string, { send, isCurrent, rotateId, onConflict, now }: SyntheticDeliveryOptions): Promise<SyntheticDeliveryOutcome>;
