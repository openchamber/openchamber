interface MutationFailure {
    code?: unknown;
    status?: unknown;
    response?: unknown;
    cause?: unknown;
}
export declare const upstreamStatusOf: (cause: unknown) => MutationFailure['status'];
export declare const classifyMutationError: (cause: unknown) => 'failed' | 'outcome-unknown';
export declare const notApplied: <Failure extends Error>(error: Failure) => Failure;
export declare const classifyNotAppliedMutationError: (cause: unknown) => 'failed' | 'outcome-unknown';
