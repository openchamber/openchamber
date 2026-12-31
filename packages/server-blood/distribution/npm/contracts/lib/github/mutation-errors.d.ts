interface MutationFailure {
    response?: unknown;
    status?: unknown;
    code?: unknown;
    message?: unknown;
    errors?: unknown;
    data?: unknown;
    current?: unknown;
    name?: unknown;
}
export declare const failureFields: (cause: unknown) => MutationFailure | undefined;
export declare const statusOf: (cause: unknown) => MutationFailure['status'];
export declare const mutationError: (message: string, code?: string, status?: number) => Error & {
    code: string;
    status: number;
};
export declare const providerRejection: (cause: unknown) => unknown;
export declare const graphqlRejection: (cause: unknown) => ReturnType<typeof mutationError> | ReturnType<typeof providerRejection>;
export {};
